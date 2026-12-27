/**
 * What a price costs in the currency a subscription is billed in.
 *
 * WHY. Every sold price is a USD price with `currency_options` for EUR, BRL,
 * JPY and INR. A subscription billed in one of those still carries the USD
 * price object: `subscription.currency` is 'inr' while
 * `item.price.unit_amount` is 900, the US cents. Pairing the two told an
 * Indian Personal customer their plan costs 9 rupees; they pay 499.
 *
 * RULE. Never print `price.unit_amount` next to `subscription.currency`. Ask
 * here. The answer is null when the amount cannot be read, and the caller
 * then says nothing or refuses: a missing figure is recoverable, a wrong one
 * is a promise about money.
 */
import { basePlanItem } from '@/lib/stripe/plans';

export interface PriceWithOptions {
  currency?: string | null;
  unit_amount?: number | null;
  currency_options?: Record<string, { unit_amount?: number | null }> | null;
}

export interface PriceReader {
  prices: {
    retrieve(id: string, params?: { expand?: string[] }): Promise<unknown>;
  };
}

/** The amount in `currency` a price object already carries, or null. Pure. */
export function amountOnPrice(price: PriceWithOptions, currency: string): number | null {
  const code = currency.toLowerCase();
  if ((price.currency ?? code).toLowerCase() === code) return price.unit_amount ?? null;
  return price.currency_options?.[code]?.unit_amount ?? null;
}

/** The amount in `currency` of one unit of a price, read from Stripe. Never throws. */
export async function priceAmountIn(
  stripe: PriceReader,
  priceId: string,
  currency: string,
): Promise<number | null> {
  try {
    const price = (await stripe.prices.retrieve(priceId, { expand: ['currency_options'] })) as PriceWithOptions;
    return amountOnPrice(price, currency);
  } catch (err) {
    console.error(
      '[billed-amount] could not read a price:',
      priceId,
      currency,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

interface BilledSubscription {
  currency?: string | null;
  items: {
    data: Array<{ price: { id: string } & PriceWithOptions; quantity?: number | null }>;
  };
}

/**
 * What the subscription's plan item costs per interval, in the currency it is
 * billed in: unit amount times quantity (Business is billed per person). The
 * per-mailbox add-on is not included. Reads Stripe only when the price object
 * is in another currency than the subscription.
 */
export async function billedPlanAmount(
  stripe: PriceReader,
  subscription: BilledSubscription,
): Promise<number | null> {
  const item = basePlanItem(subscription.items.data);
  if (!item?.price) return null;
  const currency = subscription.currency ?? item.price.currency ?? 'usd';
  const sameCurrency = (item.price.currency ?? currency).toLowerCase() === currency.toLowerCase();
  const unit = sameCurrency
    ? item.price.unit_amount ?? null
    : amountOnPrice(item.price, currency) ?? (await priceAmountIn(stripe, item.price.id, currency));
  return unit == null ? null : unit * (item.quantity ?? 1);
}
