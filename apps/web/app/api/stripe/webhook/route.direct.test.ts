import assert from 'node:assert/strict';
import test from 'node:test';
import { POST, state } from './route.plan-change-harness.ts';

test('direct staging rejects live and unmarked events before the ledger', async t => {
  const before = process.env;
  process.env = { ...before, EU_DIRECT_STAGING: '1', APP_ENV: 'staging' };
  t.after(() => { process.env = before; });
  for (const livemode of [true, undefined, false]) {
    const id = 'evt_direct_' + String(livemode);
    const request = new Request('https://staging.mcpemails.com/api/stripe/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=stub' },
      body: JSON.stringify({ id, type: 'test.fixture', created: 1790000000, livemode, data: { object: {} } }),
    });
    const response = await POST(request as unknown as Parameters<typeof POST>[0]);
    assert.equal(response.status, livemode === false ? 200 : 400);
    assert.equal(state.ledger.has(id), livemode === false);
  }
});
