/**
 * The money reads behind the kiosk board.
 *
 * Two sources, deliberately, because the two questions have different homes.
 *
 * WHAT WE ARE PAID comes from Stripe. Postgres stores a plan id and a period
 * end but never an amount, an interval or a coupon, so any MRR derived from it
 * would be our own price table wearing a customer's name. See revenue-math.ts
 * for the full argument and the arithmetic.
 *
 * HOW PEOPLE GET THERE comes from `product_funnel_events`. A pricing view, a
 * started checkout and, above all, an abandoned one leave no trace in Stripe:
 * an abandoned checkout is either an `incomplete` subscription or nothing at
 * all, and neither can be told apart from a card that simply failed. Our own
 * funnel table is the only place that knows someone tried.
 *
 * BOTH EXCLUDE OUR OWN ACCOUNTS, on owner email, the same rule the rest of the
 * growth reporting uses. This matters more here than anywhere else on the
 * board: the owner's dashboard visits and live test purchases are a large
 * fraction of every billing event ever recorded, and left in they would turn
 * the pricing rung of the funnel into a measure of our own browsing.
 */

import { cache } from 'react';
import type Stripe from 'stripe';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { basePlanItem, getPlanByStripePriceId, planDisplayName } from '@/lib/stripe/plans';
import { internalAccountMatchers, isInternalAccount } from '@/lib/analytics/internal-accounts';
import { GROWTH_TAGS, cachedSection, type GrowthResult } from '@/lib/analytics/growth-queries';
import { createGate } from '@/lib/analytics/rpc-gate';
import {
  DEFAULT_VALUATION_ARR_MULTIPLE,
  monthlyFromInterval,
  pausedNow,
  priceInCurrency,
  scheduledToStop,
  summarizeSubscriptions,
  taxInclusiveRatio,
  type CurrencyOptions,
  type DiscountFacts,
  type RevenueSummary,
  type SubscriptionFacts,
} from '@/lib/analytics/revenue-math';
// Cash arithmetic is shared with /admin/growth's money panel rather than
// reimplemented, for the same reason summarizeSubscriptions is: two surfaces
// that compute the same figure independently eventually disagree about it in
// public.
import { rollUpCash, stripeMode, type CashMonth } from '@/lib/analytics/cash-math';
import { chargesInUsd, type ChargeAmounts } from '@/lib/analytics/fx';
import { albrTicker, type AlbrTicker } from '@/lib/analytics/albr-ticker';

const WEEK = 7 * 86_400;
/** Weeks are counted from here. Anything older comes with the first one. */
const FIRST_WEEK = Date.UTC(2026, 7, 1) / 1000;

/**
 * A whole Stripe list, newest first, read up to eight weeks at a time.
 *
 * Stripe gives 100 rows per request, and each request needs the last row of the
 * one before it. At 2 to 3 seconds each, a full read in one line took 22 s by
 * December 2026 and grew with every payment. The weeks meet without a gap or an
 * overlap, and the newest has no end. A failed page rejects the whole read, so
 * a partial result can never replace the last good snapshot.
 */
async function readByWeek<T>(list: (created: Stripe.RangeQueryParam) => AsyncIterable<T>): Promise<T[]> {
  const weeks = [FIRST_WEEK];
  while (weeks[0] + WEEK < Date.now() / 1000) weeks.unshift(weeks[0] + WEEK);
  const gate = createGate(8);
  const read = await Promise.all(weeks.map((start, i) => gate(async () => {
    const rows: T[] = [];
    const created = { ...(start > FIRST_WEEK && { gte: start }), ...(i > 0 && { lt: weeks[i - 1] }) };
    for await (const row of list(created)) rows.push(row);
    return rows;
  })));
  return read.flat();
}

export async function readSubscriptions(stripe: Stripe) {
  const subscriptions = await readByWeek((created) => stripe.subscriptions.list({
    status: 'all', limit: 100, created, expand: SUBSCRIPTION_EXPAND,
  }));
  return { subscriptions, options: await loadCurrencyOptions(stripe, subscriptions) };
}

// Keep expanded customer/invoice objects request-local. The named table and
// the anonymous metrics share this work on a cold render.
export const subscriptionSnapshot = cache(async () => {
  const { stripe } = await import('@/lib/stripe/client');
  return readSubscriptions(stripe);
});

async function loadFacts() {
  const { subscriptions, options } = await subscriptionSnapshot();
  return subscriptions.map((sub) => subscriptionFacts(sub, options));
}

// A change of reporting window only changes the arithmetic.
export const fetchFacts = cache(() =>
  cachedSection(['subscription_facts'], GROWTH_TAGS.revenue, loadFacts));

export async function fetchRecurringRevenue(windowDays: number): Promise<GrowthResult<RevenueSummary>> {
  const result = await fetchFacts();
  if (!result.ok) return result;
  return {
    ...result,
    data: summarizeSubscriptions(result.data, {
      nowSeconds: Math.floor(Date.parse(result.fetchedAt) / 1000), windowDays,
    }),
  };
}

/**
 * The ALBR toy share price, rebuilt from the same cached subscription facts as
 * MRR so it costs no extra Stripe read. See albr-ticker.ts for the formula.
 */
export async function fetchAlbrTicker(): Promise<GrowthResult<AlbrTicker | null>> {
  const result = await fetchFacts();
  if (!result.ok) return result;
  return { ...result, data: albrTicker(result.data, Math.floor(Date.now() / 1000)) };
}

export async function loadRecurringRevenue(windowDays: number): Promise<RevenueSummary> {
  return summarizeSubscriptions(await loadFacts(), { nowSeconds: Math.floor(Date.now() / 1000), windowDays });
}

/**
 * The expansions every subscription read asks for. Shared with
 * operator-revenue.ts so the two pages price a subscription from the same
 * objects. `data.latest_invoice` costs no extra request: it rides on the same
 * paged list call, and is what `taxInclusiveRatio` reads.
 */
export const SUBSCRIPTION_EXPAND = ['data.customer', 'data.discounts.source.coupon', 'data.latest_invoice'];

/**
 * `currency_options` for every price a subscription bills in a currency other
 * than the price's own, keyed by price id.
 *
 * A subscription item's price never carries `currency_options` (Stripe only
 * returns it on request, and the expansion is too deep to ask for on a
 * subscription list), so a EUR subscriber on a multi-currency USD price would
 * otherwise be priced at the USD figure. One paged price list fills the gap,
 * and only when such a subscription exists: an all-USD account makes no extra
 * call at all. A failure here degrades to pricing those subscriptions in the
 * price's own currency rather than taking the tile down.
 */
export async function loadCurrencyOptions(
  stripe: Stripe,
  subscriptions: Stripe.Subscription[],
): Promise<Map<string, CurrencyOptions>> {
  const options = new Map<string, CurrencyOptions>();
  const needed = subscriptions.some((subscription) =>
    subscription.items.data.some((item) => item.price.currency !== subscription.currency));
  if (!needed) return options;
  try {
    for await (const price of stripe.prices.list({ limit: 100, expand: ['data.currency_options'] })) {
      if (price.currency_options) options.set(price.id, price.currency_options as CurrencyOptions);
    }
  } catch (error) {
    console.warn('[kiosk-revenue] price currency_options read failed', error);
  }
  return options;
}

/**
 * Each item's unit amount in the currency the subscription is billed in, and
 * whether the plan's own price includes VAT.
 *
 * When any item has no amount in the subscription's currency (its options
 * were not readable), the whole subscription is priced in the price's own
 * currency instead, so an amount is never paired with the wrong currency.
 */
export function pricedItems(
  subscription: Stripe.Subscription,
  currencyOptions?: Map<string, CurrencyOptions>,
): {
  currency: string;
  items: { item: Stripe.SubscriptionItem; unitAmount: number }[];
  taxInclusive: boolean;
} {
  const items = subscription.items.data;
  const resolve = (price: Stripe.Price) =>
    priceInCurrency(
      price,
      subscription.currency,
      (price.currency_options as CurrencyOptions | undefined) ?? currencyOptions?.get(price.id),
    );
  const resolved = items.map((item) => ({ item, inCurrency: resolve(item.price) }));
  const base = basePlanItem(items);
  if (resolved.every((row) => row.inCurrency !== null)) {
    const baseRow = resolved.find((row) => row.item === base);
    return {
      currency: subscription.currency,
      items: resolved.map((row) => ({ item: row.item, unitAmount: row.inCurrency?.unitAmount ?? 0 })),
      taxInclusive: baseRow?.inCurrency?.taxBehavior === 'inclusive',
    };
  }
  return {
    currency: base?.price.currency ?? items[0]?.price.currency ?? subscription.currency,
    items: items.map((item) => ({ item, unitAmount: item.price.unit_amount ?? 0 })),
    taxInclusive: base?.price.tax_behavior === 'inclusive',
  };
}

/** Reduce a Stripe subscription to the facts revenue-math.ts works on. */
export function subscriptionFacts(
  subscription: Stripe.Subscription,
  currencyOptions?: Map<string, CurrencyOptions>,
): SubscriptionFacts {
  const items = subscription.items.data;
  // The plan's own item, not whichever comes first: a Business subscription
  // also carries the per-mailbox add-on, which is not a plan.
  const plan = basePlanItem(items);
  const first = plan?.price;
  const interval = first?.recurring?.interval ?? 'month';
  const intervalCount = first?.recurring?.interval_count ?? 1;
  const priced = pricedItems(subscription, currencyOptions);

  // Summed across items so a subscription with an add-on is priced whole.
  // A price with no `unit_amount` is tiered or metered and contributes nothing
  // here; we sell neither, and inventing a figure for one would be worse than
  // understating it.
  const grossMonthlyMinor = priced.items.reduce((total, { item, unitAmount }) => {
    const price = item.price;
    const quantity = item.quantity ?? 1;
    return total + monthlyFromInterval(unitAmount * quantity, price.recurring?.interval ?? interval, price.recurring?.interval_count ?? intervalCount);
  }, 0);

  const ratio = taxInclusiveRatio(priced.taxInclusive, subscription.latest_invoice);
  return {
    id: subscription.id,
    status: subscription.status,
    createdAt: subscription.created,
    endedAt: subscription.ended_at,
    cancelAtPeriodEnd: scheduledToStop(subscription),
    periodEnd: plan?.current_period_end,
    cancelAt: subscription.cancel_at,
    canceledAt: subscription.canceled_at,
    currency: priced.currency,
    grossMonthlyMinor,
    discount: discountFacts(subscription, interval, intervalCount, priced.currency),
    ...(ratio === undefined ? {} : { taxInclusiveRatio: ratio }),
    billingInterval: interval,
    planLabel: planLabel(first),
    internal: isInternalAccount(customerEmail(subscription.customer)),
    paused: pausedNow(subscription, Math.floor(Date.now() / 1000)),
  };
}

/**
 * Coupons, normalised to a month.
 *
 * A flat `amount_off` is taken off each invoice, so on a yearly subscription
 * it is one twelfth of that per month. Percentages are summed and clamped by
 * the math module; Stripe stacking two percentage coupons on one subscription
 * is not something we do, and summing is the direction that understates.
 *
 * An unresolved coupon (a bare id) cannot be valued. It is ignored rather than
 * guessed, which overstates revenue slightly; we always ask for the expansion,
 * so this is a guard rather than a path. The same goes for a flat coupon in
 * another currency with no option for this one: dollars off a euro price are
 * not a figure we can subtract.
 */
function discountFacts(
  subscription: Stripe.Subscription,
  interval: string,
  intervalCount: number,
  currency: string,
): DiscountFacts {
  let percentOff = 0;
  let amountOffMonthlyMinor = 0;
  for (const discount of subscription.discounts ?? []) {
    if (typeof discount === 'string') continue;
    // In the pinned API version the coupon hangs off `source`, and is a bare
    // id unless the expansion above resolved it. Verified against a live
    // 100% off coupon rather than read off the type.
    const coupon = discount.source?.coupon;
    if (!coupon || typeof coupon === 'string') continue;
    if (coupon.percent_off) percentOff += coupon.percent_off;
    const amountOff = couponAmountOff(coupon, currency);
    if (amountOff) amountOffMonthlyMinor += monthlyFromInterval(amountOff, interval, intervalCount);
  }
  return { percentOff, amountOffMonthlyMinor };
}

/** A flat coupon's amount in `currency`, or null when it has none in it. */
export function couponAmountOff(coupon: Stripe.Coupon, currency: string): number | null {
  if (!coupon.amount_off) return null;
  if (!coupon.currency || coupon.currency === currency) return coupon.amount_off;
  return coupon.currency_options?.[currency]?.amount_off ?? null;
}

/**
 * The plan as a person would say it.
 *
 * Resolved through the canonical price table so a renamed tier renames here
 * too, and so a subscription still billing on a price retired in the 2026-08-19
 * repricing is named rather than lumped into "Other".
 */
function planLabel(price: Stripe.Price | undefined): string {
  if (!price) return 'Other';
  const match = getPlanByStripePriceId(price.id);
  if (match) return `${planDisplayName(match.plan.id)} ${match.interval === 'year' ? 'yearly' : 'monthly'}`;
  return price.nickname ?? 'Other';
}

function customerEmail(customer: Stripe.Subscription['customer']): string | null {
  if (!customer || typeof customer === 'string') return null;
  if (customer.deleted) return null;
  return customer.email ?? null;
}

/** How far external accounts get down the road to paying us. All time. */
export type CheckoutFunnel = {
  /** Workspaces that looked at the plans while signed in. */
  pricingViewed: number;
  /** Workspaces Stripe handed a hosted checkout page to. */
  checkoutStarted: number;
  /** Workspaces whose checkout Stripe confirmed as paid. */
  checkoutCompleted: number;
  /** Started and never finished: the money left on Stripe's page. */
  abandoned: number;
  /** Workspaces where creating the checkout itself failed. */
  checkoutFailed: number;
  /** Existing subscribers who opened the billing portal. */
  portalOpened: number;
  /**
   * Workspaces that moved UP a tier after already paying, and the ones that
   * moved down. Counted apart from `checkoutCompleted` on purpose: an in-place
   * plan change is expansion or contraction on an existing customer, never a
   * new sale, and folding either into "Paid" would report the same customer
   * twice and a downgrade as growth.
   */
  planUpgraded: number;
  planDowngraded: number;
  /** Workspaces dropped from every count above because they are ours. */
  internalExcluded: number;
  /** When the most recent checkout completed, ISO, or null if none ever has. */
  lastCompletedAt: string | null;
};

/** Signed-up workspaces and how many of them ever completed a checkout. */
export type ConversionCohort = { workspaces: number; paid: number };

export type SignupConversion = {
  /** Workspaces created inside the window, and how many of those have paid. */
  window: ConversionCohort;
  /** Every external workspace ever, and how many have ever paid. */
  allTime: ConversionCohort;
};

// One aggregate for both consumers, including workspaces without billing events.
const fetchBillingMetrics = cache((days: number) =>
  cachedSection(['billing_metrics', String(days)], GROWTH_TAGS.revenue, async () => {
    const { emails, domains } = internalAccountMatchers();
    const { data, error } = await createServiceRoleClient().rpc('growth_billing_metrics', {
      p_days: days, p_internal_emails: emails, p_internal_domains: domains,
    }).single();
    if (error) throw new Error(error.message);
    return {
      funnel: {
        pricingViewed: data.pricing_viewed, checkoutStarted: data.checkout_started,
        checkoutCompleted: data.checkout_completed, abandoned: data.abandoned,
        checkoutFailed: data.checkout_failed, portalOpened: data.portal_opened,
        planUpgraded: data.plan_upgraded, planDowngraded: data.plan_downgraded,
        internalExcluded: data.internal_excluded, lastCompletedAt: data.last_completed_at,
      },
      conversion: {
        window: { workspaces: data.recent, paid: data.recent_paid },
        allTime: { workspaces: data.total, paid: data.total_paid },
      },
    };
  }));

export async function fetchCheckoutFunnel(days = 28): Promise<GrowthResult<CheckoutFunnel>> {
  const result = await fetchBillingMetrics(days);
  return result.ok ? { ...result, data: result.data.funnel } : result;
}

export async function fetchSignupConversion(days: number): Promise<GrowthResult<SignupConversion>> {
  const result = await fetchBillingMetrics(days);
  return result.ok ? { ...result, data: result.data.conversion } : result;
}

/* -------------------------------------------------------------------- cash */

/**
 * How much money has actually arrived.
 *
 * A DIFFERENT QUESTION FROM MRR, AND THE TWO ARE MEANT TO DISAGREE. The first
 * sale was a year up front: $48 landed in a single August afternoon and the MRR
 * it created is $4. A board showing only MRR hides every dollar that has ever
 * reached the bank, and a board showing only cash would claim the business
 * earns twelve times what it recurringly does and then appear to lose all of it
 * the following month. Both are on the tile, labelled, and a reader who notices
 * they differ has understood the business rather than found a bug.
 *
 * CHARGES, NOT INVOICES, for the reason cash-math.ts gives: an invoice can be
 * settled from a credit balance that moved no money. Refunds are netted off the
 * month the charge landed in, not the month the refund happened.
 *
 * OUR OWN PURCHASES ARE NOT INCOME. The live 100%-off test purchases would
 * otherwise appear here as cash that never arrived, which is the same class of
 * error that once had the kiosk reporting our own test account as a customer.
 * Same `isInternalAccount` rule as everywhere else, including the plus-tag
 * aliasing.
 *
 * Keep only the monetary fields as each page arrives. Expanded customer
 * details are needed only to exclude internal accounts.
 */
export type CashCollected = {
  /** Always 'usd': charges in other currencies are converted (fx.ts). */
  currency: string;
  /** Net of refunds, across the whole history read. */
  allTimeMinor: number;
  last30Minor: number;
  /** Net cash by UTC month, oldest first. Feeds the money view's chart. */
  months: CashMonth[];
  /** Charges counted. Zero is a real answer, not a failure. */
  charges: number;
  /** ISO date of the oldest charge read, or null when there are none. */
  since: string | null;
  /** Older cached snapshots may have capped the history. */
  truncated: boolean;
  /** `test` means these are not real dollars. The tile must say so. */
  mode: 'live' | 'test' | 'unknown';
  /** Currencies of charges left out because fx.ts has no rate for them. */
  otherCurrencies: string[];
};

export async function readCashCharges(stripe: Stripe) {
  return chargesInUsd(await readByWeek<ChargeAmounts>(async function* (during) {
    for await (const charge of stripe.charges.list({ limit: 100, created: during, expand: ['data.customer'] })) {
      if (charge.status !== 'succeeded' || isInternalAccount(chargeEmail(charge))) continue;
      const { amount, amount_refunded, currency, created } = charge;
      yield { amount, amount_refunded, currency, created };
    }
  }));
}

export const fetchCashCollected = cache(async (): Promise<GrowthResult<CashCollected>> => {
  return cachedSection<CashCollected>(['cash_collected'], GROWTH_TAGS.revenue, async () => {
    // Imported inside the cached read for the same reason fetchRecurringRevenue
    // does it: an unset STRIPE_SECRET_KEY throws at import time, and at module
    // scope that throw takes the whole board down rather than one tile.
    const { stripe } = await import('@/lib/stripe/client');
    const { rows: counted, otherCurrencies } = await readCashCharges(stripe);
    const months = rollUpCash(counted);
    const thirtyDaysAgo = Date.now() - 30 * 86_400_000;

    return {
      // Converted, not "whichever currency the first charge was in": that
      // rule summed euros as dollars once a second currency arrived.
      currency: 'usd',
      allTimeMinor: months.reduce((total, month) => total + month.netMinor, 0),
      last30Minor: counted
        .filter((charge) => Date.parse(charge.at) >= thirtyDaysAgo)
        .reduce((total, charge) => total + charge.grossMinor - charge.refundedMinor, 0),
      months,
      charges: counted.length,
      since: counted[counted.length - 1]?.at ?? counted[0]?.at ?? null,
      truncated: false,
      mode: stripeMode(process.env.STRIPE_SECRET_KEY),
      otherCurrencies,
    };
  });
});

/**
 * The multiple behind the board's valuation figure.
 *
 * Read here rather than in revenue-math.ts so that module stays unit testable
 * without a process environment. An unparseable value falls back to the default
 * rather than to zero: a misconfigured variable should not silently value the
 * company at nothing, which is a number somebody would believe.
 */
export function valuationMultiple(): number {
  const raw = Number.parseFloat(process.env.COMPANY_VALUATION_ARR_MULTIPLE ?? '');
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_VALUATION_ARR_MULTIPLE;
}

/** Stripe puts the payer's address on the expanded customer, not on the charge. */
function chargeEmail(charge: Stripe.Charge): string | null {
  const customer = charge.customer;
  if (customer && typeof customer !== 'string' && !customer.deleted && customer.email) {
    return customer.email;
  }
  return charge.billing_details?.email ?? charge.receipt_email ?? null;
}
