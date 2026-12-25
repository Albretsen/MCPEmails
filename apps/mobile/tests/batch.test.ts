import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  approvable, batchChange, batchSize, eligible, leftOut, leftOutText, readResults, remaining, selectionKey, settle, summary, type Outcome,
} from '../src/settings/batch.ts';
import { createSettingsClient } from '../src/settings/client.ts';
import { isAppData, type AppData, type AttentionItem } from '../src/settings/contract.ts';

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

test('a sender to check is left out of approving many, never out of denying or the count', () => {
  const warned = { ...item, id: 'warned', senderWarning: 'sender_failed' };
  const later = { ...item, id: 'later', senderWarning: 'a_newer_reason' };
  const attention = [item, warned, later];
  assert.deepEqual(eligible({ ...data, attention }), attention);
  assert.deepEqual(approvable(attention), [item]);
  assert.deepEqual(batchChange(attention, 'reject').items.map(row => row.id), ['one', 'warned', 'later']);
  // The reason never travels back: the server reads its own.
  assert.ok(!JSON.stringify(batchChange(attention, 'reject')).includes('senderWarning'));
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
  const { outcomes } = settle(batchChange(items, 'approve'), reported, account(items.slice(50)));
  assert.equal([...outcomes.values()].filter(v => v === 'done').length, 50);
  assert.equal([...outcomes.values()].filter(v => v === 'unknown').length, 70);
});

test('a lost answer becomes success only from this person’s own decision, and an approval only with its send', () => {
  const change = batchChange(queue, 'approve');
  const entry = { id: 'one', mailboxId: 'main', kind: 'approval' as const, status: 'approved' as const, actor: 'You',
    createdAt: item.createdAt, updatedAt: item.createdAt, version: '2', subject: 'Workshop', recipients: [] };
  const read = (activity: AppData['activity'], attention: AttentionItem[] = []) =>
    settle(change, new Map(), { ...data, attention, activity }).outcomes.get('one');
  const send = { ...entry, id: 'send', kind: 'send' as const, status: 'scheduled' as const, approvalId: 'one' };
  assert.equal(read([entry, send]), 'done');
  assert.equal(read([entry, { ...send, status: 'sent' }]), 'done');
  // Approved with nothing queued never goes out. Saying approved would hide that.
  assert.equal(read([entry]), 'unknown');
  for (const other of [{ approvalId: 'two' }, { approvalId: undefined }, { status: 'cancelled' as const }, { status: 'failed' as const }])
    assert.equal(read([entry, { ...send, ...other }]), 'unknown');
  const denied = (activity: AppData['activity']) =>
    settle(batchChange(queue, 'reject'), new Map(), { ...data, attention: [], activity }).outcomes.get('one');
  assert.equal(denied([{ ...entry, status: 'rejected' }]), 'done');
  assert.equal(denied([entry]), 'unknown');
  assert.equal(settle(change, new Map(), { ...data, attention: [], noDelivery: true, activity: [entry] }).outcomes.get('one'), 'done');
  assert.equal(read([]), 'unknown');
  assert.equal(read([{ ...entry, actor: 'Kim' }, send]), 'unknown');
  assert.equal(read([{ ...entry, status: 'rejected' }]), 'unknown');
  assert.equal(read([entry, send], queue), 'unknown');
  assert.equal(settle(change, answers({ one: 'done' })).outcomes.get('two'), 'unknown');
  // An answer the latest snapshot contradicts is not a success either.
  assert.equal(settle(change, answers({ one: 'done' }), data).outcomes.get('one'), 'unknown');
  assert.deepEqual([...readResults([{ id: 'one', outcome: 'later-word' }, { outcome: 'done' }, null])], [['one', 'unknown']]);
  assert.equal(readResults(undefined).size, 0);
});

test('what still waits as it was stays selected; changed and decided items do not', () => {
  const change = batchChange(queue, 'approve');
  const fresh = { ...data, attention: [{ ...queue[1], revision: 3 }, queue[2]] };
  const settled = settle(change, answers({ one: 'done', two: 'changed', three: 'mailbox' }), fresh);
  assert.deepEqual(remaining(queue, settled), [selectionKey(queue[2])]);
  // No answer and nothing read since: all of it stays, and the next read takes out what was decided (leftOut).
  assert.deepEqual(remaining(queue, settle(change, new Map())), queue.map(selectionKey));
  assert.deepEqual(remaining(queue, settle(change, answers({ one: 'done' }))), queue.slice(1).map(selectionKey));
});

test('the message counts successes and names every other reason', () => {
  const all = answers({ a: 'done', b: 'done' });
  assert.equal(summary('approve', all), '2 drafts approved');
  assert.equal(summary('reject', all), '2 drafts denied');
  assert.equal(summary('approve', answers({ a: 'done' })), 'Draft approved');
  assert.equal(summary('approve', answers({ a: 'done', b: 'done', c: 'changed', d: 'changed', e: 'mailbox' })),
    '2 drafts approved\n3 not approved: changed since you looked (2), mailbox disconnected (1)');
  assert.equal(summary('reject', answers({ a: 'expired', b: 'unknown' })),
    '1 not denied: expired\n1 not confirmed. Check what’s still waiting before you try again.');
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
  assert.equal(leftOutText(['changed'], 0), 'No drafts left in your selection: changed since you looked');
});

test('a Face ID check is tied to the exact drafts in the sheet', () => {
  const source = readFileSync('src/settings/Selection.tsx', 'utf8');
  assert.match(source, /useVerification\(\{[^}]*id: JSON\.stringify\(\[data\.workspaceId, action, chosen\.map\(selectionKey\)\]\)/);
  // Nothing closes the sheet while the decision is on its way.
  assert.match(source, /const close = \(\) => \{ if \(!busy\) setAction\(undefined\); \};/);
  assert.match(source, /onRequestClose=\{close\}[\s\S]*locked=\{busy\} cancel=\{close\}/);
  assert.match(readFileSync('src/approval/useVerification.ts', 'utf8'), /attempt\.dispose\(\);[\s\S]*\}, \[id, revision, simulation\]\);/);
});
