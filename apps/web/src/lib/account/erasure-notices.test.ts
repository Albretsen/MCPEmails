// Run with: npm run test:account-erasure
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_ATTEMPTS, erasureIdempotencyKey, runErasureNotices, settleStripe, type ErasureNoticeRow, type StripeOps } from './erasure-notices.ts';
import { ACCOUNT_ERASED_COPY } from '../email/account-erased-copy.ts';
import { buildAccountErasedEmail } from '../email/account-erased.ts';
import { ACCOUNT_DELETED_LOCALES } from '../email/account-deleted.ts';

function row(over: Partial<ErasureNoticeRow> = {}): ErasureNoticeRow {
  return {
    id: 1,
    email: 'gone@example.invalid',
    locale: 'en',
    source: 'purge',
    deleted_at: '2026-11-01T10:00:00Z',
    erased_at: '2026-11-30T05:10:00Z',
    stripe_customer_ids: [],
    stripe_outcome: null,
    attempts: 1,
    ...over,
  };
}

function harness(rows: ErasureNoticeRow[], stripe: Partial<StripeOps> = {}, sendOk = true) {
  const closed: { id: number; status: string; stripe_outcome: string | null }[] = [];
  const retried: { id: number; last_error: string }[] = [];
  const sent: { to: string; subject: string; text: string; idempotencyKey: string }[] = [];
  const deleted: string[] = [];
  return {
    closed,
    retried,
    sent,
    deleted,
    run: () =>
      runErasureNotices({
        store: {
          claim: async () => rows,
          close: async (id, f) => void closed.push({ id, status: f.status, stripe_outcome: f.stripe_outcome }),
          retry: async (id, f) => void retried.push({ id, last_error: f.last_error }),
        },
        stripe: {
          hasPaid: stripe.hasPaid ?? (async () => false),
          deleteCustomer: stripe.deleteCustomer ?? (async (c) => void deleted.push(c)),
        },
        send: async (e) => {
          sent.push({ to: e.to, subject: e.subject, text: e.text, idempotencyKey: e.idempotencyKey });
          return sendOk ? { ok: true, id: 'r1' } : { ok: false, reason: 'rate_limited' };
        },
        support: 'support@example.invalid',
      }),
  };
}

test('a never-paid customer is deleted and the email says so', async () => {
  const h = harness([row({ stripe_customer_ids: ['cus_a'] })]);
  const report = await h.run();
  assert.deepEqual(h.deleted, ['cus_a']);
  assert.equal(report.sent, 1);
  assert.equal(h.closed[0].status, 'sent');
  assert.equal(h.closed[0].stripe_outcome, 'deleted');
  assert.match(h.sent[0].text, /customer record at our payment processor, Stripe, is deleted too/);
  assert.match(h.sent[0].idempotencyKey, /^account-erased-1-[0-9a-f]{16}$/);
});

test('a customer that paid is kept and the email names the 5-year rule', async () => {
  const h = harness([row({ stripe_customer_ids: ['cus_paid'] })], { hasPaid: async () => true });
  await h.run();
  assert.equal(h.deleted.length, 0);
  assert.equal(h.closed[0].stripe_outcome, 'kept_paid');
  assert.match(h.sent[0].text, /stay with our payment processor, Stripe, for 5 years/);
  assert.doesNotMatch(h.sent[0].text, /is deleted too/);
});

test('no Stripe customer: no Stripe sentence', async () => {
  const h = harness([row()]);
  await h.run();
  assert.equal(h.closed[0].stripe_outcome, 'none');
  assert.doesNotMatch(h.sent[0].text, /Stripe/);
});

test('a Stripe error retries without sending, until the last attempt', async () => {
  const failing = { hasPaid: async () => { throw new Error('api_connection_error'); } };
  const first = harness([row({ stripe_customer_ids: ['cus_x'], attempts: 1 })], failing);
  await first.run();
  assert.equal(first.sent.length, 0);
  assert.equal(first.retried.length, 1);
  assert.equal(first.closed.length, 0);

  const last = harness([row({ stripe_customer_ids: ['cus_x'], attempts: MAX_ATTEMPTS })], failing);
  await last.run();
  assert.equal(last.sent.length, 1, 'the last attempt still sends');
  assert.doesNotMatch(last.sent[0].text, /Stripe/, 'without a Stripe claim it cannot back');
  assert.equal(last.closed[0].status, 'sent');
});

test('a settled Stripe outcome is reused on retry, never redone', async () => {
  let calls = 0;
  const h = harness([row({ stripe_customer_ids: ['cus_a'], stripe_outcome: 'deleted', attempts: 2 })], {
    hasPaid: async () => { calls += 1; return false; },
  });
  await h.run();
  assert.equal(calls, 0);
  assert.match(h.sent[0].text, /is deleted too/);
});

test('a send failure retries, and the last one closes as failed', async () => {
  const h = harness([row({ attempts: 1 })], {}, false);
  await h.run();
  assert.equal(h.retried.length, 1);
  const last = harness([row({ attempts: MAX_ATTEMPTS })], {}, false);
  await last.run();
  assert.equal(last.closed[0].status, 'failed');
});

test('a row without an address is closed as skipped', async () => {
  const h = harness([row({ email: null })]);
  await h.run();
  assert.equal(h.sent.length, 0);
  assert.equal(h.closed[0].status, 'skipped');
});

test('settleStripe ignores junk ids and de-duplicates', async () => {
  const deleted: string[] = [];
  const outcome = await settleStripe(
    { hasPaid: async () => false, deleteCustomer: async (c) => void deleted.push(c) },
    ['cus_a', 'cus_a', '', 'not-a-customer'],
  );
  assert.equal(outcome, 'deleted');
  assert.deepEqual(deleted, ['cus_a']);
});

test('the email: dates in Oslo time, backups date 8 days after erasure, address and support filled', () => {
  const e = buildAccountErasedEmail({
    email: 'gone@example.invalid',
    deletedAt: new Date('2026-11-01T10:00:00Z'),
    erasedAt: new Date('2026-11-30T05:10:00Z'),
    locale: 'en',
    stripe: 'none',
    support: 'support@example.invalid',
  });
  assert.equal(e.subject, 'Your MCPEmails account data is erased');
  assert.match(e.text, /gone@example\.invalid/);
  assert.match(e.text, /1 November 2026/);
  assert.match(e.text, /gone by 8 December 2026/);
  assert.match(e.text, /support@example\.invalid/);
  assert.doesNotMatch(e.html, /<script/);
});

test('every locale has every string, no unfilled placeholder, no dashes or angle brackets', () => {
  for (const locale of ACCOUNT_DELETED_LOCALES) {
    const copy = ACCOUNT_ERASED_COPY[locale];
    assert.ok(copy, locale);
    for (const [k, v] of Object.entries(copy)) {
      assert.ok(typeof v === 'string' && v.length > 0, `${locale}.${k}`);
      assert.doesNotMatch(v, /[—–<>]/, `${locale}.${k}`);
    }
    for (const stripe of ['deleted', 'kept', 'none'] as const) {
      const e = buildAccountErasedEmail({
        email: 'a@example.invalid',
        deletedAt: new Date('2026-11-01T10:00:00Z'),
        erasedAt: new Date('2026-11-30T05:10:00Z'),
        locale,
        stripe,
      });
      assert.doesNotMatch(e.text, /\{(email|date|support)\}/, `${locale} ${stripe}`);
      assert.match(e.text, /a@example\.invalid/, locale);
    }
  }
});

test('sends are paced: one pause between two sends, none before the first', async () => {
  let pauses = 0;
  const sent: string[] = [];
  await runErasureNotices({
    store: { claim: async () => [row({ id: 1 }), row({ id: 2, email: 'b@example.invalid' })], close: async () => {}, retry: async () => {} },
    stripe: { hasPaid: async () => false, deleteCustomer: async () => {} },
    send: async (e) => { sent.push(e.to); return { ok: true, id: null }; },
    pause: async () => { pauses += 1; },
  });
  assert.equal(sent.length, 2);
  assert.equal(pauses, 1);
});

test('the idempotency key differs for the same id with another recipient (staging and prod share Resend)', () => {
  assert.notEqual(erasureIdempotencyKey(1, 'a@example.invalid'), erasureIdempotencyKey(1, 'b@example.invalid'));
  assert.equal(erasureIdempotencyKey(1, 'A@example.invalid '), erasureIdempotencyKey(1, 'a@example.invalid'));
});
