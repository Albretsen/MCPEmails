// ---------------------------------------------------------------------------
// The shared billing lifecycle dispatcher: the claim is exclusive.
//
// A row due now is dispatched twice over: by the immediate kick (by id, after
// the response that queued it) and by the five-minute cron (a full sweep).
// Both may run at the same moment. These tests pin that only one of them can
// claim the row, so the customer gets one email.
//
// The fake answers `claim_billing_emails` with the SQL function's predicate,
// and its conditional UPDATE re-checks every filter at write time, as Postgres
// re-checks a WHERE after waiting on a row lock.
//
// Run: node --test --experimental-strip-types --experimental-test-module-mocks \
//        --import ./scripts/register-ts-alias.mjs src/lib/billing/lifecycle-dispatch.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

import { FakeSupabase, asClient } from '@/lib/billing/fake-supabase';

process.env.BILLING_LIFECYCLE_EMAILS = 'on';
process.env.RESEND_API_KEY = 're_unit_test';
process.env.DISPATCH_SECRET = 'dispatch_unit_secret';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let sent: Array<{ to: string; subject: string; text: string }> = [];
nodeMock.module('resend', {
  namedExports: {
    Resend: class {
      emails = {
        send: async (message: { to: string; subject: string; text: string }) => {
          // Yield, so a second dispatcher really does run while this one sends.
          await new Promise((resolve) => setTimeout(resolve, 5));
          sent.push({ to: message.to, subject: message.subject, text: message.text });
          return { data: { id: `re_${sent.length}` }, error: null };
        },
      };
    },
  },
});

const { claimRowsById, dispatchBillingEmails } = await import('./lifecycle-dispatch.ts');

const stripe = {
  subscriptions: { retrieve: async () => ({ status: 'canceled', cancel_at_period_end: false, cancel_at: null }) },
  invoices: { retrieve: async () => ({ status: 'open', amount_remaining: 900 }) },
  paymentMethods: { retrieve: async () => ({ customer: null }) },
};

const LEASE_MS = 15 * 60 * 1000;

/** The fake plus claim_billing_emails() and the auth read the dispatcher makes. */
function setup(overrides: Record<string, unknown> = {}) {
  sent = [];
  const fake = new FakeSupabase();
  fake.seed('billing_email_sends', [
    {
      stripe_customer_id: 'cus_1',
      workspace_id: null,
      period_start: null,
      user_id: null,
      recipient: 'person@example.test',
      template: 'cancel_ask',
      category: 'transactional',
      scope_key: 'sub_1:1790000000',
      payload: { planId: 'personal', amountCents: 900, currency: 'usd', periodEnd: '2026-11-19T00:00:00.000Z' },
      send_after: new Date(Date.now() - 1000).toISOString(),
      attempts: 0,
      claimed_at: null,
      sent_at: null,
      cancelled_at: null,
      cancel_reason: null,
      ...overrides,
    },
  ]);
  // Mirrors 20260902130000_billing_lifecycle_emails.sql: one statement that
  // claims and returns, skipping claimed rows (FOR UPDATE SKIP LOCKED).
  fake.onRpc('claim_billing_emails', () => {
    const now = Date.now();
    const due = fake
      .table('billing_email_sends')
      .filter(
        (r) =>
          r.sent_at == null &&
          r.cancelled_at == null &&
          Date.parse(String(r.send_after)) <= now &&
          Number(r.attempts) < 5 &&
          (r.claimed_at == null || Date.parse(String(r.claimed_at)) < now - LEASE_MS),
      );
    for (const r of due) {
      r.claimed_at = new Date(now).toISOString();
      r.attempts = Number(r.attempts) + 1;
    }
    return { data: due.map((r) => ({ ...r })), error: null };
  });
  const db = Object.assign(fake, {
    auth: { admin: { getUserById: async () => ({ data: { user: { banned_until: null, app_metadata: {} } }, error: null }) } },
  });
  return { fake, db: asClient(db) };
}

function only(fake: FakeSupabase) {
  const [row] = fake.table('billing_email_sends');
  return row;
}

test('two narrow claims of the same row: exactly one wins', async () => {
  const { fake, db } = setup();
  const id = Number(only(fake).id);

  const [a, b] = await Promise.all([claimRowsById(db, [id]), claimRowsById(db, [id])]);

  assert.equal(a.length + b.length, 1);
  assert.equal(only(fake).attempts, 1);
});

test('a kick and the cron at once: one claim, one email', async () => {
  const { fake, db } = setup();
  const id = Number(only(fake).id);

  const [kick, cron] = await Promise.all([
    dispatchBillingEmails({ db, stripe, ids: [id] }),
    dispatchBillingEmails({ db, stripe }),
  ]);

  assert.ok(kick.ok && 'claimed' in kick);
  assert.ok(cron.ok && 'claimed' in cron);
  assert.equal(kick.claimed + cron.claimed, 1);
  assert.equal(sent.length, 1);
  assert.ok(only(fake).sent_at);
});

test('two kicks for the same row send it once', async () => {
  const { fake, db } = setup();
  const id = Number(only(fake).id);

  await Promise.all([
    dispatchBillingEmails({ db, stripe, ids: [id] }),
    dispatchBillingEmails({ db, stripe, ids: [id] }),
  ]);

  assert.equal(sent.length, 1);
});

test('a kick does not take a row that is not due, already claimed, sent, or out of attempts', async () => {
  const future = setup({ send_after: new Date(Date.now() + 3 * 86_400_000).toISOString() });
  assert.deepEqual(await claimRowsById(future.db, [Number(only(future.fake).id)]), []);

  const claimed = setup({ claimed_at: new Date().toISOString() });
  assert.deepEqual(await claimRowsById(claimed.db, [Number(only(claimed.fake).id)]), []);

  const done = setup({ sent_at: new Date().toISOString() });
  assert.deepEqual(await claimRowsById(done.db, [Number(only(done.fake).id)]), []);

  const spent = setup({ attempts: 5 });
  assert.deepEqual(await claimRowsById(spent.db, [Number(only(spent.fake).id)]), []);
});

test('the kill switch: off claims nothing, queue_only sends nothing and releases the claim', async () => {
  const { fake, db } = setup();
  const id = Number(only(fake).id);

  process.env.BILLING_LIFECYCLE_EMAILS = 'off';
  try {
    const off = await dispatchBillingEmails({ db, stripe, ids: [id] });
    assert.ok('skipped' in off);
    assert.equal(only(fake).attempts, 0);

    process.env.BILLING_LIFECYCLE_EMAILS = 'queue_only';
    const dry = await dispatchBillingEmails({ db, stripe, ids: [id] });
    assert.ok(dry.ok && 'dryRun' in dry);
    assert.equal(dry.dryRun, 1);
    assert.equal(sent.length, 0);
    assert.equal(only(fake).claimed_at, null);
    assert.equal(only(fake).attempts, 0);
  } finally {
    process.env.BILLING_LIFECYCLE_EMAILS = 'on';
  }
});

test('a failed claim read is reported, never thrown', async () => {
  const { fake, db } = setup();
  fake.failOnce('billing_email_sends', { message: 'boom' });

  const outcome = await dispatchBillingEmails({ db, stripe, ids: [Number(only(fake).id)] });

  assert.deepEqual(outcome, { ok: false, error: 'claim_failed' });
  assert.equal(sent.length, 0);
});

// ---------------------------------------------------------------------------
// The language: the owner's signup locale (workspaces.acquisition_locale),
// read at send time (src/lib/email/email-locale.ts).
// ---------------------------------------------------------------------------

const workspace = (overrides: Record<string, unknown> = {}) => ({
  id: 'ws-1',
  owner_id: 'user-1',
  acquisition_locale: 'de',
  acquisition_country: 'DE',
  created_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
  ...overrides,
});

test('the email goes out in the owner signup language', async () => {
  const { fake, db } = setup({ user_id: 'user-1' });
  fake.seed('workspaces', [workspace()]);

  await dispatchBillingEmails({ db, stripe, ids: [Number(only(fake).id)] });

  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'Ihre MCPEmails-Kündigung ist bestätigt');
  assert.ok(only(fake).sent_at);
});

test('an owner who signed up on the Chinese site gets the email in Simplified Chinese', async () => {
  for (const acquisition_locale of ['zh', 'zh-CN']) {
    const { fake, db } = setup({ user_id: 'user-1' });
    fake.seed('workspaces', [workspace({ acquisition_locale })]);

    await dispatchBillingEmails({ db, stripe, ids: [Number(only(fake).id)] });

    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, '你的 MCPEmails 订阅已确认取消');
  }
});

test('an owner with no stored language or an unknown one gets English', async () => {
  for (const rows of [
    [],
    [workspace({ acquisition_locale: null })],
    [workspace({ acquisition_locale: 'sv' })],
    [workspace({ acquisition_locale: 'xx-YY' })],
  ]) {
    const { fake, db } = setup({ user_id: 'user-1' });
    fake.seed('workspaces', rows);

    await dispatchBillingEmails({ db, stripe, ids: [Number(only(fake).id)] });

    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, 'Your MCPEmails cancellation is confirmed');
  }
});

test('a language lookup that fails never holds the email back: it goes out in English', async () => {
  const { fake, db } = setup({ user_id: 'user-1' });
  fake.seed('workspaces', [workspace({ acquisition_locale: 'fr' })]);
  fake.failOnce('workspaces', { message: 'down' });

  await dispatchBillingEmails({ db, stripe, ids: [Number(only(fake).id)] });

  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'Your MCPEmails cancellation is confirmed');
  assert.ok(only(fake).sent_at);
});

test('queue_only reports the subject in the language the email would have gone out in', async () => {
  const { fake, db } = setup({ user_id: 'user-1' });
  fake.seed('workspaces', [workspace({ acquisition_locale: 'nb-NO' })]);

  process.env.BILLING_LIFECYCLE_EMAILS = 'queue_only';
  try {
    const dry = await dispatchBillingEmails({ db, stripe, ids: [Number(only(fake).id)] });
    assert.ok(dry.ok && 'wouldSend' in dry);
    assert.equal(dry.wouldSend[0].subject, 'Oppsigelsen din av MCPEmails er bekreftet');
    assert.equal(sent.length, 0);
  } finally {
    process.env.BILLING_LIFECYCLE_EMAILS = 'on';
  }
});

// ---------------------------------------------------------------------------
// The pass notices for mainland China: "another 3 months" is the checkout with
// Alipay and WeChat Pay (src/lib/stripe/china-wallets.ts), as the switch
// stands when the email goes out.
// ---------------------------------------------------------------------------

test('a pass notice to mainland China links to the wallet checkout, decided at send time', async () => {
  const day = 86_400_000;
  const periodEnd = new Date(Date.now() + 5 * day).toISOString();
  const noticeFor = async (wallets: string, country: string) => {
    const { fake, db } = setup({
      user_id: 'user-1', template: 'pass_ending_7d', scope_key: 'pass-1', payload: { planId: 'personal', periodEnd },
    });
    fake.seed('workspaces', [workspace({ acquisition_locale: 'en', acquisition_country: country })]);
    fake.seed('user_passes', [
      { id: 'pass-1', user_id: 'user-1', status: 'active', currency: 'usd', starts_at: new Date(Date.now() - 85 * day).toISOString(), ends_at: periodEnd },
    ]);
    process.env.STRIPE_CHINA_WALLETS = wallets;
    try {
      await dispatchBillingEmails({ db, stripe, ids: [Number(only(fake).id)] });
    } finally {
      delete process.env.STRIPE_CHINA_WALLETS;
    }
    assert.equal(sent.length, 1);
    return sent[0].text;
  };

  const wallet = await noticeFor('cny', 'CN');
  assert.match(wallet, /Another 3 months, CN¥199/);
  assert.match(wallet, /product=personal_pass_3m&arm=china&from=pass_reminder&tz=Asia%2FShanghai/);
  assert.match(wallet, /with Alipay or WeChat Pay\. No international card needed\./);
  // While Alipay is not approved, the same email without it.
  assert.equal(await noticeFor('wechat', 'CN'), wallet.replace('Alipay or ', ''));

  const ordinary = await noticeFor('cny', 'DE');
  assert.match(ordinary, /Another 3 months, \$29/);
  assert.match(ordinary, /product=personal_pass_3m&arm=holder&from=pass_reminder/);
  assert.equal(await noticeFor('off', 'CN'), ordinary);
});
