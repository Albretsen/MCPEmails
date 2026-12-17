import { test } from 'node:test';
import assert from 'node:assert/strict';
import { albrMultiple, albrPrice, albrTicker, ALBR_SHARES } from './albr-ticker.ts';
import { usdPerUnit } from './fx.ts';
import type { SubscriptionFacts } from './revenue-math.ts';

const DAY = 86_400;
const T0 = Date.UTC(2026, 11, 1) / 1000;

function sub(overrides: Partial<SubscriptionFacts>): SubscriptionFacts {
  return {
    id: 'sub', status: 'active', createdAt: T0, endedAt: null, cancelAtPeriodEnd: false, canceledAt: null,
    currency: 'nok', grossMonthlyMinor: 100_000, discount: { percentOff: 0, amountOffMonthlyMinor: 0 },
    billingInterval: 'month', planLabel: 'Pro', internal: false, ...overrides,
  };
}

test('multiple runs from 1x flat to 2.5x at 30% monthly growth', () => {
  assert.equal(albrMultiple(0), 1);
  assert.equal(albrMultiple(-0.5), 1);
  assert.equal(albrMultiple(0.15), 1.75);
  assert.equal(albrMultiple(0.3), 2.5);
  assert.equal(albrMultiple(4), 2.5);
  assert.equal(albrMultiple(null), 2.5);
});

test('price is ARR times multiple over the share count', () => {
  assert.equal(albrPrice(10_000, 0), (12 * 10_000) / ALBR_SHARES);
});

test('flat MRR for 40 days settles at 1x ARR', () => {
  const ticker = albrTicker([sub({ createdAt: T0 - 40 * DAY })], T0);
  assert.ok(ticker);
  assert.equal(Math.round(ticker.mrrNok), 1_000);
  assert.equal(ticker.multiple, 1);
  assert.equal(ticker.last, (12 * ticker.mrrNok) / ALBR_SHARES);
});

test('a new subscriber moves the price up inside one day candle', () => {
  const ticker = albrTicker([
    sub({ id: 'a', createdAt: T0 - 40 * DAY }),
    sub({ id: 'b', createdAt: T0 + 12 * 3_600 }),
  ], T0 + DAY - 1);
  assert.ok(ticker);
  const today = ticker.candles.at(-1)!;
  assert.ok(today.close > today.open);
  assert.equal(today.high, today.close);
  assert.equal(today.low, today.open);
});

test('a cancelled subscription stops counting when it ends; internal and incomplete never count', () => {
  const ticker = albrTicker([
    sub({ id: 'a', createdAt: T0 - 40 * DAY }),
    sub({ id: 'b', createdAt: T0 - 40 * DAY, status: 'canceled', endedAt: T0 - 10 * DAY }),
    sub({ id: 'c', createdAt: T0 - 40 * DAY, internal: true }),
    sub({ id: 'd', createdAt: T0 - 40 * DAY, status: 'incomplete_expired', endedAt: T0 }),
  ], T0);
  assert.ok(ticker);
  assert.equal(Math.round(ticker.mrrNok), 1_000);
});

test('USD subscriptions are converted to NOK', () => {
  const ticker = albrTicker([sub({ currency: 'usd', grossMonthlyMinor: 1_000, createdAt: T0 - 40 * DAY })], T0);
  assert.ok(ticker);
  const rate = usdPerUnit('nok', '2026-12')!;
  assert.equal(Math.round(ticker.mrrNok), Math.round(10 / rate));
});

test('no paying subscriptions gives no ticker', () => {
  assert.equal(albrTicker([], T0), null);
});
