// ---------------------------------------------------------------------------
// What Personal costs, in the currency its checkout opens in for this owner.
//
// Mirror of apps/web/src/lib/stripe/plan-currency.ts: EUR in the EU (same
// digits as USD), BRL in Brazil, JPY in Japan, INR in India, USD everywhere
// else. A chat has no visitor country, so the country is the one stored at
// signup (workspaces.acquisition_country). Unknown means dollars. The web test
// plan-currency.test.ts reads this file and fails when the two disagree.
//
// PLAN_PRICES_USD_ONLY=true quotes dollars to everyone. Set it together with
// STRIPE_FORCE_USD on the web app, which this function cannot see.
// ---------------------------------------------------------------------------

export interface PersonalPrice {
  /** "$9 per month" */
  monthly: string;
  /** "$86.40 per year" */
  yearly: string;
  /** What twelve monthly payments cost more than a yearly one: "$21.60 (20%)". */
  saving: string;
}

const EU = new Set([
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU",
  "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK",
]);

/** Personal per month and per year, in the currency's major unit. */
export const PERSONAL_AMOUNTS = {
  USD: [9, 86.4],
  EUR: [9, 86.4],
  BRL: [49, 469],
  JPY: [1480, 14200],
  INR: [499, 4799],
} as const;

type Currency = keyof typeof PERSONAL_AMOUNTS;

export function priceCurrencyFor(country: string | null | undefined): Currency {
  const code = (country ?? "").trim().toUpperCase();
  if (EU.has(code)) return "EUR";
  return ({ BR: "BRL", JP: "JPY", IN: "INR" } as Record<string, Currency>)[code] ?? "USD";
}

function money(amount: number, currency: Currency): string {
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

export function personalPrice(currency: Currency): PersonalPrice {
  const [month, year] = PERSONAL_AMOUNTS[currency];
  const saved = Math.round((month * 12 - year) * 100) / 100;
  return {
    monthly: `${money(month, currency)} per month`,
    yearly: `${money(year, currency)} per year`,
    saving: `${money(saved, currency)} (${Math.round((saved / (month * 12)) * 100)}%)`,
  };
}

export const PERSONAL_PRICE_USD: PersonalPrice = personalPrice("USD");

/** The price for a workspace. Never throws: a failed read quotes dollars. */
export async function loadPersonalPrice(
  readCountry: () => Promise<string | null>,
  usdOnly: boolean,
): Promise<PersonalPrice> {
  if (usdOnly) return PERSONAL_PRICE_USD;
  try {
    return personalPrice(priceCurrencyFor(await readCountry()));
  } catch (err) {
    console.warn("[mcp-server] plan price country read failed, quoting USD:", err instanceof Error ? err.message : String(err));
    return PERSONAL_PRICE_USD;
  }
}
