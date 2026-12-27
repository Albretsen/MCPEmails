/**
 * Which currency a buyer is sold a plan in, and what the plans cost in it.
 *
 * ONE RULE FOR EVERY SURFACE. Checkout decides the currency from the buyer's
 * country and the switches (currency.ts, brl.ts, jpy.ts, inr.ts). Everything
 * that QUOTES a price (dashboard, /pricing, emails) asks `planCurrencyFor`,
 * which calls those same predicates, so a quote and the charge cannot
 * disagree.
 *
 * EUR has the same digits as USD on every plan, so eur-prices.ts only swaps
 * the sign. BRL, JPY and INR have their own digits, and only for Personal, Pro
 * and the 3-month pass: Business is sold in USD there. So a text is rewritten
 * amount by amount from a table, and an amount that is not in the table
 * (every Business amount) stays in dollars, which is what is charged.
 *
 * Pure and safe in a client bundle: a caller passes the env in.
 */
import { BRL_AMOUNTS, brlCandidate } from '@/lib/stripe/brl';
import { checkoutPresentsEur, forceUsdEnabled } from '@/lib/stripe/currency';
import { USD_AMOUNT, euroizeAmounts } from '@/lib/stripe/eur-prices';
import { INR_AMOUNTS, inrCandidate } from '@/lib/stripe/inr';
import { JPY_AMOUNTS, jpyCandidate } from '@/lib/stripe/jpy';
import { minorUnitDivisor } from '@/lib/money/minor-units';
import { PERSONAL_PASS_3M, PLANS } from '@/lib/stripe/plans';

type Env = Record<string, string | undefined>;

export type LocalCurrency = 'brl' | 'jpy' | 'inr';
export type PlanCurrency = 'usd' | 'eur' | LocalCurrency;

export const LOCAL_CURRENCIES: readonly LocalCurrency[] = ['brl', 'jpy', 'inr'];

export function isLocalCurrency(value: unknown): value is LocalCurrency {
  return LOCAL_CURRENCIES.includes(value as LocalCurrency);
}

/** Any stored or received code as a currency plans are quoted in, else null. */
export function asPlanCurrency(value: unknown): PlanCurrency | null {
  const code = typeof value === 'string' ? value.toLowerCase() : '';
  return code === 'usd' || code === 'eur' || isLocalCurrency(code) ? code : null;
}

/**
 * The currency Checkout opens in for a buyer in `country`. `env` is the
 * effective one (eur-launch.ts `effectiveStripeEnv`), as checkout reads it.
 */
export function planCurrencyFor(country: string | null | undefined, env: Env): PlanCurrency {
  const forceUsd = forceUsdEnabled(env);
  if (brlCandidate(country, env, forceUsd)) return 'brl';
  if (jpyCandidate(country, env, forceUsd)) return 'jpy';
  if (inrCandidate(country, env, forceUsd)) return 'inr';
  return checkoutPresentsEur(country, env) ? 'eur' : 'usd';
}

export type SoldItem = 'personal_month' | 'personal_year' | 'solo_month' | 'solo_year' | 'pass';

const PRICE_VAR: Readonly<Record<SoldItem, string>> = {
  personal_month: 'STRIPE_PRICE_PERSONAL_MONTHLY_V2',
  personal_year: 'STRIPE_PRICE_PERSONAL_YEARLY_V2',
  solo_month: 'STRIPE_PRICE_SOLO_MONTHLY_V2',
  solo_year: 'STRIPE_PRICE_SOLO_YEARLY_V2',
  pass: 'STRIPE_PRICE_PERSONAL_PASS_3M',
};

const LOCAL_AMOUNTS: Readonly<Record<LocalCurrency, Readonly<Record<string, number>>>> = {
  brl: BRL_AMOUNTS,
  jpy: JPY_AMOUNTS,
  inr: INR_AMOUNTS,
};

function usdAmount(item: SoldItem): number {
  switch (item) {
    case 'personal_month': return PLANS.personal.monthlyPriceCents ?? 0;
    case 'personal_year': return PLANS.personal.yearlyPriceCents ?? 0;
    case 'solo_month': return PLANS.solo.monthlyPriceCents ?? 0;
    case 'solo_year': return PLANS.solo.yearlyPriceCents ?? 0;
    case 'pass': return PERSONAL_PASS_3M.priceCents;
  }
}

/**
 * What an item costs, in the currency's minor units, without asking Stripe.
 * For emails. An amount on a Stripe price cannot be changed once it is set,
 * so these tables cannot drift from it.
 */
export function planAmount(item: SoldItem, currency: PlanCurrency): number {
  return isLocalCurrency(currency) ? LOCAL_AMOUNTS[currency][PRICE_VAR[item]] : usdAmount(item);
}

/**
 * What a sold price carries in each local currency, from the catalogue. For a
 * failed Stripe read only: the amounts cannot change once they are on a price,
 * and without them a page would show dollars while checkout charges reais.
 */
export function catalogueLocalOptions(planId: string, interval: 'month' | 'year'): LocalOptions {
  if (planId !== 'personal' && planId !== 'solo') return {};
  return Object.fromEntries(LOCAL_CURRENCIES.map((c) => [c, planAmount(`${planId}_${interval}`, c)]));
}

/** "R$ 49", "¥1,480", "₹499", "€86.40": whole amounts drop the decimals. */
export function formatPlanMoney(minor: number, currency: string, locale: string): string {
  const divisor = minorUnitDivisor(currency);
  const digits = minor % divisor === 0 ? 0 : 2;
  const options = { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: digits, maximumFractionDigits: digits } as const;
  try {
    // Japanese gives the full-width sign, whose blank half reads as an indent.
    return new Intl.NumberFormat(locale || 'en', options).format(minor / divisor).replace('\uffe5', '\u00a5');
  } catch {
    return new Intl.NumberFormat('en', options).format(minor / divisor);
  }
}

/** What a plan costs in each local currency, from the Stripe price itself. */
export type LocalOptions = Partial<Record<LocalCurrency, number>>;

interface PricedPlan {
  monthlyCents: number | null;
  yearlyCents: number | null;
  localMonthly?: LocalOptions;
  localYearly?: LocalOptions;
}

/** A USD amount in cents and the local amount, in minor units, sold for it. */
export type AmountPair = readonly [usdCents: number, localMinor: number];

/**
 * Every Personal and Pro amount a page prints, in `currency`: monthly, yearly,
 * and yearly per month. Null when a price does not carry the currency, because
 * checkout then sells it in USD.
 */
export function localAmountPairs(
  prices: Record<string, PricedPlan | undefined> | null | undefined,
  currency: LocalCurrency,
): AmountPair[] | null {
  // Free: "$0" next to a price in reais reads as a mistake.
  const pairs: AmountPair[] = [[0, 0]];
  for (const id of ['personal', 'solo']) {
    const plan = prices?.[id];
    const month = plan?.localMonthly?.[currency];
    const year = plan?.localYearly?.[currency];
    if (!plan?.monthlyCents || !plan.yearlyCents || !month || !year) return null;
    // Rounded to a whole centavo, yen or paisa, as the USD figure is to a cent.
    pairs.push(
      [plan.monthlyCents, month],
      [plan.yearlyCents, year],
      [Math.round(plan.yearlyCents / 12), Math.round(year / 12)],
    );
  }
  return pairs;
}

/** Rewrite the USD amounts in a finished sentence into `currency`. */
export function localizeAmounts(
  text: string,
  currency: PlanCurrency,
  locale: string,
  pairs: readonly AmountPair[] | null | undefined,
): string {
  if (currency === 'eur') return euroizeAmounts(text, locale);
  if (!isLocalCurrency(currency) || !pairs || typeof text !== 'string') return text;
  return text.replace(USD_AMOUNT, (match, leading: string | undefined, before: string | undefined, trailing: string | undefined, at: number, whole: string) => {
    // The "$" of an "R$ 49" that is already in reais.
    if (match.startsWith('$') && whole[at - 1] === 'R') return match;
    const cents = Math.round(Number((leading ?? trailing ?? '').replace(',', '.')) * 100);
    const pair = pairs.find(([usd]) => usd === cents);
    return pair ? `${before ?? ''}${formatPlanMoney(pair[1], currency, locale)}` : match;
  });
}
