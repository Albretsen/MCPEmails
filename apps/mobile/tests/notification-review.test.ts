import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationDestination, resolveReview } from '../src/notifications/review.ts';
import type { AppData } from '../src/settings/contract.ts';

const item = { id: 'a', revision: 1, createdAt: '2026-12-16T08:00:00Z', mailboxId: 'b' };
const data: AppData = {
  user: { id: 'u', email: 'user@example.com' }, workspaceId: 'w', mailboxes: [],
  canWrite: true, chatEnabled: false,
  attention: [{ ...item, kind: 'approval', subject: 'Private subject', recipients: ['user@example.com'] }],
};
const ref = { userId: 'u', workspaceId: 'w', id: 'a', revision: '1', createdAt: item.createdAt };

test('a review alert resolves to the authenticated route with no mail content', () => {
  assert.deepEqual(resolveReview(ref, data), item);
});

test('a stale, reset, cross-account or action-bearing alert cannot open a request', () => {
  for (const patch of [{ userId: 'other' }, { workspaceId: 'other' }, { id: 'other' },
    { revision: '0' }, { createdAt: 'new' }, { action: 'approve' }, { revision: 1 }]) {
    assert.equal(resolveReview({ ...ref, ...patch }, data), undefined);
  }
  assert.equal(resolveReview(ref, { ...data, attention: [] }), undefined);
  assert.equal(resolveReview(ref, { ...data, attention: [{ ...data.attention[0], kind: 'failed' }] }), undefined);
});

test('local alert choices only preselect confirmation for an actionable current draft', () => {
  const row = { ...data.attention[0], canDecide: true,
    draft: { subject: 'Subject', body: 'Body', to: [], cc: [], bcc: [], sendAt: null } };
  const active = { ...data, attention: [row] };
  for (const localChoice of ['APPROVE', 'REJECT']) {
    const tap = { ...ref, localChoice };
    assert.deepEqual(notificationDestination(tap, active), { ...item, choice: localChoice, sheet: true });
    assert.deepEqual(notificationDestination(tap, { ...active, canWrite: false }), item);
    assert.deepEqual(notificationDestination(tap, data), item);
    assert.equal(notificationDestination({ ...tap, revision: '0' }, active), undefined);
    assert.equal(notificationDestination({ ...tap, action: 'send' }, active), undefined);
  }
  assert.equal(notificationDestination({ ...ref, localChoice: 'SEND' }, active), undefined);
});
