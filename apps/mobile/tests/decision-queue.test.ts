import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NotAsked, WorkspaceUnavailable } from '../src/auth/accountTransport.ts';
import type { Options } from '../src/auth/fixtureClient.ts';
import { within } from '../src/approval/memory.ts';
import { createOutside } from '../src/launch/outside.ts';
import { badgeCount } from '../src/notifications/badge.ts';
import { stillOpen } from '../src/notifications/delivered.ts';
import { requestKey, reviewDraft, type DraftCheck } from '../src/settings/approval.ts';
import { rowActs } from '../src/settings/attentionRows.ts';
import { approvable, type Outcome } from '../src/settings/batch.ts';
import { createDecisions, patience, type Order, type Target } from '../src/settings/decisionQueue.ts';
import type { ActivityEntry, AppData, ApprovalChange, AttentionItem } from '../src/settings/contract.ts';
import { createEdits, type RequestTyping } from '../src/settings/edits.ts';
import { createOutbox } from '../src/storage/outbox.ts';
import { createStore } from '../src/storage/store.ts';
import { createUndo, times, type Ended } from '../src/ui/undo.ts';

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const me = uuid(1);
const workspaceId = uuid(2);
const mailboxId = uuid(3);
const start = Date.parse('2026-12-26T10:00:00Z');
const at = (ms: number) => new Date(start + ms).toISOString();

function item(n: number, more: Partial<AttentionItem> = {}): AttentionItem {
  const subject = 'Email ' + n;
  return { kind: 'approval', id: uuid(10 + n), mailboxId, createdAt: at(-n * 60_000), subject, recipients: ['maya@example.com'], revision: 1, canDecide: true,
    draft: { subject, body: 'Hi', to: ['maya@example.com'], cc: [], bcc: [], sendAt: null }, ...more };
}
const later = (n: number, sendAt: string) => item(n, { draft: { ...item(n).draft!, sendAt } });

const settle = async () => { for (let i = 0; i < 12; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
const failure = (status: number, reason?: string) => Object.assign(new Error('Request failed'), { status, ...(reason ? { reason } : {}) });

/** A phone, its clock and a server that accepts each version once, as the real one. */
function phone(rows: AttentionItem[], more: { noDelivery?: boolean; other?: AttentionItem[]; disconnected?: () => Promise<boolean> } = {}) {
  let now = start;
  let timers: { at: number; run: () => void }[] = [];
  const clock = {
    now: () => now,
    set(run: () => void, ms: number) { const timer = { at: now + ms, run }; timers.push(timer); return timer; },
    clear(timer: unknown) { timers = timers.filter(other => other !== timer); },
  };
  /** Time passes in steps, so that what an answer starts gets its time as well. */
  async function pass(ms: number) {
    const end = now + ms;
    for (;;) {
      await settle();
      const next = timers.filter(timer => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = Math.max(now, next.at);
      timers = timers.filter(timer => timer !== next);
      next.run();
    }
    now = end;
    await settle();
  }
  const server = {
    attention: rows, activity: [] as ActivityEntry[],
    /** Every write that arrived, in order. */
    asked: [] as string[],
    calls: [] as { path: string; options?: Options }[],
    /** Runs before a request arrives, and can keep it from arriving. */
    before: (_path: string): unknown => undefined,
    /** Runs when it was carried out, and can lose the answer. */
    after: (_path: string): unknown => undefined,
    data: (): AppData => structuredClone({
      user: { id: me, email: 'alex@example.com' }, workspaceId, chatEnabled: true, canWrite: true, noDelivery: more.noDelivery ?? false,
      mailboxes: [{ id: mailboxId, email: 'alex@example.com', provider: 'gmail', status: 'active', canEdit: true, policy: 'dashboard' as const,
        notifications: { enabled: false, payloadMode: 'private' as const, quietStart: null, quietEnd: null, quietTimezone: null } }],
      attention: server.attention, activity: server.activity,
    }),
    record(row: AttentionItem, status: ActivityEntry['status'], entry: Partial<ActivityEntry> = {}) {
      server.attention = server.attention.filter(other => other.id !== row.id);
      server.activity = [{ id: row.id, mailboxId, kind: 'approval', status, createdAt: row.createdAt, updatedAt: at(now - start), version: String(row.revision),
        subject: row.subject, recipients: row.recipients, actor: 'You', ...entry }, ...server.activity];
    },
    send(row: AttentionItem, status: ActivityEntry['status'], entry: Partial<ActivityEntry> = {}) {
      server.activity = [{ id: row.id.replace(/^0{8}/, '00000001'), approvalId: row.id, mailboxId, kind: 'send' as const, status, createdAt: row.createdAt,
        updatedAt: at(now - start), version: '1', subject: row.subject, recipients: row.recipients, ...entry },
        ...server.activity.filter(other => other.approvalId !== row.id)];
    },
    decide(action: 'approve' | 'reject', key: Pick<AttentionItem, 'id' | 'revision'>): Outcome {
      server.asked.push(action + ' ' + rows.find(row => row.id === key.id)!.subject);
      const row = server.attention.find(other => other.id === key.id);
      if (!row) return 'handled';
      if (row.revision !== key.revision) return 'changed';
      if (row.expiresAt && Date.parse(row.expiresAt) <= now) { server.record(row, 'expired', { canRenew: true, actor: undefined }); return 'expired'; }
      server.record(row, action === 'approve' ? 'approved' : 'rejected');
      if (action === 'approve' && !more.noDelivery) server.send(row, row.draft!.sendAt ? 'scheduled' : 'sending', row.draft!.sendAt ? { sendAt: row.draft!.sendAt } : {});
      return 'done';
    },
  };
  const request = async <T>(path: string, options?: Options): Promise<T> => {
    server.calls.push({ path, options });
    const stopped = new Promise<never>((_, reject) => options?.signal?.addEventListener('abort', () => reject(new Error('Aborted'))));
    await Promise.race([server.before(path), stopped]);
    let results: unknown;
    if (path === '/settings/approval') {
      const outcome = server.decide(...((change: ApprovalChange) => [change.action as 'approve' | 'reject', change] as const)(options!.body as ApprovalChange));
      if (outcome !== 'done') throw failure(409, outcome === 'handled' ? undefined : outcome);
    } else if (path === '/settings/approvals') {
      const { action, items } = options!.body as { action: 'approve' | 'reject'; items: AttentionItem[] };
      results = items.map(row => ({ id: row.id, outcome: server.decide(action, row) }));
    }
    await Promise.race([server.after(path), stopped]);
    return { ...server.data(), ...(results ? { results } : {}) } as T;
  };
  const heard: string[] = [];
  const opened: Target[] = [];
  const undo = createUndo(clock);
  const queue = createDecisions({ undo, clock, disconnected: more.disconnected,
    agreed: ({ action, items }, { shown, empty }) => { heard.push(action + ' ' + items.length + (shown ? ' shown' : '') + (empty ? ' empty' : '')); },
    trouble: () => { heard.push('trouble'); } });
  const owner = { request, userId: me, workspaceId };
  let refreshed = 0;
  const detach = queue.attach({ owner, open: target => { opened.push(target); }, refresh: () => { refreshed++; } });
  const decide = (action: Order['action'], items: AttentionItem[], extra: Partial<Order> = {}) =>
    queue.decide({ owner, action, items, noDelivery: more.noDelivery ?? false, ...extra });
  /** What the lists show of what the phone read last. */
  const list = (data = server.data()) => queue.visible(request, data)!.attention.map(row => row.subject);
  return { clock, pass, server, request, undo, queue, owner, decide, list, heard, opened, detach, refreshed: () => refreshed,
    card: () => undo.get()?.message, phase: () => undo.get()?.phase, seen: () => queue.seen(request, server.data()) };
}
/** What can be seen of the account while the app is closed: the number on the icon, and whose notifications are still there. */
function closed(p: ReturnType<typeof phone>) {
  const outside = createOutside(p.queue);
  const numbers: number[] = [];
  /** A notification that was taken away doesn't come back. */
  let notifications = p.server.attention.map(row => row.subject);
  outside.subscribe(({ waiting, open }) => {
    if (numbers.at(-1) !== badgeCount(waiting)) numbers.push(badgeCount(waiting));
    const left = stillOpen(open);
    notifications = notifications.filter(subject => open.attention.some(row => row.subject === subject && left.includes([row.id, row.createdAt, row.revision].join('/'))));
  });
  const know = () => outside.know({ request: p.request, data: p.server.data(), view: data => data });
  know();
  return { outside, know,
    /** Every number that was on the icon since the last look. */
    numbers: () => numbers.splice(0, numbers.length - 1).concat(numbers), notifications: () => notifications,
    /** Undo ends with it, and with the app lock on every screen goes. */
    async leave() { outside.again(); outside.know(); void p.undo.flush(); await settle(); } };
}
const offline = (p: ReturnType<typeof phone>) => { p.server.before = () => { throw new NotAsked('Account unavailable', true); }; };
const online = (p: ReturnType<typeof phone>) => { p.server.before = () => undefined; };

test('the request leaves at once, the server is told once when Undo has passed, and the card follows the email', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  assert.equal(p.decide('approve', [a]), true);
  assert.deepEqual(p.list(), ['Email 2']);
  assert.equal(p.card(), 'Approved');
  assert.equal(p.undo.get()?.title, 'Email 1');
  await p.pass(times.open - 1);
  assert.deepEqual(p.server.calls, []);
  await p.pass(1);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
  assert.equal(p.card(), 'Approved');
  assert.deepEqual(p.heard, ['approve 1 shown']);
  assert.equal(p.refreshed(), 1);
  // The email goes out, and the next answer that the app reads says so.
  p.server.send(a, 'sent');
  p.seen();
  await settle();
  assert.equal(p.card(), 'Sent');
  await p.pass(times.done);
  assert.equal(p.card(), undefined);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
});

test('exactly the version on screen is asked for, in this person’s name and workspace', async () => {
  const a = item(1, { revision: 7 });
  const p = phone([a]);
  p.decide('approve', [a]);
  await p.pass(times.open);
  assert.deepEqual(p.server.calls.map(({ path, options }) => [path, options?.body, options?.workspaceId, options?.decidedBy]), [
    ['/settings/approval', { id: a.id, mailboxId, createdAt: a.createdAt, revision: 7, action: 'approve' }, workspaceId, me]]);
});

test('closed by the phone while Undo is there, nothing was decided: the icon and the notification say so', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  const seen = closed(p);
  p.decide('approve', [a]);
  // The list is without it. Nobody corrects the rest if the app is stopped now.
  assert.deepEqual(p.list(), ['Email 2']);
  assert.deepEqual([seen.numbers(), seen.notifications()], [[2], ['Email 1', 'Email 2']]);
  p.undo.undo(p.undo.get()!.id);
  assert.deepEqual([seen.numbers(), seen.notifications()], [[2], ['Email 1', 'Email 2']]);
  p.decide('reject', [a]);
  await p.pass(times.open);
  assert.deepEqual([seen.numbers(), seen.notifications()], [[2, 1], ['Email 2']]);
});

test('whoever goes home right after the tap sees the number fall at once, and the notification go with the answer', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  const seen = closed(p);
  p.decide('approve', [a]);
  let answer = () => {};
  p.server.after = () => new Promise<void>(resolve => { answer = resolve; });
  await seen.leave();
  assert.deepEqual([seen.numbers(), seen.notifications()], [[2, 1], ['Email 1', 'Email 2']]);
  answer();
  await settle();
  assert.deepEqual([seen.numbers(), seen.notifications()], [[1], ['Email 2']]);
});

test('what didn’t go through after leaving counts again, by itself', async () => {
  const [a, b] = [item(1), item(2)];
  // Refused, while it still waits.
  const refused = phone([a, b]);
  const seen = closed(refused);
  refused.server.decide = () => 'mailbox';
  refused.decide('approve', [a]);
  await seen.leave();
  assert.deepEqual([seen.numbers(), seen.notifications()], [[2, 1, 2], ['Email 1', 'Email 2']]);
  // Without a connection, for as long as there is none.
  const away = phone([a, b]);
  const there = closed(away);
  offline(away);
  away.decide('approve', [a]);
  await there.leave();
  assert.deepEqual([there.numbers(), there.notifications()], [[2, 1, 2], ['Email 1', 'Email 2']]);
  online(away);
  await away.pass(60_000);
  assert.deepEqual([there.numbers(), there.notifications()], [[2, 1], ['Email 2']]);
});

test('the answer knows more than what the app read before it was left', async () => {
  const [a, b, c] = [item(1), item(2), item(3)];
  const p = phone([a, b]);
  const seen = closed(p);
  p.decide('approve', [a]);
  // Another one comes in, and somebody else decides the second.
  p.server.before = () => { p.server.attention = [a, c]; };
  await seen.leave();
  assert.deepEqual([seen.numbers(), seen.notifications()], [[2, 1], []]);
  // In front the app reads by itself, and that can be newer than an answer that was under way.
  const front = phone([a, b]);
  const shown = closed(front);
  front.server.after = () => { front.server.attention = [b, c]; shown.know(); front.server.attention = [b]; };
  front.decide('approve', [a]);
  await front.pass(times.open);
  assert.deepEqual([shown.numbers(), shown.notifications()], [[2, 1, 2], ['Email 2']]);
  // About another workspace it says nothing.
  const other = phone([a, b, c]);
  const open = closed(other);
  open.outside.know({ request: other.request, data: { ...other.server.data(), workspaceId: uuid(9) }, view: data => data });
  other.server.attention = [a];
  other.decide('approve', [a]);
  await open.leave();
  assert.deepEqual(open.numbers(), [3, 2]);
});

test('a number that a push has left there since is only written over by something newer', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  const seen = closed(p);
  let said = 0;
  seen.outside.subscribe(() => { said++; });
  // For example when notifications were just turned on.
  seen.outside.again();
  assert.equal(said, 1);
  await seen.leave();
  assert.equal(said, 2);
  seen.outside.again();
  assert.equal(said, 2);
  // Back in the app, and read again.
  seen.know();
  seen.outside.again();
  assert.equal(said, 4);
});

test('after signing out nothing of the account is said any more', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  const seen = closed(p);
  p.decide('approve', [a]);
  seen.outside.clear();
  await seen.leave();
  assert.deepEqual([seen.numbers(), seen.notifications()], [[2], ['Email 1', 'Email 2']]);
});

test('undo brings the row back where it was, and the server never hears of it', async () => {
  const rows = [item(1), item(2), item(3)];
  const p = phone(rows);
  p.decide('reject', [rows[1]]);
  assert.deepEqual(p.list(), ['Email 1', 'Email 3']);
  assert.equal(p.card(), 'Rejected');
  p.undo.undo(p.undo.get()!.id);
  assert.deepEqual(p.list(), ['Email 1', 'Email 2', 'Email 3']);
  await p.pass(60_000);
  assert.deepEqual(p.server.calls, []);
  // And it can be decided again.
  assert.equal(p.decide('approve', [rows[1]]), true);
});

test('approve, approve, reject within seconds: all of them arrive, in order, and only the last can be undone', async () => {
  const rows = [item(1), item(2), item(3), item(4)];
  const p = phone(rows);
  let running = 0;
  let most = 0;
  p.server.before = async () => { most = Math.max(most, ++running); await new Promise(resolve => setImmediate(resolve)); running--; };
  p.decide('approve', [rows[0]]);
  await p.pass(300);
  p.decide('approve', [rows[1]]);
  p.decide('reject', [rows[2]]);
  assert.deepEqual(p.list(), ['Email 4']);
  assert.equal(p.card(), 'Rejected');
  await p.pass(times.open);
  assert.deepEqual(p.server.asked, ['approve Email 1', 'approve Email 2', 'reject Email 3']);
  assert.equal(most, 1);
  assert.deepEqual(p.list(), ['Email 4']);
  // One feeling at a time: only the last one could have a card, and a rejection has nothing more to say.
  assert.deepEqual(p.heard, ['approve 1', 'approve 1', 'reject 1']);
  assert.equal(p.card(), undefined);
});

test('undo in the middle takes back only that one', async () => {
  const rows = [item(1), item(2), item(3)];
  const p = phone(rows);
  p.decide('approve', [rows[0]]);
  p.decide('approve', [rows[1]]);
  p.undo.undo(p.undo.get()!.id);
  p.decide('reject', [rows[2]]);
  await p.pass(times.open);
  assert.deepEqual(p.server.asked, ['approve Email 1', 'reject Email 3']);
  assert.deepEqual(p.list(), ['Email 2']);
});

test('a second tap on the way out decides nothing twice', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  assert.equal(p.decide('approve', [a]), true);
  assert.equal(p.decide('reject', [a]), false);
  // The rest of a selection still counts.
  assert.equal(p.decide('reject', [a, b]), true);
  assert.equal(p.card(), 'Rejected');
  await p.pass(times.open);
  assert.deepEqual(p.server.asked, ['approve Email 1', 'reject Email 2']);
});

test('words that were just edited arrive first, and the decision is about them', async () => {
  // On this phone they have a number of their own until the server has them.
  const [a, b] = [item(1, { revision: 2 }), item(2)];
  const p = phone([a, b]);
  let saved!: (item: AttentionItem) => void;
  const arrived = (item: AttentionItem) => item.id === a.id ? new Promise<AttentionItem>(resolve => { saved = resolve; }) : Promise.resolve(item);
  p.decide('approve', [{ ...a, revision: 1.5 }], { arrived });
  await p.pass(times.open + 3000);
  assert.deepEqual(p.server.calls, []);
  assert.deepEqual(p.list(), ['Email 2']);
  // Another decision doesn’t wait for them.
  p.decide('reject', [b], { arrived });
  await p.pass(times.open);
  assert.deepEqual(p.server.asked, ['reject Email 2']);
  saved(a);
  await settle();
  assert.deepEqual(p.server.asked, ['reject Email 2', 'approve Email 1']);
  assert.deepEqual(p.server.attention, []);
});

test('text that was typed and not saved is never passed over: approving opens its form, and rejecting takes it along', async () => {
  const rows = [item(1), item(2)];
  const p = phone(rows);
  const data = p.server.data();
  const [box] = data.mailboxes;
  const shelf = createStore().shelf('staging:alex', workspaceId);
  const typed = within(shelf, 'typed/');
  const edits = createEdits({ shelf, outbox: createOutbox(shelf), name: () => 'n', data: () => data, refresh: async () => {}, load: async () => data, change: async () => data,
    copies: { has: () => true, drop() {}, read: async () => new Uint8Array(), write: async () => {}, put() {}, also() {} } });
  // They left the app in the middle of a sentence, and came back to the list through the widget.
  edits.keep(rows[0], { item: rows[0], box, base: rows[0], next: { ...reviewDraft(rows[0].draft!, box.email), summary: 'Noon is better.' } });
  const text = () => typed.get<RequestTyping>(requestKey(rows[0]))?.next.summary;
  const answered = () => edits.tidy(p.queue.kept(p.request, p.server.data())!);
  await answered();
  assert.deepEqual(rows.map(row => rowActs(row, data, typed, start)), [
    { lead: 'open', trail: 'reject', menu: ['open', 'select', 'reject'] }, { lead: 'approve', trail: 'reject', menu: ['approve', 'select', 'reject'] }]);
  assert.deepEqual(approvable(rows, data, typed, start), [rows[1]]);
  // Undo brings the row back with the text in its form.
  p.decide('reject', [rows[0]]);
  await answered();
  assert.deepEqual(p.list(), ['Email 2']);
  p.undo.undo(p.undo.get()!.id);
  assert.deepEqual([p.list(), text()], [['Email 1', 'Email 2'], 'Noon is better.']);
  p.decide('reject', [rows[0]]);
  await p.pass(times.open);
  await answered();
  assert.deepEqual([p.server.asked, p.list(), text()], [['reject Email 1'], ['Email 2'], undefined]);
});

test('nothing is decided about words that never arrived', async () => {
  const [a, b] = [item(1), item(2)];
  // The server didn’t take the edit. One of several: the others are decided.
  const p = phone([a, b]);
  p.decide('approve', [{ ...a, revision: 1.5 }, b], { arrived: async item => item.id === a.id ? undefined : item });
  await p.pass(times.open);
  assert.deepEqual(p.server.asked, ['approve Email 2']);
  assert.deepEqual(p.list(), ['Email 1']);
  assert.equal(p.phase(), 'failed');
  assert.ok(p.server.calls.every(({ path }) => path !== '/settings/approval'));

  // No connection for as long as a decision is tried.
  const q = phone([a]);
  q.decide('approve', [{ ...a, revision: 1.5 }], { arrived: () => new Promise(() => {}) });
  await q.pass(times.open + patience - 1);
  assert.deepEqual(q.list(), []);
  await q.pass(1);
  assert.deepEqual([q.server.calls, q.list(), q.phase()], [[], ['Email 1'], 'failed']);

  // Signed out in between.
  const r = phone([a]);
  r.decide('approve', [{ ...a, revision: 1.5 }], { arrived: () => new Promise(() => {}) });
  await r.pass(times.open);
  r.undo.clear();
  r.queue.clear();
  await r.pass(patience);
  assert.deepEqual([r.server.calls, r.heard], [[], []]);
});

test('a snapshot that still lists it doesn’t bring the row back, and nothing is drawn twice', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  const before = p.server.data();
  assert.equal(p.queue.visible(p.request, before), before);
  let drawn = 0;
  p.queue.subscribe(() => drawn++);
  p.decide('approve', [a]);
  assert.equal(drawn, 1);
  assert.deepEqual(p.list(before), ['Email 2']);
  assert.equal(p.queue.visible(p.request, before), p.queue.visible(p.request, before));
  // Read while it can still be undone, also when somebody edited it meanwhile.
  assert.deepEqual(p.list(), ['Email 2']);
  p.server.attention = [{ ...a, revision: 2 }, b];
  assert.deepEqual(p.list(), ['Email 2']);
  p.server.attention = [a, b];
  await p.pass(times.open);
  // An answer that was on its way since before the decision.
  assert.deepEqual(p.list(before), ['Email 2']);
  // A new request with the same id is another request.
  assert.deepEqual(p.list({ ...before, attention: [{ ...a, createdAt: at(5000) }] }), ['Email 1']);
});

test('what the phone keeps leaves a request out only once the server has agreed', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  const before = p.server.data();
  p.decide('approve', [a]);
  assert.deepEqual(p.queue.kept(p.request, before)!.attention.map(row => row.subject), ['Email 1', 'Email 2']);
  await p.pass(times.open);
  assert.deepEqual(p.queue.kept(p.request, before)!.attention.map(row => row.subject), ['Email 2']);
});

test('leaving the app tells the server at once and waits only for its yes', async () => {
  const a = item(1);
  const p = phone([a]);
  let arrive!: () => void;
  p.server.before = () => new Promise<void>(resolve => { arrive = resolve; });
  p.decide('approve', [a]);
  let left = false;
  void p.undo.flush().then(() => { left = true; });
  await settle();
  assert.equal(p.server.calls.length, 1);
  assert.equal(left, false);
  arrive();
  await settle();
  assert.equal(left, true);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
  // The email itself is still on its way.
  assert.equal(p.card(), 'Approved');
});

test('no connection: it is tried again by itself and arrives once, and nobody hears of it', async () => {
  const a = item(1);
  const p = phone([a]);
  offline(p);
  p.decide('approve', [a]);
  await p.pass(times.open + times.working);
  // The card has left. The request stays away.
  assert.equal(p.card(), undefined);
  assert.deepEqual(p.list(), []);
  await p.pass(4 * 60_000);
  assert.deepEqual(p.server.asked, []);
  assert.deepEqual(p.heard, []);
  online(p);
  // The app read something: the connection is back, so it doesn't wait for its own turn.
  p.seen();
  await settle();
  assert.deepEqual(p.server.asked, ['approve Email 1']);
  assert.equal(p.card(), undefined);
  await p.pass(patience);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
});

test('no connection for ten minutes: the request comes back, with a card that stays', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  offline(p);
  p.decide('approve', [a]);
  p.decide('reject', [b]);
  await p.pass(patience - 1000);
  assert.deepEqual(p.list(), []);
  // Each has its own ten minutes, from when it could no longer be undone.
  await p.pass(1000);
  assert.deepEqual(p.list(), ['Email 1']);
  await p.pass(times.open);
  assert.deepEqual(p.list(), ['Email 1', 'Email 2']);
  assert.equal(p.undo.get()?.title, 'Email 1');
  assert.equal(p.card(), 'Couldn’t approve\nCheck your connection and try again.');
  assert.equal(p.phase(), 'failed');
  p.undo.dismiss(p.undo.get()!.id);
  assert.equal(p.card(), 'Couldn’t reject\nCheck your connection and try again.');
  assert.deepEqual(p.server.asked, []);
  // Too late is too late: the connection doesn't decide it afterwards.
  online(p);
  p.seen();
  await p.pass(60_000);
  assert.deepEqual(p.server.asked, []);
});

test('several without a connection arrive in order when it is back', async () => {
  const rows = [item(1), item(2), item(3)];
  const p = phone(rows);
  offline(p);
  rows.forEach((row, i) => p.decide(i === 1 ? 'reject' : 'approve', [row]));
  await p.pass(60_000);
  online(p);
  await p.pass(30_000);
  assert.deepEqual(p.server.asked, ['approve Email 1', 'reject Email 2', 'approve Email 3']);
});

test('the server refuses: the row comes back, the card says why, and a tap opens it', async () => {
  for (const [reason, text] of [
    ['changed', 'Changed since you looked'], ['mailbox', 'Inbox disconnected'], ['usage_limit', 'Plan limit reached'],
    ['late', 'Send time passed'], ['not_sendable', 'Not yours to decide'], ['paused', 'Sending is paused'],
  ]) {
    const a = item(1);
    const p = phone([a]);
    p.server.before = path => { if (path === '/settings/approval') throw failure(409, reason); };
    p.decide('approve', [a]);
    await p.pass(times.open);
    assert.equal(p.card(), 'Couldn’t approve\n' + text);
    assert.equal(p.phase(), 'failed');
    assert.deepEqual(p.list(), ['Email 1']);
    assert.deepEqual(p.heard, ['trouble']);
    await p.pass(600_000);
    assert.equal(p.phase(), 'failed');
    p.undo.get()!.open!();
    assert.deepEqual(p.opened, [{ item: a }]);
    // Asked once. A refusal isn't repeated.
    assert.equal(p.server.calls.filter(call => call.path === '/settings/approval').length, 1);
  }
});

test('it changed during Undo: the new version is never approved', async () => {
  const a = item(1);
  const p = phone([a]);
  p.decide('approve', [a]);
  p.server.attention = [{ ...a, revision: 2 }];
  p.seen();
  await p.pass(times.open);
  assert.deepEqual(p.server.calls.map(call => (call.options?.body as ApprovalChange).revision), [1]);
  assert.equal(p.card(), 'Couldn’t approve\nChanged since you looked');
  assert.deepEqual(p.list(), ['Email 1']);
});

test('somebody else was first', async () => {
  const [a, b, c] = [item(1), item(2), item(3)];
  const p = phone([a, b, c]);
  p.server.record(a, 'approved', { actor: 'Workspace member' });
  p.server.record(b, 'approved', { actor: 'Workspace member' });
  p.server.record(c, 'rejected', { actor: 'Workspace member' });
  p.decide('approve', [a]);
  await p.pass(times.open);
  assert.equal(p.card(), 'Couldn’t approve\nAlready handled');
  p.undo.dismiss(p.undo.get()!.id);
  p.decide('reject', [b]);
  await p.pass(times.open);
  assert.equal(p.card(), 'Couldn’t reject\nAlready handled');
  p.undo.dismiss(p.undo.get()!.id);
  // Rejected is what this person wanted.
  p.decide('reject', [c]);
  await p.pass(times.open);
  assert.equal(p.card(), undefined);
});

test('a lost answer is looked up before anything is repeated', async () => {
  const a = item(1);
  const p = phone([a]);
  // It arrived and was carried out. Only the answer got lost.
  p.server.after = path => { if (path === '/settings/approval') { p.server.after = () => undefined; throw new TypeError('Network request failed'); } };
  p.decide('approve', [a]);
  await p.pass(times.open + 2000);
  assert.deepEqual(p.server.calls.map(call => call.path), ['/settings/approval', '/settings']);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
  assert.deepEqual(p.heard, ['approve 1 shown empty']);
  assert.deepEqual(p.list(), []);
});

test('it never arrived: the account still lists it, so it is asked again', async () => {
  const a = item(1);
  const p = phone([a]);
  p.server.before = path => { if (path === '/settings/approval') { p.server.before = () => undefined; throw new TypeError('Network request failed'); } };
  p.decide('approve', [a]);
  await p.pass(times.open + 2000);
  assert.deepEqual(p.server.calls.map(call => call.path), ['/settings/approval', '/settings', '/settings/approval']);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
});

test('the first try lands only after the look: the second is refused, and that still counts as this person’s own', async () => {
  const a = item(1);
  const p = phone([a]);
  let tries = 0;
  p.server.before = path => {
    if (path !== '/settings/approval') return;
    // The first one hangs until the phone gives up on it.
    if (++tries === 1) throw new TypeError('Network request failed');
    p.server.decide('approve', a);
  };
  p.decide('approve', [a]);
  await p.pass(times.open + 2000);
  assert.deepEqual(p.heard, ['approve 1 shown empty']);
  assert.equal(p.phase(), 'working');
  assert.deepEqual(p.list(), []);
});

test('an answer that never comes ends by itself', async () => {
  const a = item(1);
  const p = phone([a]);
  p.server.before = path => path === '/settings/approval' && !p.server.asked.length ? new Promise(() => {}) : undefined;
  p.decide('approve', [a]);
  await p.pass(times.open + 34_000);
  assert.equal(p.server.calls.length, 1);
  p.server.before = () => undefined;
  await p.pass(4000);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
});

test('approved without anything queued never goes out, so it isn’t called approved', async () => {
  const a = item(1);
  const p = phone([a]);
  p.server.record(a, 'approved');
  p.decide('approve', [a]);
  await p.pass(times.open + 20_000);
  assert.equal(p.card(), 'Couldn’t confirm your decision. Check if it’s still waiting before you try again.');
  assert.deepEqual(p.heard, ['trouble']);
});

test('the server is there but fails: three tries, then the request is back', async () => {
  const a = item(1);
  const p = phone([a]);
  p.server.before = path => { if (path === '/settings/approval') throw failure(503); };
  p.decide('approve', [a]);
  await p.pass(times.open + 10_000);
  assert.equal(p.server.calls.filter(call => call.path === '/settings/approval').length, 3);
  assert.equal(p.card(), 'Couldn’t approve\nTry again');
  assert.deepEqual(p.list(), ['Email 1']);
});

test('no longer in this workspace', async () => {
  const a = item(1);
  const p = phone([a]);
  p.server.before = () => { throw new WorkspaceUnavailable(workspaceId); };
  p.decide('approve', [a]);
  await p.pass(times.open);
  assert.equal(p.card(), 'Couldn’t approve\nNot yours to decide');
});

test('an answer about another person or workspace is never believed', async () => {
  for (const wrong of [{ workspaceId: uuid(9) }, { user: { id: uuid(9), email: 'sam@example.com' } }]) {
    const a = item(1);
    const p = phone([a]);
    const data = p.server.data;
    p.server.data = () => ({ ...data(), ...wrong });
    p.decide('approve', [a]);
    await p.pass(times.open);
    assert.equal(p.phase(), 'failed');
    assert.deepEqual(p.heard, ['trouble']);
  }
});

test('signing out during Undo decides nothing, and nothing is told or shown afterwards', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  offline(p);
  p.decide('approve', [a]);
  p.decide('approve', [b]);
  await p.pass(1000);
  // The first is waiting for the connection, the second can still be undone.
  p.undo.clear();
  p.queue.clear();
  online(p);
  p.seen();
  await p.pass(patience * 2);
  assert.deepEqual(p.server.asked, []);
  assert.equal(p.card(), undefined);
  assert.deepEqual(p.heard, []);
  // The same person signs in again: both still wait, and are shown.
  assert.deepEqual(p.list(), ['Email 1', 'Email 2']);
  assert.equal(p.decide('approve', [a]), true);
  await p.pass(times.open);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
});

test('signing out settles what was decided first', async () => {
  const a = item(1);
  const p = phone([a]);
  p.decide('approve', [a]);
  await Promise.all([p.undo.flush(), settle()]);
  p.undo.clear();
  p.queue.clear();
  assert.deepEqual(p.server.asked, ['approve Email 1']);
});

test('a request that runs out during Undo is told just before it does', async () => {
  const a = item(1, { expiresAt: at(4000) });
  const p = phone([a]);
  p.decide('approve', [a]);
  await p.pass(1999);
  assert.equal(p.phase(), 'open');
  await p.pass(1);
  assert.deepEqual(p.server.asked, ['approve Email 1']);
  assert.deepEqual(p.heard, ['approve 1 shown empty']);
  // The same for the time an email is to go out. A rejection has until the request itself runs out.
  const q = phone([later(2, at(3000)), later(3, at(3000))]);
  q.decide('approve', [later(2, at(3000))]);
  await q.pass(1000);
  assert.deepEqual(q.server.asked, ['approve Email 2']);
  q.decide('reject', [later(3, at(3000))]);
  await q.pass(1500);
  assert.equal(q.phase(), 'open');
});

test('it expired before the server heard: said for an approval, and settled for a rejection', async () => {
  const [a, b] = [item(1, { expiresAt: at(60_000) }), item(2, { expiresAt: at(60_000) })];
  const p = phone([a, b]);
  offline(p);
  p.decide('approve', [a]);
  p.decide('reject', [b]);
  await p.pass(90_000);
  online(p);
  await p.pass(30_000);
  assert.equal(p.card(), 'Couldn’t approve\nExpired');
  p.undo.get()!.open!();
  assert.deepEqual(p.opened, [{ item: a }]);
  p.undo.dismiss(p.undo.get()!.id);
  assert.equal(p.card(), undefined);
});

test('an expired request can’t be decided', () => {
  const a = item(1, { expiresAt: at(0) });
  const p = phone([a]);
  assert.equal(p.decide('approve', [a]), false);
  assert.equal(p.decide('reject', [a]), false);
  assert.equal(p.card(), undefined);
  assert.deepEqual(p.list(), ['Email 1']);
});

test('a scheduled email says when it goes out, and doesn’t claim to be sending', async () => {
  const time = at(26 * 3600_000);
  const a = later(1, time);
  const p = phone([a]);
  p.decide('approve', [a]);
  await p.pass(times.open);
  assert.match(p.card()!, /^Scheduled for .+\d/);
  assert.equal(p.phase(), 'done');
  // A sending limit can move one that was to go at once.
  const b = item(2);
  const q = phone([b]);
  q.server.after = () => { q.server.send(b, 'scheduled', { sendAt: at(3600_000) }); };
  q.decide('approve', [b]);
  await q.pass(times.open);
  assert.match(q.card()!, /^Scheduled for /);
});

test('the test server sends nothing, and the card says so', async () => {
  const a = item(1);
  const p = phone([a], { noDelivery: true });
  p.decide('approve', [a]);
  await p.pass(times.open);
  assert.equal(p.card(), 'Staging · No email will be sent');
  assert.deepEqual(p.heard, ['approve 1 shown empty']);
});

test('the email wasn’t sent: said whenever that shows, with the reason, and it opens what happened', async () => {
  const a = item(1);
  const p = phone([a]);
  p.decide('approve', [a]);
  await p.pass(times.open + times.working);
  assert.equal(p.card(), undefined);
  p.server.send(a, 'failed', { reason: 'A recipient was refused. No email was sent.' });
  p.seen();
  await settle();
  assert.equal(p.card(), 'Not sent\nA recipient was refused. No email was sent.');
  assert.equal(p.undo.get()?.title, 'Email 1');
  assert.equal(p.phase(), 'failed');
  p.undo.get()!.open!();
  assert.ok('entry' in p.opened[0] && p.opened[0].entry.approvalId === a.id);
  assert.deepEqual(p.heard, ['approve 1 shown empty', 'trouble']);
});

test('several at once are one request and one card', async () => {
  const rows = [item(1), item(2), later(3, at(26 * 3600_000))];
  const p = phone(rows);
  p.decide('approve', rows);
  assert.equal(p.card(), '3 approved');
  assert.equal(p.undo.get()?.title, undefined);
  assert.deepEqual(p.list(), []);
  await p.pass(times.open);
  assert.deepEqual(p.server.calls.map(call => call.path), ['/settings/approvals']);
  assert.deepEqual((p.server.calls[0].options!.body as { items: object[] }).items, rows.map(({ id, createdAt, revision }) => ({ id, mailboxId, createdAt, revision })));
  assert.equal(p.card(), '3 approved');
  p.server.send(rows[0], 'sent');
  p.seen();
  await settle();
  assert.equal(p.card(), '3 approved');
  p.server.send(rows[1], 'sent');
  p.seen();
  await settle();
  assert.equal(p.card(), '2 sent · 1 scheduled');
});

test('some of several didn’t go through: only those come back', async () => {
  const rows = [item(1), item(2), item(3)];
  const p = phone(rows);
  p.decide('approve', rows);
  p.server.attention = [rows[0], { ...rows[1], revision: 2 }, rows[2]];
  await p.pass(times.open);
  assert.deepEqual(p.list(), ['Email 2']);
  assert.equal(p.card(), '1 not approved\nChanged since you looked\n2 approved');
  p.undo.get()!.open!();
  assert.deepEqual(p.opened, [{ item: rows[1] }]);
});

test('why one of several didn’t go through is only in the answer about it: the card says it, and nobody asks again', async () => {
  const rows = [item(1), item(2), item(3)];
  const p = phone(rows);
  const { decide } = p.server;
  // In the account it still waits as it was.
  p.server.decide = (action, key) => {
    if (key.id !== rows[1].id) return decide(action, key);
    p.server.asked.push(action + ' Email 2');
    return 'mailbox';
  };
  p.decide('approve', rows);
  await p.pass(times.open);
  assert.deepEqual(p.server.asked, ['approve Email 1', 'approve Email 2', 'approve Email 3']);
  assert.deepEqual(p.list(), ['Email 2']);
  assert.equal(p.card(), '1 not approved\nInbox disconnected\n2 approved');
  await p.pass(60_000);
  assert.equal(p.server.asked.length, 3);
});

test('an answer about one of several that settles nothing is not the last word', async () => {
  const rows = [item(1), item(2)];
  const failing = phone(rows);
  const { decide } = failing.server;
  let first = true;
  failing.server.decide = (action, key) => {
    if (key.id !== rows[1].id || !first) return decide(action, key);
    first = false;
    return 'failed';
  };
  failing.decide('approve', rows);
  await failing.pass(times.open + 2000);
  assert.deepEqual(failing.server.asked, ['approve Email 1', 'approve Email 2']);
  assert.deepEqual([failing.list(), failing.heard], [[], ['approve 2 shown empty']]);
  // Handled already: by this person, with a first try that arrived late.
  const late = phone(rows);
  let tries = 0;
  late.server.before = path => {
    if (path !== '/settings/approvals' || ++tries > 2) return;
    if (tries === 1) throw new TypeError('Network request failed');
    rows.forEach(row => late.server.decide('approve', row));
  };
  late.decide('approve', rows);
  await late.pass(times.open + 2000);
  assert.equal(tries, 2);
  assert.deepEqual([late.list(), late.heard], [[], ['approve 2 shown empty']]);
});

test('a lost answer about several: what landed counts, and only the rest is asked again', async () => {
  const rows = [item(1), item(2), item(3)];
  const p = phone(rows);
  let first = true;
  p.server.before = path => {
    if (path !== '/settings/approvals' || !first) return;
    first = false;
    p.server.decide('approve', rows[0]);
    throw new TypeError('Network request failed');
  };
  p.decide('approve', rows);
  await p.pass(times.open + 2000);
  assert.deepEqual(p.server.asked, ['approve Email 1', 'approve Email 2', 'approve Email 3']);
  assert.deepEqual(p.list(), []);
  assert.deepEqual(p.heard, ['approve 3 shown empty']);
});

test('undo of several puts all of them back', () => {
  const rows = [item(1), item(2), item(3)];
  const p = phone(rows);
  p.decide('reject', [rows[0], rows[2]]);
  assert.equal(p.card(), '2 rejected');
  assert.deepEqual(p.list(), ['Email 2']);
  p.undo.undo(p.undo.get()!.id);
  assert.deepEqual(p.list(), ['Email 1', 'Email 2', 'Email 3']);
});

test('the email had already failed when a lost answer was looked up: one card, and no joy first', async () => {
  const a = item(1);
  const p = phone([a]);
  p.server.after = path => {
    if (path !== '/settings/approval') return;
    p.server.after = () => undefined;
    p.server.send(a, 'failed', { reason: 'A recipient was refused. No email was sent.' });
    throw new TypeError('Network request failed');
  };
  p.decide('approve', [a]);
  await p.pass(times.open + 2000);
  assert.equal(p.card(), 'Not sent\nA recipient was refused. No email was sent.');
  assert.deepEqual(p.heard, ['approve 1 empty', 'trouble']);
  // The approval counted, so it doesn't come back.
  assert.deepEqual(p.list(), []);
});

test('what the inbox itself showed ends an approval before the server is asked, and a rejection doesn’t wait for it', async () => {
  for (const [found, text] of [['gone', 'The email is no longer in the inbox'], ['blocked', 'The email changed in the inbox']] as const) {
    const a = item(1);
    const p = phone([a]);
    let answer!: (check: DraftCheck) => void;
    p.decide('approve', [a], { check: new Promise(resolve => { answer = resolve; }) });
    // Nobody waits for the inbox: the request has left, and the time to undo runs.
    assert.deepEqual(p.list(), []);
    await p.pass(times.open + 3000);
    assert.equal(p.card(), 'Approved');
    assert.deepEqual(p.server.calls, []);
    answer(found);
    await settle();
    assert.deepEqual(p.server.asked, []);
    assert.equal(p.card(), 'Couldn’t approve\n' + text);
    assert.deepEqual(p.list(), ['Email 1']);
    p.undo.get()!.open!();
    assert.deepEqual(p.opened, [{ item: a }]);
  }
  const [a, b, c, d] = [item(1), item(2), item(3), item(4)];
  const p = phone([a, b, c, d]);
  p.decide('approve', [a], { check: Promise.resolve('same') });
  // Without an answer the server decides. It compares again before it sends.
  p.decide('approve', [b], { check: Promise.reject(new Error('No answer')) });
  p.decide('approve', [c], { check: Promise.resolve('changed') });
  p.decide('reject', [d], { check: new Promise(() => {}) });
  await p.pass(times.open);
  assert.deepEqual(p.server.asked, ['approve Email 1', 'approve Email 2', 'approve Email 3', 'reject Email 4']);
});

test('what belongs to an approval happens after the yes, before the app may be stopped', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  const order: string[] = [];
  let finish!: () => void;
  p.decide('approve', [a], { then: () => { order.push('then ' + p.server.asked.length); return new Promise<Ended>(resolve => { finish = () => resolve({ message: 'Always allowed' }); }); } });
  let left = false;
  void p.undo.flush().then(() => { left = true; });
  await settle();
  assert.deepEqual(order, ['then 1']);
  assert.equal(left, false);
  finish();
  await settle();
  assert.equal(left, true);
  // Both are said on the one card.
  p.server.send(a, 'sent');
  p.seen();
  await settle();
  assert.equal(p.card(), 'Sent · Always allowed');
  // Never after a refusal.
  p.server.attention = [{ ...b, revision: 2 }];
  p.decide('approve', [b], { then: async () => { order.push('never'); return { message: 'Always allowed' }; } });
  await p.pass(times.open);
  assert.deepEqual(order, ['then 1']);
  // One that didn't work is said instead of "Sent". The approval still counts.
  const c = item(3);
  const q = phone([c]);
  const open = () => {};
  q.decide('approve', [c], { then: async () => ({ message: 'Couldn’t add it to Always allowed\nThe email was approved.', failed: true, open }) });
  await q.pass(times.open);
  assert.equal(q.card(), 'Couldn’t add it to Always allowed\nThe email was approved.');
  assert.equal(q.phase(), 'failed');
  assert.equal(q.undo.get()?.title, 'Email 3');
  assert.equal(q.undo.get()?.open, open);
  assert.deepEqual(q.list(), []);
});

test('what failed behind the app lock is opened from its card after it', async () => {
  const [a, b] = [item(1), item(2)];
  const p = phone([a, b]);
  p.server.before = path => { if (path === '/settings/approval') throw failure(409, 'changed'); };
  p.decide('approve', [a]);
  // The lock takes the screens away. After it there are new ones.
  p.detach();
  await p.pass(times.open);
  assert.equal(p.card(), 'Couldn’t approve\nChanged since you looked');
  const open = p.undo.get()!.open!;
  // Not from the lock itself.
  open();
  assert.deepEqual(p.opened, []);
  p.queue.attach({ owner: p.owner, open: target => { p.opened.push(target); }, refresh() {} });
  open();
  assert.deepEqual(p.opened, [{ item: a }]);
});

test('the pages of another workspace aren’t opened from its card', async () => {
  const a = item(1);
  const p = phone([a]);
  p.server.before = path => { if (path === '/settings/approval') throw failure(409, 'changed'); };
  p.decide('approve', [a]);
  p.detach();
  p.queue.attach({ owner: { ...p.owner, workspaceId: uuid(9) }, open: () => assert.fail('wrong workspace'), refresh: () => assert.fail('wrong workspace') });
  await p.pass(times.open);
  assert.equal(p.phase(), 'failed');
  assert.equal(p.undo.get()?.open, undefined);
});

test('an approval receipt is scoped, read-only and leaves Undo intact', async () => {
  const a = item(1), p = phone([a]);
  p.decide('approve', [a]);
  const card = p.undo.get()!;
  assert.equal(card.scope, JSON.stringify([me, workspaceId]));
  assert.equal(card.receipt!()[0].body, a.draft!.body);
  assert.equal(p.undo.undo(card.id), true);
  await p.pass(times.open);
  assert.deepEqual(p.server.calls, []);
  assert.deepEqual(p.list(), [a.subject]);
});

test('a disconnected approval returns to Attention and opens the failed item without dispatch', async () => {
  const a = item(1), p = phone([a], { disconnected: async () => true });
  p.decide('approve', [a], { live: true });
  await p.pass(0);
  assert.deepEqual(p.server.calls, []);
  assert.deepEqual(p.list(), [a.subject]);
  const card = p.undo.get()!;
  assert.equal(card.phase, 'failed');
  assert.equal(card.receipt, undefined);
  card.open!();
  assert.deepEqual(p.opened, [{ item: a }]);
});
