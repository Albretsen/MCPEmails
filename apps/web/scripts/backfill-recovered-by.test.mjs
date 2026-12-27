import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeSupabase } from '../src/lib/billing/fake-supabase.ts';
import { backfill } from './backfill-recovered-by.mjs';

const table = 'billing_email_sends';
function row(id, scope, overrides = {}) {
  return {
    id, scope_key: scope, stripe_customer_id: 'cus_test', template: 'dunning_3',
    cancel_reason: 'payment_recovered', cancelled_at: '2026-10-31', sent_at: null,
    recovered_by: 'unknown', failed: 'pm_old', ...overrides,
  };
}

function setup(rows) {
  const db = new FakeSupabase();
  db.seed(table, rows);
  const stripe = {
    invoices: {
      retrieve: async (id) => ({
        customer: 'cus_test', status: 'paid',
        payments: { data: [{ status: 'paid', payment: { payment_intent: {
          status: 'succeeded', latest_charge: 'ch_' + id,
        } } }] },
      }),
    },
    charges: {
      retrieve: async (id) => ({
        status: 'succeeded', payment_method: id === 'ch_in_new' ? 'pm_new' : 'pm_old',
        payment_method_details: { card: { three_d_secure: null } },
      }),
    },
  };
  return { db, stripe, run: (digest) => backfill(db, stripe, 'test', digest) };
}

test('dry run and reviewed rerun repair only attributable unknown recoveries, including sent rows', async () => {
  const { db, run } = setup([
    row(1, 'in_new'),
    row(2, 'in_new', { template: 'dunning_1', sent_at: '2026-10-30', cancel_reason: null, cancelled_at: null }),
    row(3, 'in_old'),
    row(4, 'in_missing', { failed: null }),
    row(5, 'in_known', { recovered_by: 'retry' }),
    row(6, 'in_historical', { recovered_by: null }),
    row(7, 'in_open', { cancel_reason: null, cancelled_at: null }),
    row(8, 'in_new', { template: 'winback_14' }),
    row(9, 'in_mixed'),
    row(10, 'in_mixed', { template: 'dunning_7', recovered_by: 'customer' }),
    row(11, 'in_conflict'),
    row(12, 'in_conflict', { template: 'dunning_7', failed: 'pm_other' }),
  ]);
  const before = structuredClone(db.table(table));
  const { digest, ...counts } = await run();
  assert.deepEqual(counts, { customer: 1, retry: 1, unresolved: 1, skipped: 3, rows: 3, written: 0 });
  await assert.rejects(run('stale'), /Plan changed/);
  assert.deepEqual(db.table(table), before);
  assert.equal((await run(digest)).written, 3);
  assert.equal((await run(digest)).written, 0);
  before[0].recovered_by = before[1].recovered_by = 'customer';
  before[2].recovered_by = 'retry';
  assert.deepEqual(db.table(table), before);
});

test('a failed Stripe read aborts before any writes', async () => {
  const { db, stripe, run } = setup([row(1, 'in_old'), row(2, 'in_new')]);
  const { digest } = await run();
  const retrieve = stripe.charges.retrieve;
  stripe.charges.retrieve = async (id) => {
    if (id === 'ch_in_new') throw new Error('unavailable');
    return retrieve(id);
  };
  await assert.rejects(run(digest), /unavailable/);
  assert.ok(db.table(table).every((r) => r.recovered_by === 'unknown'));
});

test('a concurrent attribution is never overwritten', async () => {
  const { db, stripe, run } = setup([row(1, 'in_old')]);
  const { digest } = await run();
  const retrieve = stripe.charges.retrieve;
  stripe.charges.retrieve = async (id) => {
    db.table(table)[0].recovered_by = 'customer';
    return retrieve(id);
  };
  await assert.rejects(run(digest), /Concurrent change/);
  assert.equal(db.table(table)[0].recovered_by, 'customer');
});
