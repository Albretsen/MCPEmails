/**
 * Local-currency prices for one country at a time (BRL 2026-12-13, JPY
 * 2026-12-13). The shared part of brl.ts and jpy.ts.
 *
 * THE MODEL. A country's local amounts live as `currency_options[<cur>]` on
 * the SAME sold Stripe prices (and their tax-inclusive twins), so plan lookup,
 * twins, plan changes and the webhook need no per-currency id anywhere. A
 * buyer gets the local session when:
 *
 *   1. the country's switch (e.g. STRIPE_JPY_PRICES) is on, default OFF,
 *   2. their `x-vercel-ip-country` is one of the country's codes, or one
 *      listed in the staging-only test variable (e.g. STRIPE_JPY_TEST_COUNTRIES),
 *   3. STRIPE_FORCE_USD is off, and
 *   4. the line's price really carries the option, read from Stripe at
 *      session time. A miss or a failed lookup sells the USD session, never
 *      an error.
 *
 * What each country adds on top (Pix and its mandate for Brazil, nothing for
 * Japan) stays in that country's own file.
 */
import type Stripe from 'stripe';
import { switchOn } from '@/lib/stripe/tax-switch';

type Env = Record<string, string | undefined>;

export type LocalCurrencySpec = {
  /** Stripe's lowercase currency code. */
  currency: string;
  /** Countries (ISO alpha-2, upper case) shown this currency. */
  countries: ReadonlySet<string>;
  /** Env var of the default-off switch. */
  switchVar: string;
  /**
   * Env var listing extra countries (comma-separated) also shown this
   * currency. Staging only, where the tester is not in the country and Vercel
   * sets the header itself. Never set in production.
   */
  testCountriesVar: string;
};

function testCountries(spec: LocalCurrencySpec, env: Env): Set<string> {
  return new Set(
    (env[spec.testCountriesVar] ?? '')
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter((c) => /^[A-Z]{2}$/.test(c)),
  );
}

/** Whether the country's switch is on. */
export function localPricesEnabled(spec: LocalCurrencySpec, env: Env = process.env): boolean {
  return switchOn(env[spec.switchVar]);
}

/**
 * Whether this buyer should be offered the local currency, before looking at
 * the price. `forceUsd` is STRIPE_FORCE_USD as the caller already read it.
 */
export function localCurrencyCandidate(
  spec: LocalCurrencySpec,
  country: string | null | undefined,
  env: Env = process.env,
  forceUsd = false,
): boolean {
  if (forceUsd || !localPricesEnabled(spec, env) || !country) return false;
  const code = country.toUpperCase();
  return spec.countries.has(code) || testCountries(spec, env).has(code);
}

/**
 * The unit amount Stripe holds for a price in `currency`, or null when it has
 * none. In Stripe's minor units: centavos for BRL, whole yen for JPY (a
 * zero-decimal currency). Any failure answers null: the caller then sells the
 * USD session.
 */
export async function localUnitAmount(
  stripe: Pick<Stripe, 'prices'>,
  priceId: string,
  currency: string,
): Promise<number | null> {
  try {
    const price = await stripe.prices.retrieve(priceId, { expand: ['currency_options'] });
    if (price.currency === currency) return price.unit_amount ?? null;
    const amount = price.currency_options?.[currency]?.unit_amount;
    return typeof amount === 'number' && amount > 0 ? amount : null;
  } catch (err) {
    console.error(
      `[checkout] ${currency}: price lookup failed, selling USD:`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}
