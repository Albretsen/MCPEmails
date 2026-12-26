// ---------------------------------------------------------------------------
// The cancellation emails of a subscription billed in rupees quote rupees.
//
// Stripe keeps the USD price object on it, so the payload used to pair 900
// (US cents) with 'inr' and the email would have said 9 rupees. Also pinned:
// the interval is written, so the email never infers it from the amount.
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';

import { DAY, PRICES, deliver, inSeconds, seed, state, sub } from './route.plan-change-harness.ts';

afterEach(() => {
  process.env.BILLING_LIFECYCLE_EMAILS = 'off';
});

const END = inSeconds(10 * DAY);
const RUPEES = { id: PRICES.personalMonth, currency: 'usd', unit_amount: 900, currency_options: { inr: { unit_amount: 49900 } } };

function rupees(overrides: Parameters<typeof sub>[0] = {}) {
  return sub({ price: PRICES.personalMonth, amount: 900, currency: 'inr', cancelAt: END, periodEnd: new Date(END * 1000).toISOString(), ...overrides });
}

for (const [name, type, overrides] of [
  ['a scheduled cancel', 'customer.subscription.updated', {}],
  ['an immediate end', 'customer.subscription.deleted', { status: 'canceled' }],
] as const) {
  test(`${name} queues the rupee amount and the interval`, async () => {
    seed();
    state.price = RUPEES;
    process.env.BILLING_LIFECYCLE_EMAILS = 'on';
    assert.equal((await deliver(type, rupees(overrides))).status, 200);
    const rows = state.db.table('billing_email_sends');
    assert.ok(rows.length > 0, 'something is queued');
    for (const row of rows) {
      const payload = row.payload as { amountCents: number; currency: string; interval: string };
      assert.deepEqual([payload.amountCents, payload.currency, payload.interval], [49900, 'inr', 'month'], String(row.template));
    }
  });
}
