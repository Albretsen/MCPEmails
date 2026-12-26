import test from 'node:test';
import assert from 'node:assert/strict';
import { canRecover, canFinishRecovery, recovered, activityEntry } from '../src/settings/recovery.ts';
import { isAppData, type ActivityCommand, type ActivityEntry, type AppData } from '../src/settings/contract.ts';
import { createSettingsClient } from '../src/settings/client.ts';

const mailboxId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const id = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const createdAt = '2026-12-16T18:12:59.000012+00:00';
const entry: ActivityEntry = { id, mailboxId, kind: 'send', status: 'scheduled', version: 'v1',
  createdAt, updatedAt: createdAt, recipients: ['jo@fixture.invalid'], subject: 'Order', canManage: true };
const data: AppData = {
  user: { id, email: 'owner@fixture.invalid' }, workspaceId: id, canWrite: true, chatEnabled: false, noDelivery: true,
  mailboxes: [{ id: mailboxId, email: 'box@fixture.invalid', provider: 'gmail', status: 'active', policy: 'chat', canEdit: true,
    notifications: { enabled: true, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null } }],
  attention: [], activity: [entry],
};
const command: ActivityCommand = { id, mailboxId, action: 'cancel', createdAt, version: 'v1' };

test('activity accepts the previous server and rejects corrupt, duplicate or invisible entries', () => {
  assert.ok(isAppData(data));
  assert.ok(isAppData({ ...data, canManageInboxes: false }));
  assert.equal(isAppData({ ...data, canManageInboxes: 'true' }), false);
  assert.ok(isAppData({ ...data, activity: undefined }));
  assert.ok(isAppData({ ...data, activity: [{ ...entry, assistant: 'Claude' }] }));
  for (const activity of [[{ ...entry, assistant: 'Two\nlines' }], [{ ...entry, assistant: ' ' }], [entry, entry], [{ ...entry, mailboxId: id }], [{ ...entry, status: 'unknown' }],
    [{ ...entry, actor: 1 }], [{ ...entry, canRetry: 'true' }], [{ ...entry, updatedAt: 'now' }]]) {
    assert.equal(isAppData({ ...data, activity }), false);
  }
});

test('history and decisions remain bound to a visible incarnation and permissions', () => {
  assert.ok(canRecover(data, command));
  assert.equal(activityEntry(data, { ...entry, createdAt: 'other' }), undefined);
  assert.ok(!canRecover({ ...data, canWrite: false }, command));
  assert.ok(!canRecover(data, { ...command, version: 'v0' }));
  assert.ok(!recovered(data, command));
  assert.ok(!recovered({ ...data, activity: [] }, command));
  assert.ok(recovered({ ...data, activity: [{ ...entry, version: 'v2', status: 'cancelled' }] }, command));
  const sendAt = new Date(Date.now() + 3600000).toISOString();
  assert.ok(recovered({ ...data, activity: [{ ...entry, sendAt, version: 'v2' }] }, { ...command, action: 'reschedule', sendAt }));
  assert.ok(!recovered({ ...data, activity: [{ ...entry, version: 'v2' }] }, { ...command, action: 'reschedule', sendAt }));
});

test('reconnect requires the current disconnected staging mailbox, never a real account', () => {
  const disconnected: AppData = { ...data, attention: [{ id, mailboxId, kind: 'disconnected', revision: 0,
    createdAt, recipients: [], subject: 'Disconnected' }], mailboxes: [{ ...data.mailboxes[0], status: 'error' }] };
  const change = { action: 'reconnect' as const, mailboxId, version: createdAt };
  assert.ok(canRecover(disconnected, change));
  assert.ok(!canRecover({ ...disconnected, noDelivery: false }, change));
  assert.ok(!canRecover(disconnected, { ...change, version: 'stale' }));
  assert.ok(!recovered(disconnected, change));
  assert.ok(recovered(data, change));
});

test('recovery requests use authenticated settings and discard an unexpected workspace', async () => {
  const client = createSettingsClient(async <T>(path: string, opts?: { method?: string; body?: unknown }) => {
    assert.equal(path, '/settings');
    if (opts?.method === 'GET') return data as T;
    assert.equal(opts?.method, 'PATCH');
    assert.deepEqual(opts?.body, command);
    return { ...data, workspaceId: mailboxId } as T;
  });
  await client.load();
  await assert.rejects(client.recover(command), /Account changed/);
});

test('post-verification activity writes recheck account, delivery mode, permission and version', () => {
  assert.ok(canFinishRecovery(data, { ...data }, command));
  for (const next of [
    { ...data, canWrite: false },
    { ...data, workspaceId: mailboxId },
    { ...data, user: { ...data.user, id: mailboxId } },
    { ...data, noDelivery: false },
    { ...data, activity: [{ ...entry, version: 'v2' }] },
    { ...data, activity: [] },
  ]) assert.equal(canFinishRecovery(data, next, command), false);
});

test('a renewal is confirmed by the request that replaced the expired one', () => {
  const expired: ActivityEntry = { ...entry, kind: 'approval', status: 'expired', canManage: undefined, canRenew: true };
  const renew: ActivityCommand = { ...command, action: 'renew' };
  const before = { ...data, activity: [expired] };
  assert.ok(isAppData(before));
  assert.ok(canRecover(before, renew));
  assert.ok(!canRecover({ ...before, canWrite: false }, renew));
  assert.ok(!canRecover(data, renew), 'a delivery with the same id is not the request');
  assert.ok(!recovered(before, renew));
  const after = { ...data, activity: [{ ...expired, canRenew: undefined, renewedAs: mailboxId }] };
  assert.ok(isAppData(after));
  assert.ok(recovered(after, renew));
  assert.equal(isAppData({ ...data, activity: [{ ...expired, canRenew: 'yes' }] }), false);
  assert.equal(isAppData({ ...data, activity: [{ ...expired, renewedAs: 'x' }] }), false);
});
