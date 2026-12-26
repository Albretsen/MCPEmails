import test from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import { readCashCharges, readSubscriptions, subscriptionFacts } from './kiosk-revenue.ts';
import { summarizeSubscriptions } from './revenue-math.ts';

/** Stripe's `created` filter. */
const inRange = (at: number, { gte = -Infinity, lt = Infinity }: Stripe.RangeQueryParam) => at >= gte && at < lt;

function history(fail = false) {
  return {
    subscriptions: {
      async *list({ status, limit, created }: Stripe.SubscriptionListParams) {
        assert.equal(status, 'all');
        assert.equal(limit, 100);
        for (let i = 0; i < 547; i++) {
          if (!inRange(1_790_000_000 - i, created as Stripe.RangeQueryParam)) continue;
          if (fail && i === 500) throw new Error('page unavailable');
          yield {
            id: 'sub_' + i, created: 1_790_000_000 - i, status: i === 1 ? 'canceled' : 'active',
            currency: 'usd', discounts: [], customer: 'cus_test', ended_at: null, canceled_at: null,
            items: { data: [{ quantity: 1, price: {
              id: 'price_test', currency: 'usd', unit_amount: i === 546 ? 3000 : 500,
              recurring: { interval: 'month', interval_count: 1 },
            } }] },
          };
        }
      },
    },
  } as unknown as Stripe;
}

test('older paying subscribers still contribute to MRR beyond the fifth page', async () => {
  const { subscriptions, options } = await readSubscriptions(history());
  assert.equal(subscriptions.length, 547);
  const revenue = summarizeSubscriptions(subscriptions.map((s) => subscriptionFacts(s, options)), {
    nowSeconds: 1_795_000_000, windowDays: 28,
  });
  assert.equal(revenue.payingCustomers, 546);
  assert.equal(revenue.mrrMinor, 545 * 500 + 3000);
});

test('late page failure rejects the snapshot instead of reporting a lower MRR', async () => {
  await assert.rejects(readSubscriptions(history(true)), /page unavailable/);
});

test('cash includes older charges past 1000 and excludes failed and internal payments', async () => {
  const stripe = {
    charges: {
      async *list({ created }: Stripe.ChargeListParams) {
        const charge = { status: 'succeeded', amount: 500, created: 1_790_000_000, currency: 'usd' };
        if (!inRange(charge.created, created as Stripe.RangeQueryParam)) return;
        for (let i = 0; i < 1000; i++) yield charge;
        yield { ...charge, status: 'failed' };
        yield { ...charge, customer: { email: 'test@mcpemails.com' } };
        yield { ...charge, amount_refunded: 100 };
      },
    },
  } as unknown as Stripe;
  const { rows } = await readCashCharges(stripe);
  assert.equal(rows.length, 1001);
  assert.equal(rows.at(-1)?.refundedMinor, 100);
});

test('every payment is read once and newest first, with a few weeks read at a time', async () => {
  const week = 7 * 86_400;
  const now = Math.floor(Date.now() / 1000);
  // After the newest week, then both sides of every seam back to long before the first.
  const paid = [now + week, now];
  for (let seam = Date.UTC(2026, 7, 1) / 1000 - 3 * week; seam < now; seam += week) paid.push(seam, seam - 1);
  paid.sort((a, b) => b - a);

  let reading = 0;
  let most = 0;
  const stripe = {
    charges: {
      async *list({ created }: Stripe.ChargeListParams) {
        most = Math.max(most, reading += 1);
        await new Promise((resolve) => setTimeout(resolve, 1));
        for (const at of paid) {
          if (inRange(at, created as Stripe.RangeQueryParam)) yield { status: 'succeeded', amount: 500, created: at, currency: 'usd' };
        }
        reading -= 1;
      },
    },
  } as unknown as Stripe;
  const { rows } = await readCashCharges(stripe);
  assert.deepEqual(rows.map((row) => Date.parse(row.at) / 1000), paid);
  assert.equal(most, 8);
});
