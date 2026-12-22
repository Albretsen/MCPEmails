// The "your automations switched themselves off" notice: who gets one, how
// often, and what it lists, driven through the real dispatcher.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

import { FakeSupabase, asClient } from '@/lib/billing/fake-supabase';

process.env.BILLING_LIFECYCLE_EMAILS = 'on';
process.env.RESEND_API_KEY = 're_unit_test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};
let sent: Array<{ to: string; subject: string; text: string }> = [];
nodeMock.module('resend', {
  namedExports: {
    Resend: class {
      emails = {
        send: async (message: { to: string; subject: string; text: string }) => {
          sent.push(message);
          return { data: { id: `re_${sent.length}` }, error: null };
        },
      };
    },
  },
});

const { dueWorkspaces, queueAutomationOffNotices } = await import('./automation-off-notice.ts');
const { dispatchBillingEmails } = await import('./lifecycle-dispatch.ts');

const MIN = 60_000;
const HOUR = 60 * MIN;
const WS = '00000000-0000-4000-8000-000000000001';
const OWNER = '00000000-0000-4000-8000-0000000000aa';
const INBOX = '00000000-0000-4000-8000-0000000000b1';
const PRIVATE_INBOX = '00000000-0000-4000-8000-0000000000b2';
const NOW = new Date();
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const stripe = {} as Parameters<typeof dispatchBillingEmails>[0]['stripe'];

type Rule = { id: string; name?: string; inbox_id?: string; enabled?: boolean; disabled_reason?: string | null; deleted_at?: string | null };

function setup(rules: Rule[], eventAge = 45 * MIN) {
  sent = [];
  const fake = new FakeSupabase();
  fake.unique('billing_email_sends', ['workspace_id', 'template', 'period_start']);
  fake.seed('workspaces', [{ id: WS, owner_id: OWNER, deleted_at: null, acquisition_locale: 'en' }]);
  fake.seed('users', [{ id: OWNER, email: 'owner@example.test' }]);
  fake.seed('inboxes', [INBOX, PRIVATE_INBOX].map((id) => ({ id, workspace_id: WS, deleted_at: null })));
  fake.seed('triage_rules', rules.map((r) => ({
    workspace_id: WS,
    name: `Rule ${r.id}`,
    inbox_id: INBOX,
    enabled: false,
    deleted_at: null,
    disabled_reason: 'Automatically disabled after 5 consecutive failed runs. Last error: search_failed. Fix the cause and re-enable.',
    ...r,
  })));
  fake.seed('system_events', rules.map((r) => ({
    event_type: 'automation.auto_disabled',
    payload: { workspace_id: WS, rule_id: r.id },
    created_at: ago(eventAge),
  })));
  fake.onRpc('visible_inbox_ids', () => ({ data: [INBOX], error: null }));
  fake.onRpc('claim_billing_emails', () => {
    const due = fake.table('billing_email_sends').filter((r) => r.sent_at == null && r.cancelled_at == null);
    for (const r of due) Object.assign(r, { claimed_at: NOW.toISOString(), attempts: 1, category: 'transactional' });
    return { data: due.map((r) => ({ ...r })), error: null };
  });
  const db = asClient(Object.assign(fake, {
    auth: { admin: { getUserById: async () => ({ data: { user: { banned_until: null, app_metadata: {} } }, error: null }) } },
  }));
  return { fake, db };
}

test('due: waits for the burst to settle, then once a day, and holds later stops instead of dropping them', () => {
  const event = (ruleId: string, ms: number) => ({ workspaceId: WS, ruleId, at: ago(ms) });
  assert.equal(dueWorkspaces([event('a', 10 * MIN)], new Map(), NOW).size, 0);
  assert.deepEqual(dueWorkspaces([event('a', 40 * MIN), event('b', 5 * MIN)], new Map(), NOW).get(WS), ['a', 'b']);
  assert.equal(dueWorkspaces([event('b', 2 * HOUR)], new Map([[WS, ago(3 * HOUR)]]), NOW).size, 0);
  const later = new Map([[WS, ago(25 * HOUR)]]);
  assert.deepEqual(dueWorkspaces([event('a', 26 * HOUR), event('b', 23 * HOUR)], later, NOW).get(WS), ['b']);
});

test('34 stopped rules are one email, and a second run adds none', async () => {
  const { fake, db } = setup(Array.from({ length: 34 }, (_, i) => ({ id: `r${i}` })));
  assert.equal((await queueAutomationOffNotices(db, NOW)).queued, 1);
  await dispatchBillingEmails({ db, stripe });
  // Past the hour as well: the unique key alone would let that one through.
  for (const later of [5 * MIN, 61 * MIN, 23 * HOUR]) {
    assert.equal((await queueAutomationOffNotices(db, new Date(NOW.getTime() + later))).due, 0);
  }
  await dispatchBillingEmails({ db, stripe });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'owner@example.test');
  assert.match(sent[0].subject, /34/);
  assert.equal(fake.table('billing_email_sends').length, 1);
});

test('left out: re-enabled, deleted, turned off on request, and rules on a private or removed inbox', async () => {
  const { fake, db } = setup([
    { id: 'on', enabled: true, disabled_reason: null },
    { id: 'gone', deleted_at: ago(HOUR) },
    { id: 'asked', disabled_reason: 'Disabled by request.' },
    { id: 'private', name: 'Secret rule', inbox_id: PRIVATE_INBOX },
  ]);
  const result = await queueAutomationOffNotices(db, NOW);
  assert.equal(result.nothingLeft, 1);
  assert.equal(fake.table('billing_email_sends').length, 0);

  const removed = setup([{ id: 'a' }]);
  removed.fake.table('inboxes')[0].deleted_at = ago(HOUR);
  assert.equal((await queueAutomationOffNotices(removed.db, NOW)).queued, 0);
});

test('fixed between queueing and sending: not sent, and a partly fixed list is refreshed', async () => {
  const all = setup([{ id: 'a' }]);
  await queueAutomationOffNotices(all.db, NOW);
  all.fake.table('triage_rules')[0].enabled = true;
  await dispatchBillingEmails({ db: all.db, stripe });
  assert.equal(sent.length, 0);
  assert.equal(all.fake.table('billing_email_sends')[0].cancel_reason, 'automations_back_on');

  const some = setup([{ id: 'a' }, { id: 'b' }]);
  await queueAutomationOffNotices(some.db, NOW);
  some.fake.table('triage_rules')[0].enabled = true;
  await dispatchBillingEmails({ db: some.db, stripe });
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('Rule b') && !sent[0].text.includes('Rule a'));
});

test('a failed read queues nothing, and never cancels a queued notice', async () => {
  const { fake, db } = setup([{ id: 'a' }]);
  fake.onRpc('visible_inbox_ids', () => ({ data: null, error: { message: 'timeout' } }));
  assert.equal((await queueAutomationOffNotices(db, NOW)).failed, 1);
  assert.equal(fake.table('billing_email_sends').length, 0);

  fake.onRpc('visible_inbox_ids', () => ({ data: [INBOX], error: null }));
  await queueAutomationOffNotices(db, NOW);
  fake.onRpc('visible_inbox_ids', () => ({ data: null, error: { message: 'timeout' } }));
  await dispatchBillingEmails({ db, stripe });
  assert.equal(sent.length, 0);
  assert.equal(fake.table('billing_email_sends')[0].cancelled_at ?? null, null);
});
