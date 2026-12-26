/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { attentionGroups, closing, rowActs, rowSays } from '../src/settings/attentionRows.ts';
import { eligible, leftOut, selectionKey } from '../src/settings/batch.ts';
import type { AppData, AttentionItem } from '../src/settings/contract.ts';

const box = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const now = Date.now();
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
const request = (n: number, more: Partial<AttentionItem> = {}): AttentionItem => ({
  id: id(n), mailboxId: box, kind: 'approval', subject: 'Plan', createdAt: at(-n), recipients: ['anna@example.com'], revision: 1, canDecide: true,
  draft: { subject: 'Plan', body: 'Hi', to: ['anna@example.com'], cc: [], bcc: [], sendAt: null, editable: true }, ...more,
});
const data = (attention: AttentionItem[], more: Partial<AppData> = {}): AppData => ({
  user: { id: id(90), email: 'me@example.com' }, workspaceId: id(91), chatEnabled: true, canWrite: true, noDelivery: false, attention,
  mailboxes: [{ id: box, email: 'me@example.com', provider: 'imap', status: 'active', canEdit: true, policy: 'dashboard',
    notifications: { enabled: true, payloadMode: 'rich', quietStart: null, quietEnd: null, quietTimezone: null } }], ...more,
});
const acts = (item: AttentionItem, more?: Partial<AppData>, time = now) => rowActs(item, data([item], more), undefined, time);

test('a request is approved to the right and rejected to the left, and the menu has both, the red one last', () => {
  assert.deepEqual(acts(request(1)), { lead: 'approve', trail: 'reject', menu: ['approve', 'edit', 'select', 'reject'] });
  const fixed = request(1, { draft: { ...request(1).draft!, editable: false } });
  assert.deepEqual(acts(fixed).menu, ['approve', 'select', 'reject']);
  assert.ok(acts({ ...fixed, edit: { body: 'Hi' } }).menu.includes('edit'));
});

test('with a warning about the sender it can only be opened, or rejected', () => {
  const item = request(1, { senderWarning: 'sender_failed' });
  assert.equal(acts(item).lead, 'open');
  assert.equal(acts(item).trail, 'reject');
  assert.ok(!acts(item).menu.includes('approve'));
  assert.ok(!acts(request(1, { senderWarning: 'a word from a newer server' })).menu.includes('approve'));
});

test('with another sender or another address for replies it can only be opened, or rejected, and the row says which', () => {
  const says = (item: AttentionItem) => rowSays(item, data([item])).check;
  const sender = 'Sent from: press@example.com', replies = 'Replies go to: desk@example.com, kim@example.com';
  for (const notes of [[sender], [replies], [sender, replies]]) {
    const item = request(1, { notes });
    assert.deepEqual(acts(item), { lead: 'open', trail: 'reject', menu: ['open', 'edit', 'select', 'reject'] });
    assert.equal(says(item), notes.join('\n'));
  }
  assert.equal(says(request(1, { notes: [replies], senderWarning: 'sender_failed' })), 'Check the sender\n' + replies);
  assert.equal(says(request(1)), '');
  // An assistant may spell out the inbox itself. That is no other address, unless it isn't alone.
  assert.equal(acts(request(1, { notes: ['Sent from: Me@Example.com'] })).lead, 'approve');
  assert.equal(acts(request(1, { notes: ['Replies go to: desk@example.com, me@example.com'] })).lead, 'open');
});

test('a row counts every file that goes along, also those the draft has no place for', () => {
  const files = [{ name: 'page.html', bytes: 9 }, { name: 'plan.pdf', bytes: null }];
  const line = 'Attachments: page.html, plan.pdf';
  const row = (more: Partial<AttentionItem>) => {
    const item = request(1, more), { files, check } = rowSays(item, data([item]));
    return [{ files, check }, acts(item).lead];
  };
  const attachments = [{ id: id(80), name: 'plan.pdf', mime: 'application/pdf', size: 9 }];
  assert.deepEqual(row({ files, notes: [line] }), [{ files: 2, check: '' }, 'approve']);
  assert.deepEqual(row({ files: files.slice(1), draft: { ...request(1).draft!, attachments } }), [{ files: 1, check: '' }, 'approve']);
  // An older server only has this line, or only what is in the draft.
  assert.deepEqual(row({ notes: [line] }), [{ files: undefined, check: line }, 'open']);
  assert.deepEqual(row({ draft: { ...request(1).draft!, attachments } }), [{ files: 1, check: '' }, 'approve']);
  // How the text of a forward begins is on the row already.
  const forward = 'Forwards the original message and its attachments.';
  assert.deepEqual(row({ forward: true, notes: [forward] }), [{ files: undefined, check: '' }, 'approve']);
  assert.deepEqual(row({ forward: true, notes: ['Replies go to: desk@example.com', forward] }), [{ files: undefined, check: 'Replies go to: desk@example.com' }, 'open']);
  // A file can be called like an address. It doesn't take the place of what is said about that address.
  const named = [{ name: 'desk@example.com', bytes: 9 }];
  assert.deepEqual(row({ files: named, notes: ['Replies go to: desk@example.com', 'Attachments: desk@example.com'] }),
    [{ files: 1, check: 'Replies go to: desk@example.com' }, 'open']);
});

test('a row says how long it still waits, and its inbox only when that says something', () => {
  const item = request(1, { expiresAt: at(90) });
  const [box] = data([]).mailboxes;
  const says = (item: AttentionItem, more?: Partial<AppData>, time = now) => rowSays(item, data([item], more), time);
  assert.equal(says(item).expires?.soon, false);
  assert.equal(says(item, {}, now + 80 * 60_000).expires?.soon, true);
  assert.equal(says(item).inbox, undefined);
  assert.equal(says(item, { mailboxes: [box, { ...box, id: id(70), email: 'work@example.com' }] }).inbox, 'me@example.com');
  assert.equal(says(request(1, { recipients: [], draft: undefined })).inbox, 'me@example.com');
  const failed = request(4, { kind: 'failed', draft: undefined });
  const activity = [{ id: failed.id, mailboxId: box.id, kind: 'send', status: 'failed', createdAt: at(-4), updatedAt: at(-4), version: '1', subject: 'Order', recipients: [] }] as AppData['activity'];
  assert.deepEqual([says(failed, { activity }).inbox, says(failed, { activity }).about, says(item, { activity }).about], ['me@example.com', 'Order', undefined]);
  // Nothing else in it changes with the clock, so a row stays as it is until one of these does.
  assert.deepEqual(says(item, {}, now + 1000), says(item));
  assert.notEqual(says(request(1), {}, now + 86_400_000).day, says(request(1)).day);
});

test('one this person can’t decide has nothing to swipe', () => {
  for (const [item, more] of [
    [request(1, { canDecide: false }), {}],
    [request(1), { canWrite: false }],
    [request(1, { draft: undefined }), {}],
    // An older server says neither.
    [request(1, { canDecide: undefined }), { noDelivery: undefined }],
    [request(1, { mailboxId: id(70) }), {}],
  ] as const) assert.deepEqual(acts(item, more), { menu: ['open'] });
});

test('a request can’t be decided once its time is over, also before the next snapshot', () => {
  const item = request(1, { expiresAt: at(5) });
  assert.equal(acts(item).lead, 'approve');
  assert.deepEqual(acts(item, {}, now + 5 * 60_000), { menu: ['open'] });
  const gone = request(2, { expiresAt: at(-1) });
  assert.deepEqual(eligible(data([gone, item])), [item]);
  // One that was selected when it ran out says why it left the selection.
  assert.deepEqual(leftOut([selectionKey(gone)], data([gone])), ['expired']);
});

test('the list looks more often while a request is about to run out', () => {
  const ends = (minutes: number) => closing([request(1), request(2, { expiresAt: at(minutes) })], now);
  assert.deepEqual([-1, 0, .1, 1, 1.1, 60].map(ends), [false, false, true, true, false, false]);
  assert.equal(closing([]), false);
});

test('what needs a fix has only its menu', () => {
  const lost = request(1, { kind: 'disconnected', subject: 'Mailbox disconnected', recipients: [], draft: undefined });
  assert.deepEqual(acts(lost, { canManageInboxes: true }), { menu: ['reconnect'] });
  assert.deepEqual(acts(lost), { menu: ['reconnect'] });
  assert.deepEqual(acts(lost, { canManageInboxes: false }), { menu: ['open'] });
  assert.deepEqual(acts({ ...lost, kind: 'failed', subject: 'Check send status' }), { menu: ['open'] });
});

test('the newest request is first, and one that comes back is where it was', () => {
  const list = [request(3), request(1), request(2, { kind: 'failed' }), request(5, { kind: 'disconnected' }), request(4)];
  const groups = attentionGroups(list);
  assert.deepEqual(groups.map(group => [group.key, group.data.map(item => Number(item.id.slice(-2)))]), [['approval', [1, 3, 4]], ['fix', [2, 5]]]);
  // Undo may put it anywhere in the snapshot.
  assert.deepEqual(attentionGroups([...list.slice(1), list[0]]), groups);
  assert.deepEqual(attentionGroups([...list].reverse()), groups);
  // Asked for in the same moment.
  const twins = [request(1, { createdAt: at(0) }), request(2, { createdAt: at(0) })];
  assert.deepEqual(attentionGroups(twins), attentionGroups([...twins].reverse()));
  // A heading without rows is not there.
  assert.deepEqual(attentionGroups([request(2, { kind: 'failed' })]).map(group => group.key), ['fix']);
  assert.deepEqual(attentionGroups([]), []);
});
