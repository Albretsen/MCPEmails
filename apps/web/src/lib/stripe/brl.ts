/**
 * Brazil: BRL prices and Pix (decided 2026-12-13).
 *
 * WHY. A bare USD price converted by Adaptive Pricing never offers Pix to a
 * subscription, and Pix is how Brazil pays. Pix needs every line item priced
 * in BRL, so Personal, Pro and the 3-month pass carry a `currency_options[brl]`
 * amount on their sold Stripe prices (and on each price's tax-inclusive twin).
 * Same price ids as USD: plan lookup, twins, plan changes and the webhook all
 * keep working with no BRL-specific id anywhere.
 *
 * THE AMOUNTS (round, local-feeling, near USD at R$ 5.74 / US$, ECB 2026-12-11):
 *
 *   Personal  R$ 49 / month    R$ 469 / year   (USD $9 / $86.40)
 *   Pro       R$ 109 / month   R$ 1.049 / year (USD $19 / $182.40)
 *   Pass      R$ 159 once                      (USD $29; above 3 x R$ 49)
 *
 * Yearly keeps the ~20% saving of the USD catalogue. Business stays in USD
 * (seats and the mailbox add-on would each need BRL too, and Pix Automatico
 * charges once per cycle), so a Brazilian Business buyer keeps Adaptive
 * Pricing as before.
 *
 * WHO GETS BRL. A buyer whose `x-vercel-ip-country` is BR, with
 * STRIPE_BRL_PRICES on, buying a line whose price really carries a BRL
 * option (checked against Stripe at session time, so a kept restart price
 * or an unconfigured environment falls back to the USD session, never an
 * error). Stripe would also localize a BR buyer into BRL by itself once the
 * option exists; passing `currency: 'brl'` ourselves is what lets the session
 * carry the Pix Automatico mandate that matches the price.
 *
 * WHAT BRAZIL PAYS WITH. Subscriptions: card, Link and Pix Automatico
 * (BRL_SUBSCRIPTION_METHODS; PayPal does not take BRL). The pass: card and Pix. Pix costs us ~5.5%
 * in fees, and the buyer pays 3.5% IOF on a cross-border Pix on top.
 *
 * Kill switch: STRIPE_BRL_PRICES off (the default) gives BR buyers today's
 * session. STRIPE_FORCE_USD still wins over everything.
 */
import type Stripe from 'stripe';
import { switchOn } from '@/lib/stripe/tax-switch';

type Env = Record<string, string | undefined>;

/** The BRL amount, in centavos, of each sold price, by the env var naming it. */
export const BRL_AMOUNTS: Readonly<Record<string, number>> = {
  STRIPE_PRICE_PERSONAL_MONTHLY_V2: 4900,
  STRIPE_PRICE_PERSONAL_YEARLY_V2: 46900,
  STRIPE_PRICE_SOLO_MONTHLY_V2: 10900,
  STRIPE_PRICE_SOLO_YEARLY_V2: 104900,
  STRIPE_PRICE_PERSONAL_PASS_3M: 15900,
};

/** Countries shown BRL. */
export const BRL_COUNTRIES: ReadonlySet<string> = new Set(['BR']);

/**
 * STRIPE_BRL_TEST_COUNTRIES: comma-separated countries also shown BRL. For
 * staging only, where the tester is not in Brazil and Vercel sets the
 * country header itself. Never set in production.
 */
function extraBrlCountries(env: Env): Set<string> {
  return new Set(
    (env.STRIPE_BRL_TEST_COUNTRIES ?? '')
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter((c) => /^[A-Z]{2}$/.test(c)),
  );
}

/** STRIPE_BRL_PRICES: offer BRL + Pix to Brazilian buyers. Default OFF. */
export function brlPricesEnabled(env: Env = process.env): boolean {
  return switchOn(env.STRIPE_BRL_PRICES);
}

/**
 * Whether this buyer should be offered BRL, before looking at the price.
 * `forceUsd` is STRIPE_FORCE_USD as the caller already read it.
 */
export function brlCandidate(
  country: string | null | undefined,
  env: Env = process.env,
  forceUsd = false,
): boolean {
  if (forceUsd || !brlPricesEnabled(env) || !country) return false;
  const code = country.toUpperCase();
  return BRL_COUNTRIES.has(code) || extraBrlCountries(env).has(code);
}

/**
 * The BRL unit amount Stripe holds for a price, or null when it has none.
 * Read live so the session and its Pix mandate can never disagree with the
 * price. Any failure answers null: the caller then sells the USD session.
 */
export async function brlUnitAmount(
  stripe: Pick<Stripe, 'prices'>,
  priceId: string,
): Promise<number | null> {
  try {
    const price = await stripe.prices.retrieve(priceId, { expand: ['currency_options'] });
    if (price.currency === 'brl') return price.unit_amount ?? null;
    const amount = price.currency_options?.brl?.unit_amount;
    return typeof amount === 'number' && amount > 0 ? amount : null;
  } catch (err) {
    console.error('[checkout] brl: price lookup failed, selling USD:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * The payment methods of a BRL subscription session. Stripe's dynamic
 * payment methods leave Pix Automatico out of subscription mode (checked in
 * the sandbox 2026-12-13: card and Link only), so the session lists them
 * itself. `allowed_payment_method_types` and `payment_method_configuration`
 * cannot be combined, so a BRL session sends no configuration. PayPal does
 * not take BRL.
 */
export const BRL_SUBSCRIPTION_METHODS = ['card', 'link', 'pix'] as const;

/** The payment methods of a BRL pass (payment-mode) session. */
export const BRL_PASS_METHODS = ['card', 'pix'] as const;

/**
 * The Pix Automatico mandate for a BRL subscription session: at most this
 * plan's price per cycle (Stripe's default ceiling is R$ 400, below Pro
 * yearly), on the plan's own schedule. Subscription mode refuses
 * `amount_type` and `reference` (sandbox, 2026-12-13); the type defaults to
 * `maximum`, so a lower amount (a coupon, a proration) is never refused.
 */
export function pixMandateOptions(
  amountCentavos: number,
  interval: 'month' | 'year',
): Stripe.Checkout.SessionCreateParams.PaymentMethodOptions.Pix {
  return {
    mandate_options: {
      amount: amountCentavos,
      payment_schedule: interval === 'year' ? 'yearly' : 'monthly',
    },
  };
}
