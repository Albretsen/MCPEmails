import assert from 'node:assert/strict';
import test from 'node:test';
import { laterDestination, notificationDestination, resolveReview, reviewOpener, withRequest } from '../src/notifications/review.ts';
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

test('a tap about an older version leads to the one that waits, or to how it ended', () => {
  const newer = { ...data, attention: [{ ...data.attention[0], revision: 2 }] };
  const now = { ...item, revision: 2 };
  // Nobody who only saw that a request waits is told that it changed.
  assert.deepEqual(laterDestination(ref, newer), now);
  assert.deepEqual(laterDestination(ref, newer, true), { ...now, changed: true });
  // Never with what was chosen for the older one.
  assert.deepEqual(laterDestination({ ...ref, localChoice: 'APPROVE' }, newer), { ...now, changed: true });
  const activity = [{ id: 'a', mailboxId: 'b', createdAt: item.createdAt, kind: 'approval', status: 'approved' }] as AppData['activity'];
  const over = { ...data, attention: [], activity };
  assert.deepEqual(laterDestination({ ...ref, localChoice: 'REJECT' }, over, true), item);
  assert.equal(laterDestination(ref, { ...over, activity: activity!.map(row => ({ ...row, kind: 'send' as const })) }), undefined);
  for (const patch of [{ userId: 'other' }, { workspaceId: 'other' }, { id: 'other' }, { createdAt: 'new' }, { action: 'approve' }])
    for (const known of [newer, over]) assert.equal(laterDestination({ ...ref, ...patch }, known), undefined);
});

test('one request at a time: Back leads out of what notifications opened', () => {
  const tabs = { name: 'Tabs', key: 'tabs' };
  const page = (id: string, more?: object) => ({ name: 'Request', key: id, params: { ...item, id, ...more } });
  const names = (pages: { name: string; key?: string; params?: object }[], id = 'new', typed: string[] = []) => {
    const { routes, index } = withRequest(pages, { ...item, id, revision: 2 }, { get: key => typed.some(id => key.includes(id)) as never });
    assert.equal(index, routes.length - 1);
    assert.deepEqual(routes.at(-1), { name: 'Request', params: { ...item, id, revision: 2 } });
    return routes.slice(0, -1).map(route => (route as { key?: string }).key);
  };
  assert.deepEqual(names([tabs]), ['tabs']);
  assert.deepEqual(names([tabs, page('one')]), ['tabs']);
  // What somebody is typing in waits below it, but the same request is never there twice.
  assert.deepEqual(names([tabs, page('one')], 'new', ['one']), ['tabs', 'one']);
  assert.deepEqual(names([tabs, page('one')], 'one', ['one']), ['tabs']);
  assert.deepEqual(names([tabs, page('one'), page('two')], 'one', ['one']), ['tabs']);
  // Where somebody went from a request stays as it was.
  const history = { name: 'History', key: 'history', params: { ...item, id: 'one' } };
  assert.deepEqual(names([tabs, page('one'), history]), ['tabs', 'one', 'history']);
  // An inbox that is being reconnected is no request.
  assert.deepEqual(names([tabs, page('box', { mailboxId: 'box' })]), ['tabs', 'box']);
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
