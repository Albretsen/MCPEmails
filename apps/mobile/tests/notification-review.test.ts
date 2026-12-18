import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationDestination, resolveReview, reviewOpener } from '../src/notifications/review.ts';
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

test('a cold tap waits for navigation and verified foreground, then opens once', async () => {
  let ready = false, active = false;
  const opened: string[] = [];
  const reviews = reviewOpener<string>(() => ready, async () => active, id => opened.push(id));
  await reviews.enqueue('draft', new AbortController().signal);
  ready = true;
  await reviews.flush();
  assert.equal(opened.length, 0);
  active = true;
  await Promise.all([reviews.flush(), reviews.flush()]);
  assert.deepEqual(opened, ['draft']);
});

test('a newer tap, backgrounding or session loss supersedes a pending foreground check', async () => {
  const opened: string[] = [];
  const reviews = reviewOpener<string>(() => true, async () => true, id => opened.push(id));
  const session = new AbortController();
  const enqueue = (id: string) => reviews.enqueue(id, session.signal);
  await Promise.all([enqueue('old'), enqueue('new')]);
  const interrupted = enqueue('background');
  reviews.clear();
  await interrupted;
  const expired = enqueue('expired');
  session.abort();
  await expired;
  await reviews.flush();
  assert.deepEqual(opened, ['new']);
});
