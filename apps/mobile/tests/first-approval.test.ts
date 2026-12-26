import test from 'node:test';
import assert from 'node:assert/strict';
import { afterAuthentication, liveSetup, localAttention } from '../src/onboarding/entry.ts';
import { liveInboxStatus, reduceSetup } from '../src/onboarding/model.ts';
import { transientGuide } from '../src/onboarding/progress.ts';
import { createSettingsClient } from '../src/settings/client.ts';
import { type AppData } from '../src/settings/contract.ts';
import { canAct, confirmed } from '../src/settings/approval.ts';
import { activityEntry } from '../src/settings/recovery.ts';
import { groupedRules, policyLabel } from '../src/settings/presentation.ts';

const mailboxId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const id = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const createdAt = '2026-12-16T18:12:59.000Z';
const summary = { id, mailboxId, kind: 'approval' as const, createdAt, subject: 'Plans', recipients: ['jo@example.org'] };
const decision = { id, mailboxId, createdAt, revision: 1, action: 'approve' as const };
const account: AppData = {
  user: { id, email: 'owner@example.org' }, workspaceId: id, canWrite: true, chatEnabled: true, noDelivery: true,
  sendingRuleV2: { ios: true, android: false },
  mailboxes: [{ id: mailboxId, email: 'box@example.org', provider: 'gmail', status: 'active', policy: 'inline', canEdit: true,
    notifications: { enabled: false, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null } }],
  attention: [{ ...summary, revision: 1, draft: { subject: summary.subject, body: 'Hello', to: summary.recipients,
    cc: [], bcc: [], sendAt: null } }], activity: [],
};

test('simulated first approval reaches Activity without changing mailbox rules or opting in', async () => {
  const guide = { ...transientGuide(), firstVisit: true };
  assert.equal(afterAuthentication(guide, false).firstVisit, false);
  const setup = afterAuthentication(guide, true);
  assert.equal(setup.firstVisit, true);
  const calls: string[] = [];
  const client = createSettingsClient(async <T>(path: string, options?: { method?: string; body?: unknown }) => {
    calls.push(options?.method + ' ' + path);
    if (options?.method === 'GET') return account as T;
    assert.deepEqual(options?.body, decision);
    return { ...account, attention: [], activity: [
      { ...summary, version: 'v2', status: 'approved', updatedAt: createdAt },
    ] } as T;
  });
  const data = await client.load();
  assert.equal(liveInboxStatus(data.mailboxes, false, false), 'connected');
  const assistant = reduceSetup(setup.progress.setup, { type: 'next' });
  const selected = reduceSetup(assistant, { type: 'assistant', assistant: 'Claude' });
  assert.equal(reduceSetup(selected, { type: 'next' }).step, 'approvals');
  const store = { data, stale: false, saving: false, save: async () => assert.fail('unexpected save') };
  assert.equal(policyLabel(store, data.mailboxes[0], 'ios'), 'Asks you first');
  assert.equal(policyLabel(store, data.mailboxes[0], 'android'), 'Asks you first, also in the chat');
  assert.ok(canAct(data, decision));
  const updated = await client.changeApproval(decision);
  assert.ok(confirmed(updated, decision));
  assert.equal(activityEntry(updated, summary)?.status, 'approved');
  assert.ok(!canAct(updated, decision));
  assert.deepEqual(calls, ['GET /settings', 'PATCH /settings/approval']);
});

test('only explicit policy writes send the four existing wire values and rollback leaves them intact', async () => {
  for (const policy of ['inline', 'dashboard', 'chat', 'off'] as const) {
    const client = createSettingsClient(async <T>(path: string, options?: { method?: string; body?: unknown }) => {
      assert.equal(path, '/settings/policy');
      assert.equal(options?.method, 'PATCH');
      assert.deepEqual(options.body, { mailboxId, policy, expectedPolicy: 'inline' });
      return { ...account, sendingRuleV2: undefined, mailboxes: [{ ...account.mailboxes[0], policy }] } as T;
    });
    const data = await client.setPolicy(mailboxId, policy, 'inline');
    assert.equal(data.mailboxes[0].policy, policy);
    assert.equal(groupedRules({ data, stale: false }, 'ios'), false);
  }
});

test('first and returning staging users need their own live snapshot for setup', () => {
  const auth = { environment: 'staging', automatic: false, userId: id };
  const snapshot = { ...account, noDelivery: false };
  for (const development of [true, false]) {
    assert.equal(localAttention(development, auth.environment), false);
    assert.equal(localAttention(development, 'fixture'), development);
  }
  assert.equal(liveSetup(auth, snapshot), true);
  assert.equal(liveSetup(auth, account), false);
  assert.equal(liveSetup(auth, { ...snapshot, noDelivery: undefined }), false);
  assert.equal(liveSetup({ ...auth, automatic: true }, snapshot), false);
  assert.equal(liveSetup({ ...auth, userId: mailboxId }, snapshot), false);
  assert.equal(liveSetup({ ...auth, environment: 'fixture' }, snapshot), false);
  assert.equal(liveSetup({ ...auth, userId: null }, snapshot), false);
});
