/**
 * India: INR prices and UPI (built 2026-12-13, NOT ON in production: a
 * regional price needs Asgeir's yes).
 *
 * WHY. Indian signups activate a little below the US (48% vs 58%), reach the
 * paywall and open pricing as often as US users, but only 8.5% of activated
 * Indian accounts start checkout (US 21%, DE 15%), and no Indian card had ever
 * paid for an Indian-IP account. Indian cards that do try go through (3 of 3
 * charges, one renewal, 2026-08-29..12-13). So the loss is the price at the
 * paywall, not the payment step. Comparable AI tools sell India-only tiers at
 * INR 399-649 a month and take UPI (ChatGPT Go 399, Cursor Start 649).
 *
 * THE AMOUNTS (round, tax-inclusive, ~0.55-0.6x USD at INR 92.9 / US$,
 * early December 2026):
 *
 *   Personal  INR 499 / month   INR 4,799 / year  (USD $9 / $86.40)
 *   Pro       INR 999 / month   INR 9,599 / year  (USD $19 / $182.40)
 *   Pass      INR 1,499 once                      (USD $29; above 3 x 499)
 *
 * Yearly keeps the ~20% saving. Every amount stays under INR 15,000, the RBI
 * e-mandate ceiling above which each renewal needs fresh authentication, and
 * the UPI AutoPay per-charge ceiling. Business stays USD, as for Brazil.
 *
 * Same mechanics as brl.ts: the amounts are `currency_options[inr]` on the
 * SAME sold price ids (and their inclusive twins), read live at session time.
 * A price with no INR option, a failed lookup or the switch off sells the USD
 * session exactly as before.
 *
 * WHO GETS INR. `x-vercel-ip-country` IN, STRIPE_INR_PRICES on. A VPN user
 * could reach it; the guard is a Stripe Radar rule blocking INR card payments
 * from non-Indian cards (UPI needs an Indian bank account by itself), added
 * at launch. See the locale-strategy memory for the decision record.
 *
 * WHAT INDIA PAYS WITH. Subscriptions: card, Link and UPI AutoPay. The pass:
 * card and UPI. Stripe Billing handles RBI e-mandates for Indian cards on its
 * own (pre-debit notice, processing window).
 *
 * ONE WAY. A currency option cannot be removed from a Stripe price, and once
 * a price carries INR Stripe localizes Indian buyers into it by itself, with
 * or without this switch. So adding the live INR options IS the launch: never
 * run scripts/stripe-inr/inr-currency-options.mjs --live --apply before the
 * owner says yes.
 *
 * Kill switch: STRIPE_INR_PRICES off (the default). STRIPE_FORCE_USD wins.
 */
import type Stripe from 'stripe';
import { switchOn } from '@/lib/stripe/tax-switch';

type Env = Record<string, string | undefined>;

/** The INR amount, in paise, of each sold price, by the env var naming it. */
export const INR_AMOUNTS: Readonly<Record<string, number>> = {
  STRIPE_PRICE_PERSONAL_MONTHLY_V2: 49900,
  STRIPE_PRICE_PERSONAL_YEARLY_V2: 479900,
  STRIPE_PRICE_SOLO_MONTHLY_V2: 99900,
  STRIPE_PRICE_SOLO_YEARLY_V2: 959900,
  STRIPE_PRICE_PERSONAL_PASS_3M: 149900,
};

/** The INR price per plan and interval, for the billing page's India line. */
export const INR_PLAN_AMOUNTS: Readonly<Record<'personal' | 'solo', { monthly: number; yearly: number }>> = {
  personal: {
    monthly: INR_AMOUNTS.STRIPE_PRICE_PERSONAL_MONTHLY_V2,
    yearly: INR_AMOUNTS.STRIPE_PRICE_PERSONAL_YEARLY_V2,
  },
  solo: {
    monthly: INR_AMOUNTS.STRIPE_PRICE_SOLO_MONTHLY_V2,
    yearly: INR_AMOUNTS.STRIPE_PRICE_SOLO_YEARLY_V2,
  },
};

/** RBI e-mandate and UPI AutoPay ceiling per charge, in paise. */
export const INR_MANDATE_CEILING = 1500000;

/** Countries shown INR. */
export const INR_COUNTRIES: ReadonlySet<string> = new Set(['IN']);

/** STRIPE_INR_TEST_COUNTRIES: staging only, like STRIPE_BRL_TEST_COUNTRIES. */
function extraInrCountries(env: Env): Set<string> {
  return new Set(
    (env.STRIPE_INR_TEST_COUNTRIES ?? '')
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter((c) => /^[A-Z]{2}$/.test(c)),
  );
}

/** STRIPE_INR_PRICES: offer INR + UPI to Indian buyers. Default OFF. */
export function inrPricesEnabled(env: Env = process.env): boolean {
  return switchOn(env.STRIPE_INR_PRICES);
}

/** Whether this buyer should be offered INR, before looking at the price. */
export function inrCandidate(
  country: string | null | undefined,
  env: Env = process.env,
  forceUsd = false,
): boolean {
  if (forceUsd || !inrPricesEnabled(env) || !country) return false;
  const code = country.toUpperCase();
  return INR_COUNTRIES.has(code) || extraInrCountries(env).has(code);
}

/**
 * The INR unit amount Stripe holds for a price, or null when it has none.
 * Any failure answers null: the caller then sells the USD session.
 */
export async function inrUnitAmount(
  stripe: Pick<Stripe, 'prices'>,
  priceId: string,
): Promise<number | null> {
  try {
    const price = await stripe.prices.retrieve(priceId, { expand: ['currency_options'] });
    if (price.currency === 'inr') return price.unit_amount ?? null;
    const amount = price.currency_options?.inr?.unit_amount;
    return typeof amount === 'number' && amount > 0 ? amount : null;
  } catch (err) {
    console.error('[checkout] inr: price lookup failed, selling USD:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * The payment methods of an INR subscription session. Listed in the session
 * (as for BRL) so UPI is offered whatever the dynamic defaults do; this
 * cannot be combined with `payment_method_configuration`.
 */
export const INR_SUBSCRIPTION_METHODS = ['card', 'link', 'upi'] as const;

/** The payment methods of an INR pass (payment-mode) session. */
export const INR_PASS_METHODS = ['card', 'upi'] as const;

/**
 * The UPI AutoPay mandate for an INR subscription session: at most this
 * plan's price per charge, so a coupon or proration below it is never
 * refused. Every sold INR amount is under the INR 15,000 ceiling.
 */
export function upiMandateOptions(
  amountPaise: number,
): Stripe.Checkout.SessionCreateParams.PaymentMethodOptions.Upi {
  return {
    mandate_options: {
      amount: Math.min(amountPaise, INR_MANDATE_CEILING),
      amount_type: 'maximum',
    },
  };
}

/**
 * The India line on the billing page: the INR amounts per plan when this
 * viewer would be sold INR. Null for everyone else, so nothing renders.
 * Server side only (reads the env); the page passes the result as props.
 */
export function inrDisplayFor(
  country: string | null | undefined,
  env: Env = process.env,
  forceUsd = false,
): typeof INR_PLAN_AMOUNTS | null {
  return inrCandidate(country, env, forceUsd) ? INR_PLAN_AMOUNTS : null;
}
