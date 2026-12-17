/**
 * ALBR: a pretend share price for Albretsen AS, drawn like a stock on the kiosk.
 *
 * IT IS A TOY, NOT A VALUATION. The shares are not listed and nothing trades.
 * It is one formula applied to Stripe's subscription history, so the wall shows
 * the business moving the way a ticker would. Do not quote it to anyone.
 *
 * THE FORMULA, per hour h:
 *
 *   mrr(h)      net MRR in NOK of every external subscription paying at h
 *   growth(h)   mrr(h) / mrr(h - 30 days) - 1
 *   multiple(h) BASE + PREMIUM * clamp(growth(h) / FULL_PREMIUM_GROWTH, 0, 1)
 *   price(h)    12 * mrr(h) * multiple(h) / SHARES
 *
 * So the company is worth 1x ARR flat, and up to 2.5x ARR while MRR grows 30%
 * a month or faster. Slowing growth compresses the multiple, as it would.
 *
 * WHY HOURLY: a day of 24 prices gives a real candle (open, high, low, close)
 * with no invented noise. Every wiggle is a subscription starting or ending.
 *
 * KNOWN SIMPLIFICATIONS: each subscription is priced at what it pays now (an
 * upgrade is backdated to its start), coupons are applied for the whole life,
 * and a paused subscription counts as paying. History is rebuilt on every read,
 * so the chart continues on its own as Stripe changes.
 */

import { monthOf, toUsdMinor, usdPerUnit } from './fx.ts';
import { netMonthlyMinor, type SubscriptionFacts } from './revenue-math.ts';

/** Albretsen AS share count (aksjekapital 30 000 kr, 1 kr per share). */
export const ALBR_SHARES = 30_000;
export const ALBR_BASE_MULTIPLE = 1;
export const ALBR_GROWTH_PREMIUM = 1.5;
/** 30-day MRR growth that earns the whole premium. */
export const ALBR_FULL_PREMIUM_GROWTH = 0.3;

const HOUR = 3_600;
const DAY = 86_400;
const GROWTH_LOOKBACK_HOURS = 30 * 24;

/** Statuses that ever paid. `incomplete*` and `trialing` never did. */
const PAID_STATUSES = new Set(['active', 'past_due', 'unpaid', 'canceled']);

export type AlbrCandle = {
  /** `YYYY-MM-DD`, UTC. */
  day: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type AlbrTicker = {
  candles: AlbrCandle[];
  last: number;
  /** Close of the previous day, null on the first day. */
  previousClose: number | null;
  marketCapNok: number;
  multiple: number;
  mrrNok: number;
};

export function albrMultiple(growth: number | null): number {
  const g = growth == null || !Number.isFinite(growth) ? 1 : growth;
  const share = Math.min(1, Math.max(0, g / ALBR_FULL_PREMIUM_GROWTH));
  return ALBR_BASE_MULTIPLE + ALBR_GROWTH_PREMIUM * share;
}

export function albrPrice(mrrNok: number, growth: number | null): number {
  return (12 * mrrNok * albrMultiple(growth)) / ALBR_SHARES;
}

type Span = { from: number; to: number; nokMinor: number };

function nokMinor(sub: SubscriptionFacts, atSeconds: number): number {
  const native = netMonthlyMinor(sub);
  if (native === 0) return 0;
  const month = monthOf(atSeconds);
  const usd = toUsdMinor(native, sub.currency, month);
  const nokRate = usdPerUnit('nok', month);
  if (usd == null || nokRate == null) return 0;
  return usd / nokRate;
}

/**
 * Daily candles from the first paying hour to `nowSeconds`. Today's candle is
 * the day so far.
 */
export function albrTicker(subscriptions: SubscriptionFacts[], nowSeconds: number): AlbrTicker | null {
  const now = Math.floor(nowSeconds / HOUR) * HOUR;
  const spans: Span[] = subscriptions
    .filter((sub) => !sub.internal && PAID_STATUSES.has(sub.status))
    .filter((sub) => sub.status !== 'canceled' || sub.endedAt != null)
    .map((sub) => ({ from: sub.createdAt, to: sub.endedAt ?? Infinity, nokMinor: nokMinor(sub, sub.endedAt ?? now) }))
    .filter((span) => span.nokMinor > 0 && span.to > span.from);
  if (spans.length === 0) return null;

  const first = Math.floor(Math.min(...spans.map((span) => span.from)) / DAY) * DAY;
  const hours = Math.floor((now - first) / HOUR) + 1;

  // MRR per hour by a sweep over start and end events, so the cost is the
  // number of hours plus the number of subscriptions, not their product.
  const delta = new Float64Array(hours + 1);
  const slot = (t: number) => Math.ceil((t - first) / HOUR);
  for (const span of spans) {
    const start = Math.max(0, slot(span.from));
    if (start > hours) continue;
    delta[start] += span.nokMinor;
    if (Number.isFinite(span.to)) {
      const end = slot(span.to);
      if (end <= hours) delta[Math.max(start, end)] -= span.nokMinor;
    }
  }
  const mrr = new Float64Array(hours);
  let running = 0;
  for (let i = 0; i < hours; i += 1) {
    running += delta[i];
    mrr[i] = Math.max(0, running) / 100;
  }

  const prices = new Float64Array(hours);
  for (let i = 0; i < hours; i += 1) {
    const before = i >= GROWTH_LOOKBACK_HOURS ? mrr[i - GROWTH_LOOKBACK_HOURS] : 0;
    const growth = before > 0 ? mrr[i] / before - 1 : null;
    prices[i] = albrPrice(mrr[i], growth);
  }

  const candles: AlbrCandle[] = [];
  for (let start = 0; start < hours; start += 24) {
    const end = Math.min(hours, start + 24);
    let high = -Infinity;
    let low = Infinity;
    for (let i = start; i < end; i += 1) {
      high = Math.max(high, prices[i]);
      low = Math.min(low, prices[i]);
    }
    candles.push({
      day: new Date((first + start * HOUR) * 1000).toISOString().slice(0, 10),
      // A real open gaps from the last close; here the first hour is the open.
      open: start === 0 ? prices[0] : prices[start - 1],
      high: Math.max(high, start === 0 ? prices[0] : prices[start - 1]),
      low: Math.min(low, start === 0 ? prices[0] : prices[start - 1]),
      close: prices[end - 1],
    });
  }

  const lastIndex = hours - 1;
  const before = lastIndex >= GROWTH_LOOKBACK_HOURS ? mrr[lastIndex - GROWTH_LOOKBACK_HOURS] : 0;
  const multiple = albrMultiple(before > 0 ? mrr[lastIndex] / before - 1 : null);
  const last = prices[lastIndex];
  return {
    candles,
    last,
    previousClose: candles.length > 1 ? candles[candles.length - 2].close : null,
    marketCapNok: last * ALBR_SHARES,
    multiple,
    mrrNok: mrr[lastIndex],
  };
}
