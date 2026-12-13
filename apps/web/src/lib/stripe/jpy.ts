/**
 * Japan: JPY prices (decided 2026-12-13). Built on local-currency.ts, the
 * same model as Brazil's brl.ts.
 *
 * WHY. Every Japanese checkout so far was charged in USD. Adaptive Pricing is
 * on, yet the live sessions checked (2026-12-03 and 12-06, both paid, buyer
 * IP and card in Japan) completed in USD with no currency conversion. Japan
 * completes 70% of opened checkouts against 85-90% in the US and Germany. A
 * round yen price, tax included as Japanese consumers expect, removes the
 * dollar sign and the card's foreign-transaction fee.
 *
 * THE AMOUNTS (round, local-feeling, near USD at 161.20 yen / US$, ECB
 * 2026-12-11: EUR 1 = USD 1.0820 = JPY 174.42). JPY is zero-decimal in
 * Stripe: the numbers below are whole yen, not cents.
 *
 *   Personal  1,480 yen / month   14,200 yen / year   (USD $9 / $86.40)
 *   Pro       2,980 yen / month   28,600 yen / year   (USD $19 / $182.40)
 *   Pass      4,680 yen once                          (USD $29; above 3 x 1,480)
 *
 * Yearly keeps the ~20% saving of the USD catalogue. Business stays in USD
 * (seats and the mailbox add-on would each need JPY too), as in Brazil.
 *
 * WHAT JAPAN PAYS WITH. Nothing new: the account's payment method
 * configuration stays in charge, and Stripe drops what does not take JPY.
 * Konbini and PayPay are only offered to Japan-based Stripe accounts (and
 * Konbini cannot auto-charge a subscription), so a Norwegian account cannot
 * add them. JCB cards are accepted by EEA accounts by default.
 *
 * WHO GETS JPY. A buyer whose `x-vercel-ip-country` is JP, with
 * STRIPE_JPY_PRICES on, buying a Personal or Pro line or the pass whose
 * price carries a JPY option. Stripe would also localize a JP buyer into JPY
 * by itself once the option exists; the switch makes it explicit and marks
 * the return URL `currency=jpy` so the dashboard panel quotes no USD price.
 *
 * Kill switch: STRIPE_JPY_PRICES off (the default). STRIPE_FORCE_USD wins
 * over everything. STRIPE_JPY_TEST_COUNTRIES is for staging only.
 */
import type Stripe from 'stripe';
import { localCurrencyCandidate, localUnitAmount, type LocalCurrencySpec } from '@/lib/stripe/local-currency';

type Env = Record<string, string | undefined>;

export const JPY: LocalCurrencySpec = {
  currency: 'jpy',
  countries: new Set(['JP']),
  switchVar: 'STRIPE_JPY_PRICES',
  testCountriesVar: 'STRIPE_JPY_TEST_COUNTRIES',
};

/** The JPY amount, in whole yen, of each sold price, by the env var naming it. */
export const JPY_AMOUNTS: Readonly<Record<string, number>> = {
  STRIPE_PRICE_PERSONAL_MONTHLY_V2: 1480,
  STRIPE_PRICE_PERSONAL_YEARLY_V2: 14200,
  STRIPE_PRICE_SOLO_MONTHLY_V2: 2980,
  STRIPE_PRICE_SOLO_YEARLY_V2: 28600,
  STRIPE_PRICE_PERSONAL_PASS_3M: 4680,
};

/** Whether this buyer should be offered JPY, before looking at the price. */
export function jpyCandidate(
  country: string | null | undefined,
  env: Env = process.env,
  forceUsd = false,
): boolean {
  return localCurrencyCandidate(JPY, country, env, forceUsd);
}

/** The JPY amount (whole yen) Stripe holds for a price, or null. */
export function jpyUnitAmount(stripe: Pick<Stripe, 'prices'>, priceId: string): Promise<number | null> {
  return localUnitAmount(stripe, priceId, JPY.currency);
}
