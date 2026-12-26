/**
 * Which currency the dashboard shows plan prices in. Server only.
 *
 * TWO CASES, because two different things decide what a click will charge.
 *
 *   - A live subscription: the currency it is billed in. Plan changes swap the
 *     price on that subscription, and Stripe never changes its currency, so
 *     someone in Germany who subscribed in dollars before the EUR launch keeps
 *     dollars, and a euro customer travelling in the US keeps euros.
 *   - No live subscription: the currency Checkout will open in, from the same
 *     helper checkout-core uses (`checkoutPresentsEur`).
 *
 * Everything else is USD, including a subscription in BRL, JPY or INR (the
 * plan-change quote states those in their own currency) and any failed read.
 */
import { unstable_cache } from 'next/cache';
import { stripe } from '@/lib/stripe/client';
import { checkoutPresentsEur } from '@/lib/stripe/currency';
import { effectiveStripeEnv } from '@/lib/stripe/eur-launch';
import type { DisplayCurrency } from '@/lib/stripe/eur-prices';
import type { StripePricesMap } from '@/lib/stripe/getPrices';

/** The statuses under which a purchase is a plan change, not a new checkout. */
export const LIVE_SUBSCRIPTION_STATUSES: readonly string[] = [
  'active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete',
];

export function isLiveSubscriptionStatus(status: string | null | undefined): boolean {
  return LIVE_SUBSCRIPTION_STATUSES.includes(status ?? '');
}

/** Cached for a day by id alone: a subscription's currency never changes. */
function subscriptionCurrency(subscriptionId: string): Promise<string | null> {
  return unstable_cache(
    async () => (await stripe.subscriptions.retrieve(subscriptionId)).currency ?? null,
    ['subscription-currency', 'v1', subscriptionId],
    { revalidate: 86_400 },
  )();
}

export async function dashboardPriceCurrency(
  input: {
    subscriptionStatus: string | null | undefined;
    subscriptionId: string | null | undefined;
    country: string | null | undefined;
  },
  deps: {
    readCurrency?: (subscriptionId: string) => Promise<string | null>;
    stripeEnv?: () => Promise<Record<string, string | undefined>>;
  } = {},
): Promise<DisplayCurrency> {
  try {
    if (isLiveSubscriptionStatus(input.subscriptionStatus)) {
      if (!input.subscriptionId) return 'usd';
      const currency = await (deps.readCurrency ?? subscriptionCurrency)(input.subscriptionId);
      return currency?.toLowerCase() === 'eur' ? 'eur' : 'usd';
    }
    const env = await (deps.stripeEnv ?? effectiveStripeEnv)();
    return checkoutPresentsEur(input.country, env) ? 'eur' : 'usd';
  } catch (err) {
    console.error('[dashboard-currency] read failed', err instanceof Error ? err.message : String(err));
    return 'usd';
  }
}

/**
 * The price map with every amount in EUR, from each Stripe price's own EUR
 * option. A new map: the input can be the shared cached one.
 */
export function pricesInEur(prices: StripePricesMap): StripePricesMap {
  return Object.fromEntries(
    Object.entries(prices).map(([id, p]) => [
      id,
      { ...p, monthlyCents: p.eurMonthlyCents ?? p.monthlyCents, yearlyCents: p.eurYearlyCents ?? p.yearlyCents },
    ]),
  );
}
