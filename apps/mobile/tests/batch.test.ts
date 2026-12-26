import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  approvable, batchChange, batchSize, decidedText, eligible, isOver, leftOut, leftOutText, openFirstText, outcomeOf, readResults, refused, selectionKey, troubleText, type Outcome,
} from '../src/settings/batch.ts';
import { requestKey } from '../src/settings/approval.ts';
import { createSettingsClient } from '../src/settings/client.ts';
import { isAppData, type AppData, type AttentionItem } from '../src/settings/contract.ts';
import { createStore } from '../src/storage/store.ts';

const item: AttentionItem = {
  kind: 'approval', id: 'one', mailboxId: 'main', revision: 2, createdAt: '2026-12-21T10:00:00Z',
  subject: 'Workshop', recipients: ['a@example.invalid'], canDecide: true,
  draft: { subject: 'Workshop', body: 'Reminder', to: ['a@example.invalid'], cc: [], bcc: [], sendAt: null },
};
const queue = ['one', 'two', 'three'].map(id => ({ ...item, id }));
const data: AppData = {
  user: { id: 'me', email: 'user@example.invalid' }, workspaceId: 'studio', canWrite: true,
  noDelivery: false, chatEnabled: false, attention: queue,
  mailboxes: [{ id: 'main', email: 'me@example.invalid', provider: 'test', policy: 'dashboard',
    canEdit: true, status: 'active', notifications: { enabled: false, payloadMode: 'private',
      quietStart: null, quietEnd: null, quietTimezone: null } }],
};
test('Select all only includes permitted, reviewable approvals', () => {
  assert.deepEqual(eligible({ ...data, attention: [item, { ...item, kind: 'failed' },
    { ...item, kind: 'disconnected' }, { ...item, canDecide: false }, { ...item, draft: undefined },
    { ...item, mailboxId: 'other' }, { ...item, canDecide: undefined }] }), [item]);
  assert.deepEqual(eligible({ ...data, canWrite: false }), []);
  assert.deepEqual(eligible({ ...data, noDelivery: undefined }), []);
  for (const change of [{ revision: 3 }, { mailboxId: 'other' }, { createdAt: 'later' }, { id: 'new' }])
    assert.notEqual(selectionKey(item), selectionKey({ ...item, ...change }));
});

test('a request that ran out can’t be selected, decided or approved', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const waiting = { ...item, id: 'waiting', expiresAt: at(1) };
  const over = { ...item, id: 'over', expiresAt: at(0) };
  assert.deepEqual([item, waiting, over].map(row => isOver(row, now)), [false, false, true]);
  assert.deepEqual(eligible({ ...data, attention: [item, waiting, over] }, now), [item, waiting]);
  // A send time that has passed needs a new one first. Rejecting doesn't.
  const timed = (id: string, sendAt: string) => ({ ...item, id, draft: { ...item.draft!, sendAt } });
  const rows = [timed('late', at(-1)), timed('now', at(0)), timed('ahead', at(5))];
  assert.deepEqual(eligible({ ...data, attention: rows }, now), rows);
  assert.deepEqual(approvable(rows, data, undefined, now), [rows[2]]);
});

test('a sender to check is left out of approving many, never out of rejecting or the count', () => {
  const warned = { ...item, id: 'warned', senderWarning: 'sender_failed' };
  const later = { ...item, id: 'later', senderWarning: 'a_newer_reason' };
  const attention = [item, warned, later];
  assert.deepEqual(eligible({ ...data, attention }), attention);
  assert.deepEqual(approvable(attention, data, undefined), [item]);
  assert.deepEqual(batchChange(attention, 'reject').items.map(row => row.id), ['one', 'warned', 'later']);
  // The reason never travels back: the server reads its own.
  assert.ok(!JSON.stringify(batchChange(attention, 'reject')).includes('senderWarning'));
});

test('approving many leaves out what their rows can’t show, and says why before the tap', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const warned = { ...item, id: 'warned', senderWarning: 'sender_failed' };
  const replies = { ...item, id: 'replies', notes: ['Replies go to: desk@example.org'] };
  const alias = { ...item, id: 'alias', notes: ['Sent from: press@example.invalid'] };
  const late = { ...item, id: 'late', draft: { ...item.draft!, sendAt: '2026-12-21T11:00:00Z' } };
  // Somebody is still writing in this one. What they typed isn't in it, wherever it is approved from.
  const started = { ...item, id: 'started' };
  const typed = createStore().shelf('staging:me', 'studio');
  for (const row of [started, warned]) typed.set(requestKey(row), { next: {} });
  const attention = [item, warned, replies, alias, started, late];
  assert.deepEqual(eligible({ ...data, attention }, now), attention);
  assert.deepEqual(approvable(attention, data, typed, now), [item]);
  assert.deepEqual(openFirstText(attention, data, typed, now).split('\n'), ['Open 1 of these to check the sender before you approve.',
    'Open 2 of these to check the addresses before you approve.', 'Open 1 of these to finish your changes before you approve.', 'Open 1 of these to choose a new send time.']);
  assert.deepEqual([[warned], [replies, alias], [started], [late]].map(items => openFirstText(items, data, typed, now)), ['Check the sender before you approve',
    'Check the addresses before you approve', 'Finish your changes before you approve', 'The send time has passed. Choose a new one before you approve.']);
  // One with two reasons counts once.
  assert.equal(openFirstText([{ ...replies, senderWarning: 'sender_failed' }], data, typed, now), 'Check the sender before you approve');
  assert.equal(openFirstText([item], data, typed, now), '');
  assert.equal(openFirstText([], data, typed, now), '');
  // The same id in another inbox is another request.
  assert.deepEqual(approvable([{ ...started, mailboxId: 'other' }], data, typed, now).length, 1);
});

test('the sender warning is optional, and an unknown reason is still a warning', () => {
  const read = (senderWarning?: unknown) => isAppData(account([{ ...many(1)[0], senderWarning } as AttentionItem]));
  assert.ok(isAppData(account(many(1))));
  for (const value of [undefined, 'sender_failed', 'sender_unverified', 'a_newer_reason']) assert.ok(read(value));
  for (const value of [1, true, {}, '']) assert.ok(!read(value));
});

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...item, id: uuid(i + 10), mailboxId: uuid(1) }));
const account = (attention: AttentionItem[]): AppData => ({ ...data, workspaceId: uuid(2), user: { ...data.user, id: uuid(3) },
  mailboxes: [{ ...data.mailboxes[0], id: uuid(1) }], attention });
const answers = (outcomes: Record<string, Outcome>) => new Map(Object.entries(outcomes));

test('a selection is one request with exact versions, and only a very large one is split', async () => {
  for (const [size, sizes] of [[1, [1]], [30, [30]], [50, [50]], [51, [50, 1]], [120, [50, 50, 20]]] as const) {
    const items = many(size);
    const seen: { action: string; items: object[] }[] = [];
    const client = createSettingsClient(async <T>(path: string, options?: { method?: string; body?: unknown }) => {
      assert.equal(options?.method + ' ' + path, 'PATCH /settings/approvals');
      const body = options!.body as typeof seen[number];
      seen.push(body);
      return { ...account([]), results: body.items.map(row => ({ id: (row as { id: string }).id, outcome: 'done' })) } as T;
    });
    const reported = new Map<string, Outcome>();
    const result = await client.decideAll(batchChange(items, 'approve'), rows => rows.forEach((v, k) => reported.set(k, v)));
    assert.ok(!('results' in result));
    assert.deepEqual(seen.map(body => body.items.length), sizes);
    assert.deepEqual(seen.flatMap(body => body.items), items.map(({ id, mailboxId, createdAt, revision }) => ({ id, mailboxId, createdAt, revision })));
    assert.ok(seen.every(body => body.action === 'approve'));
    assert.equal(reported.size, size);
  }
  const server = readFileSync('../web/src/lib/mobile/approvals.ts', 'utf8');
  assert.equal(Number(/BATCH_MAX = (\d+)/.exec(server)?.[1]), batchSize);
});

test('a group whose answer is lost is not repeated, and earlier answers survive', async () => {
  const items = many(120);
  let calls = 0;
  const client = createSettingsClient(async <T>(_: string, options?: { body?: unknown }) => {
    if (++calls === 2) throw new Error('timeout');
    return { ...account([]), results: (options!.body as { items: { id: string }[] }).items.map(({ id }) => ({ id, outcome: 'done' })) } as T;
  });
  const reported = new Map<string, Outcome>();
  await assert.rejects(client.decideAll(batchChange(items, 'approve'), rows => rows.forEach((v, k) => reported.set(k, v))));
  assert.equal(calls, 2);
  assert.deepEqual([...reported], items.slice(0, 50).map(({ id }) => [id, 'done']));
});

test('a lost answer becomes success only from this person’s own decision, and an approval only with its send', () => {
  const entry = { id: 'one', mailboxId: 'main', kind: 'approval' as const, status: 'approved' as const, actor: 'You',
    createdAt: item.createdAt, updatedAt: item.createdAt, version: '2', subject: 'Workshop', recipients: [] };
  const read = (activity: AppData['activity'], attention: AttentionItem[] = []) => outcomeOf({ ...data, attention, activity }, 'approve', item);
  const send = { ...entry, id: 'send', kind: 'send' as const, status: 'scheduled' as const, approvalId: 'one' };
  assert.equal(read([entry, send]), 'done');
  assert.equal(read([entry, { ...send, status: 'sent' }]), 'done');
  // It did go through. That its email then failed is said by the card, with the reason, and nobody is asked to approve it again.
  assert.equal(read([entry, { ...send, status: 'failed' }]), 'done');
  // Approved with nothing queued never goes out. Saying approved would hide that.
  assert.equal(read([entry]), 'unknown');
  for (const other of [{ approvalId: 'two' }, { approvalId: undefined }]) assert.equal(read([entry, { ...send, ...other }]), 'unknown');
  const rejected = (activity: AppData['activity']) => outcomeOf({ ...data, attention: [], activity }, 'reject', item);
  // Rejected is what this person wanted, whoever was first.
  assert.equal(rejected([{ ...entry, status: 'rejected' }]), 'done');
  assert.equal(rejected([{ ...entry, status: 'rejected', actor: 'Kim' }]), 'done');
  assert.equal(rejected([entry]), 'handled');
  assert.equal(outcomeOf({ ...data, attention: [], noDelivery: true, activity: [entry] }, 'approve', item), 'done');
  assert.equal(read([]), 'unknown');
  assert.equal(read(undefined), 'unknown');
  assert.equal(read([{ ...entry, actor: 'Kim' }, send]), 'handled');
  assert.equal(read([{ ...entry, status: 'rejected' }]), 'handled');
  assert.equal(read([{ ...entry, status: 'expired' }]), 'expired');
  assert.equal(rejected([{ ...entry, status: 'expired' }]), 'expired');
  // It still waits, so it can be asked again. Another version was never seen, so it can't.
  assert.equal(read([entry, send], queue), undefined);
  assert.equal(read([], [{ ...item, revision: 3 }]), 'changed');
  // The same id in another inbox, or from another time, is another request.
  for (const other of [{ mailboxId: 'other' }, { createdAt: 'later' }]) assert.equal(read([], [{ ...item, ...other }]), 'unknown');
  assert.deepEqual([...readResults([{ id: 'one', outcome: 'later-word' }, { outcome: 'done' }, null])], [['one', 'unknown']]);
  assert.equal(readResults(undefined).size, 0);
});

test('a refusal the app has no word for is looked up, never guessed', () => {
  assert.equal(refused({ status: 409, reason: 'changed' }), 'changed');
  assert.equal(refused({ status: 409, reason: 'usage_limit' }), 'limit');
  assert.equal(refused({ status: 409, reason: 'not_sendable' }), 'not_allowed');
  assert.equal(refused({ status: 403 }), 'not_allowed');
  assert.equal(refused({ status: 400 }), 'failed');
  for (const other of [{ status: 409 }, { status: 409, reason: 'a_newer_reason' }, { status: 409, reason: 'gone' }, { status: 503 }])
    assert.equal(refused(other), undefined);
});

test('the card says what was done, and how many', () => {
  assert.deepEqual([1, 3].map(count => decidedText('approve', count)), ['Approved', '3 approved']);
  assert.deepEqual([1, 3].map(count => decidedText('reject', count)), ['Rejected', '3 rejected']);
});

test('what didn’t work comes first, then why, and what did work comes last', () => {
  assert.equal(troubleText('approve', ['changed']), 'Couldn’t approve\nChanged since you looked');
  assert.equal(troubleText('reject', ['mailbox']), 'Couldn’t reject\nInbox disconnected');
  assert.equal(troubleText('approve', ['connection']), 'Couldn’t approve\nCheck your connection and try again.');
  assert.equal(troubleText('approve', ['connection', 'connection']), 'Couldn’t approve\nCheck your connection and try again.');
  assert.equal(troubleText('approve', ['unknown']), 'Couldn’t confirm your decision. Check if it’s still waiting before you try again.');
  assert.equal(troubleText('approve', ['done', 'done', 'changed', 'changed', 'mailbox']),
    '3 not approved\nChanged since you looked (2), inbox disconnected (1)\n2 approved');
  assert.equal(troubleText('reject', ['handled', 'unknown']),
    '1 not rejected\nAlready handled\n1 not confirmed. Check what’s still waiting before you try again.');
});

test('a draft that changes or is decided elsewhere leaves the selection alone, with the reason', () => {
  const keys = queue.map(selectionKey);
  const entry = (id: string, status: 'approved' | 'rejected' | 'expired') => ({ id, kind: 'approval', status }) as NonNullable<AppData['activity']>[number];
  assert.deepEqual(leftOut(keys, data), []);
  // Edited: it waits again with new content, so the old choice does not count for it.
  const edited = { ...data, attention: [{ ...queue[0], revision: 3 }, queue[1], queue[2]] };
  assert.deepEqual(leftOut(keys, edited), ['changed']);
  assert.equal(leftOutText(leftOut(keys, edited), 2), '1 left out: changed since you looked');
  const decided = { ...data, attention: [queue[2]], activity: [entry('one', 'approved'), entry('two', 'expired')] };
  assert.equal(leftOutText(leftOut(keys, decided), 1), '2 left out: expired (1), already handled (1)');
  assert.deepEqual(leftOut(keys.slice(0, 1), { ...data, attention: [] }), ['changed']);
  assert.deepEqual(leftOut(keys, { ...data, canWrite: false }), ['not_allowed', 'not_allowed', 'not_allowed']);
  assert.equal(leftOutText(['changed'], 0), 'Nothing left in your selection: changed since you looked');
});

test('a selection is decided like one request, and says before the tap what has to be opened first', () => {
  const source = readFileSync('src/settings/Selection.tsx', 'utf8');
  // One way to decide, with its Face ID check and its Undo. No question of its own.
  assert.match(source, /const decide = useDecide\(\);/);
  assert.doesNotMatch(source, /DecisionPrompt|Question|useVerification|decideAll/);
  assert.match(source, /const items = action === 'approve' \? approving : selected;/);
  assert.match(source, /t\('Approve \{count\}', \{ count: approving\.length \}\)/);
  assert.match(source, /t\('Reject \{count\}', \{ count: selected\.length \}\)/);
  // What left is found each time the list is drawn (selecting.ts), but never from an account that may be out of date.
  assert.match(source, /useLayoutEffect\(\(\) => \{\s+if \(!stale\) selecting\.look\(data\);\s+if \(!active\) selecting\.stop\(\);\s+\}\);/);
  // Each of them knows what somebody typed. The last word is at the tap, whatever a row has said until then.
  assert.match(source, /const typed = useUnsaved\(\);/);
  assert.match(source, /approvable\(selected, data, typed\)[^]*openFirstText\(selected, data, typed\)/);
  const read = (path: string) => readFileSync('src/settings/' + path, 'utf8');
  assert.match(read('Feed.tsx'), /const typed = useUnsaved\(\);[^]*rowActs\(item, data, typed, now\)/);
  assert.match(read('decisions.ts'), /approve && !opened \? approvable\(waiting, data, now\.current\.typed\) : waiting;/);
  assert.match(read('Dashboard.tsx'), /useDecisions\(\{ request, data, typed: drafting,/);
});
