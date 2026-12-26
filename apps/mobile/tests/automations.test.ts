import assert from 'node:assert/strict';
import test from 'node:test';
import { hosted, NotOurs } from '../src/auth/accountTransport.ts';
import { parseAutomation, parseDetail, type Detail, type Item, type Run } from '../src/automations/contract.ts';
import { asSwitched, createAutomations, needsFix } from '../src/automations/store.ts';
import { createOutbox } from '../src/storage/outbox.ts';
import { createStore } from '../src/storage/store.ts';
import { beforeTurningOn, catchUp, checks, explain, explainCause, finds, groupRuns, itemState, remedy, rowLine, runTitle, stateDetail, then } from '../src/automations/words.ts';

const now = new Date(2026, 11, 22, 10, 30);
const at = (hour: number, day = 22) => new Date(2026, 11, day, hour).toISOString();
const run = (change: Partial<Run> = {}): Run => ({ id: 'r', at: at(9), completedAt: at(9), status: 'done', action: 'move', matched: 0, done: 0, queued: 0, failed: 0,
  cause: null, forwards: null, ...change });
const row = (change: Partial<Detail> = {}): Detail => ({
  id: 'a', name: 'Newsletters', action: 'move', state: 'on', failing: false, cause: null, failures: 0,
  mailbox: { id: 'm', email: 'box@example.org', name: null, state: 'ok', canReconnect: true },
  running: false, paused: null, waiting: 0, catchUp: 'missed', intervalMinutes: 60, nextCheckAt: null, lastCheckAt: at(10), stoppedAt: null, result: null,
  filter: [], targets: ['Reading'], withoutApproval: false, version: 'v1', ...change });
const broken = { ...row().mailbox, state: 'reconnect_required' as const };
const forwards = { waiting: 0, sending: 0, sent: 0, failed: 0, rejected: 0, expired: 0 };
const line = (change: Partial<Detail>) => rowLine(row(change), now).text;
// Node and the phone may put a narrow space before AM.
const plain = (text?: string) => text?.replace(/\s/g, ' ');

test('the line under a name is the last run that found mail, not the last check', () => {
  assert.match(line({ result: run({ done: 6 }) }), /^Moved 6 emails · 0?9:00/);
  assert.equal(line({ result: run({ action: 'label', done: 1, at: at(9, 21) }) }), 'Labeled 1 email · Yesterday');
  assert.match(line({ result: run({ action: 'mark_read', done: 4, failed: 1 }) }), /^Marked 4 as read, 1 failed · /);
  assert.match(line({ result: run({ action: 'draft_reply', done: 2 }) }), /^Drafted 2 replies · /);
  assert.equal(line({}), 'No matching emails lately');
  assert.equal(line({ lastCheckAt: null }), 'Waiting for its first check');
});

test('each state has its own line and only what a person must act on needs a fix', () => {
  const fix = (change: Partial<Detail>) => needsFix(row(change));
  const stopped = { state: 'stopped', cause: 'mailbox', failures: 5 } as const;
  assert.equal(line({ ...stopped, mailbox: broken }), 'Stopped · Inbox disconnected');
  assert.equal(line({ ...stopped }), 'Stopped · Inbox reconnected');
  assert.equal(line({ ...stopped, cause: 'plan' }), 'Stopped · Runs kept failing');
  assert.equal(line({ mailbox: broken }), 'Inbox disconnected');
  assert.equal(line({ state: 'off', lastCheckAt: at(9, 18) }), 'Off · Last checked Friday');
  assert.equal(line({ state: 'off', lastCheckAt: at(9, 8) }), 'Off · Last checked December 8');
  assert.equal(line({ state: 'off', lastCheckAt: null }), 'Off · Hasn’t checked yet');
  assert.equal(line({ failing: true, cause: 'folder', result: run({ done: 3 }) }), 'Last run failed · Folder not found');
  assert.equal(line({ failing: true, cause: 'unknown' }), 'Last run failed');
  assert.equal(line({ paused: { reason: 'plan', until: at(9, 23) } }), 'Paused by your plan until tomorrow');
  assert.equal(line({ paused: { reason: 'parked', until: null } }), 'Paused with its inbox');
  assert.match(line({ action: 'forward', waiting: 1, result: run({ queued: 1, forwards: { ...forwards, waiting: 1 } }) }), /^1 waiting for approval · 0?9:00/);
  assert.deepEqual([fix({ ...stopped }), fix({ mailbox: broken }), fix({ mailbox: { ...broken, state: 'unavailable' } })], [true, true, true]);
  assert.deepEqual([fix({}), fix({ state: 'off', mailbox: broken }), fix({ failing: true }), fix({ paused: { reason: 'plan', until: null } })],
    [false, false, false, false]);
});

test('the line follows the switch before the server has it', () => {
  const said = (change: Partial<Detail>, on?: boolean) => {
    const shown = asSwitched(row(change), on);
    return [rowLine(shown, now).text, plain(stateDetail(shown, now)), needsFix(shown)];
  };
  for (const lastCheckAt of [null, at(9, 18)]) {
    const [on, off] = [said({ state: 'on', lastCheckAt }), said({ state: 'off', lastCheckAt })];
    // It reads like one that was already on, or already off.
    assert.deepEqual(said({ state: 'off', lastCheckAt }, true), on);
    assert.deepEqual(said({ state: 'on', lastCheckAt }, false), off);
    assert.ok(on[0] !== off[0] && on[1] !== off[1]);
  }
  // Turned on again, one that stopped is no longer something to fix. A disconnected inbox still is.
  const stopped = { state: 'stopped', cause: 'plan', failures: 5 } as const;
  assert.deepEqual([said(stopped)[2], said(stopped, true)[2], said({ state: 'off', mailbox: broken }, true)[2]], [true, false, true]);
  // Where the switch already is, nothing changes: a stopped one stays stopped.
  const same = row(stopped);
  assert.deepEqual([asSwitched(same), asSwitched(same, false)], [same, same]);
});

test('a forward is only called sent when it was', () => {
  const title = (change: Partial<Run>) => runTitle(run({ action: 'forward', ...change }));
  assert.equal(title({ queued: 4, forwards: { ...forwards, waiting: 1, sent: 2, rejected: 1 } }), '1 waiting for approval, 2 sent, 1 rejected');
  assert.equal(title({ queued: 2 }), 'Found 2 emails');
  assert.equal(title({ done: 3 }), 'Found 3 emails');
  assert.equal(title({ status: 'failed', cause: 'search' }), 'Failed run');
  const item = { id: 'i', subject: null, sender: null, action: 'forward' as Item['action'], withoutApproval: false };
  assert.equal(itemState({ ...item, outcome: 'done', forward: null }).text, 'Result no longer known');
  assert.equal(itemState({ ...item, outcome: 'queued', forward: 'sent', withoutApproval: true }).text, 'Sent without asking');
  assert.equal(itemState({ ...item, action: 'move', outcome: 'done', forward: null }).text, 'Moved');
});

test('an old run is told by what it did, whatever the automation does now', () => {
  const sent = run({ action: 'forward', queued: 3, forwards: { ...forwards, sent: 3 } });
  const moved = run({ id: 'm', action: 'move', done: 3 });
  // Forward changed to move, and move changed to label or forward.
  assert.match(line({ action: 'move', result: sent }), /^3 sent · /);
  for (const action of ['label', 'forward'] as const) assert.match(line({ action, result: moved }), /^Moved 3 emails · /);
  assert.deepEqual(groupRuns([sent, moved], now).map(group => group.title), ['3 sent', 'Moved 3 emails']);
  // Nothing on record: say that mail was handled, and not how.
  assert.equal(runTitle(run({ action: null, done: 3 })), 'Handled 3 emails');
  assert.equal(runTitle(run({ action: null, queued: 3 })), 'Found 3 emails');
  assert.equal(runTitle(run({ action: null })), 'Nothing to do');
  const item = { id: 'i', subject: null, sender: null, outcome: 'done' as const, forward: null, withoutApproval: false };
  assert.equal(itemState({ ...item, action: null }).text, 'Done');
  assert.equal(itemState({ ...item, action: null, outcome: 'queued', forward: 'sent' }).text, 'Sent');
});

test('turning on a forward says where mail goes and whether anyone is asked', () => {
  const ask = (change: Partial<Detail>, onList = true) => beforeTurningOn(row({ state: 'off', catchUp: 'new', ...change }), onList);
  const forward = { action: 'forward', targets: ['a@example.org', 'b@example.org'] } as const;
  const change = { ...forward, targets: [...forward.targets] };
  assert.match(ask({ ...change, withoutApproval: true })!, /a@example\.org, b@example\.org right away, and nobody is asked.*Some can still wait for approval/);
  assert.match(ask(change)!, /a@example\.org, b@example\.org only after you approve/);
  assert.match(ask({ ...change, withoutApproval: null })!, /couldn’t check/);
  assert.match(ask({ ...change, catchUp: 'missed' })!, /approve each one\. Turning it on also handles/);
  // Its own page shows the address and the approval, but a forward nobody is asked about is always said.
  assert.equal(ask(change, false), null);
  assert.match(ask({ ...change, withoutApproval: true }, false)!, /nobody is asked/);
  assert.match(ask({ ...change, withoutApproval: null }, false)!, /couldn’t check/);
  assert.equal(ask({}), null);
  assert.match(ask({ catchUp: 'missed' })!, /^Turning it on also handles/);
});

test('the fix fits the cause', () => {
  const need = (change: Partial<Detail>) => remedy(row({ state: 'stopped', failures: 5, ...change }));
  assert.equal(need({ cause: 'mailbox', mailbox: broken }), 'reconnect');
  assert.equal(need({ cause: 'mailbox', mailbox: { ...broken, canReconnect: false } }), 'ask');
  assert.equal(need({ cause: 'folder', mailbox: broken }), 'reconnect');
  assert.equal(need({ cause: 'mailbox' }), 'reconnected');
  assert.equal(need({ cause: 'key_revoked' }), 'web');
  assert.equal(need({ cause: 'mailbox', mailbox: { ...broken, state: 'unavailable' } }), 'web');
  for (const cause of ['search', 'interrupted', 'unknown', null] as const) assert.equal(need({ cause }), 'none');
  // It never starts again by itself, so it never says it might. One that is still on can.
  for (const cause of ['search', 'interrupted'] as const) {
    assert.match(explain(row({ state: 'stopped', cause })), /Turn it on to try again\.$/);
    assert.match(explainCause(cause, 'box@example.org'), /This can clear up by itself\.$/);
  }
  assert.equal(explain(row({ state: 'stopped', failures: 5, cause: 'mailbox', mailbox: broken })), '5 runs in a row failed. box@example.org is disconnected.');
  const notes = (['missed', 'all', 'new'] as const).map(value => catchUp(row({ catchUp: value })));
  assert.equal(new Set(notes).size, 3);
  assert.match(notes[0], /while it was off/);
});

test('details are read back in full, and an unknown condition is admitted', () => {
  assert.equal(finds([{ field: 'subject', value: 'receipt' }, { field: 'has_attachment', value: true }]), '“receipt” in the subject\nWith an attachment');
  assert.match(finds([{ field: 'from', value: 'a@example.org' }, { field: 'new_field', value: 'x' }]), /a@example.org\nSee the web/);
  assert.equal(then(row({ action: 'forward', targets: ['a@example.org', 'b@example.org'] })), 'Forward to a@example.org, b@example.org');
  assert.deepEqual([15, 60, 180, 1440].map(checks), ['Every 15 minutes', 'Every hour', 'Every 3 hours', 'Once a day']);
  assert.match(plain(stateDetail(row({ nextCheckAt: at(11) }), now))!, /^Next check: today, 11:00/);
  assert.equal(stateDetail(row(), now), 'Checking soon');
});

test('failures in a row on one day are one line, and nothing else is merged', () => {
  const failed = (id: string, hour: number, day = 22, cause: Run['cause'] = 'mailbox') => run({ id, at: at(hour, day), status: 'failed', cause });
  const groups = groupRuns([failed('5', 6), failed('4', 5), failed('3', 2), failed('2', 20, 21), run({ id: '1', at: at(15, 21), done: 3 }),
    failed('0', 14, 21), failed('x', 13, 21, 'folder')], now);
  assert.deepEqual(groups.map(group => [group.id, group.title]),
    [['5', '3 failed runs'], ['2', 'Failed run'], ['1', 'Moved 3 emails'], ['0', 'Failed run'], ['x', 'Failed run']]);
  assert.match(plain(groups[0].time)!, /^Today, 0?2:00.* to 0?6:00/);
});

test('an unreadable reply is refused, while a new kind or cause is still listed', () => {
  for (const change of [{ state: 'maybe' }, { waiting: -1 }, { mailbox: null }, { nextCheckAt: 'soon' }, { id: '' }, { version: undefined }, { targets: null }])
    assert.throws(() => parseAutomation({ ...row(), ...change }));
  const later = parseAutomation({ ...row(), action: 'archive', cause: 'moonphase' });
  assert.deepEqual([later.action, later.cause], ['unknown', 'unknown']);
  assert.equal(parseAutomation({ ...row(), result: { ...run(), action: undefined } }).result?.action, null);
  assert.throws(() => parseDetail({ ...row(), filter: 'x' }));
});

type Call = { path: string; method: string; enabled?: boolean; body?: unknown; answer(value: object): void; fail(why?: number | Error): void };
function server(rows = [row()], again = 0, shelf = createStore().shelf('casey', 'w')) {
  const calls: Call[] = [];
  const timers = new Map<number, () => void>();
  let timer = 0;
  const outbox = createOutbox(shelf, { clock: { set: run => { timers.set(++timer, run); return timer; }, clear: id => { timers.delete(id as number); } } });
  const store = createAutomations((path, options) => new Promise((resolve, reject) => {
    calls.push({ path, method: options?.method ?? 'GET', body: options?.body, enabled: (options?.body as { enabled: boolean } | undefined)?.enabled,
      answer: value => resolve({ workspaceId: 'w', canManage: true, ...value }), fail: why => reject(why instanceof Error ? why : Object.assign(new Error('Request failed'), { status: why })) });
  }), 'w', { kept: shelf, outbox, again });
  store.start();
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
  const next = async () => { await flush(); const call = calls.shift(); assert.ok(call, 'a request'); return call; };
  return { store, calls, flush, next, shelf, outbox,
    /** The next moment a change is tried again. */
    async tick() { await flush(); for (const [id, run] of [...timers]) { timers.delete(id); run(); } await flush(); },
    async ready() {
      const done = store.refresh();
      (await next()).answer({ automations: rows });
      await done;
    } };
}
const listed = (s: ReturnType<typeof server>) => s.store.get().automations?.[0]?.state;

test('a switch moves at once, then shows what the server answered', async () => {
  const s = server();
  await s.ready();
  s.store.turn('a', false);
  assert.equal(s.store.get().pending.a, false);
  assert.equal(listed(s), 'on');
  const call = await s.next();
  assert.deepEqual([call.method, call.path, call.enabled], ['PATCH', '/automations/a', false]);
  call.answer({ outcome: 'saved', automation: row({ state: 'off' }) });
  await s.flush();
  assert.deepEqual([listed(s), s.store.get().pending.a, s.store.get().problem], ['off', undefined, undefined]);
});

test('quick double taps send one change at a time and end where the last tap was', async () => {
  const s = server();
  await s.ready();
  s.store.turn('a', false);
  const first = await s.next();
  s.store.turn('a', true);
  s.store.turn('a', false);
  s.store.turn('a', true);
  await s.flush();
  assert.equal(s.calls.length, 0);
  assert.equal(s.store.get().pending.a, true);
  first.answer({ outcome: 'saved', automation: row({ state: 'off' }) });
  const second = await s.next();
  assert.equal(second.enabled, true);
  second.answer({ outcome: 'saved', automation: row() });
  await s.flush();
  assert.deepEqual([listed(s), s.calls.length, s.store.get().pending.a], ['on', 0, undefined]);
  // Back to the first goal before its answer: no second change is needed.
  s.store.turn('a', false);
  const only = await s.next();
  s.store.turn('a', true);
  s.store.turn('a', false);
  only.answer({ outcome: 'saved', automation: row({ state: 'off' }) });
  await s.flush();
  assert.deepEqual([listed(s), s.calls.length, s.store.get().pending.a], ['off', 0, undefined]);
});

test('turning on sends the version that was on screen, and turning off needs none', async () => {
  const s = server([row({ state: 'off' })]);
  await s.ready();
  // The question was open while a refresh brought an edited automation.
  const shown = s.store.known('a')!.version;
  const reading = s.store.refresh();
  (await s.next()).answer({ automations: [row({ state: 'off', version: 'v2' })] });
  await reading;
  s.store.turn('a', true, shown);
  const call = await s.next();
  assert.deepEqual(call.body, { enabled: true, version: 'v1', workspaceId: 'w' });
  call.answer({ outcome: 'changed', automation: row({ state: 'off', version: 'v2' }) });
  await s.flush();
  assert.deepEqual([listed(s), s.store.get().problem?.kind, s.store.known('a')?.version], ['off', 'changed', 'v2']);
  s.store.turn('a', true);
  const second = await s.next();
  assert.deepEqual(second.body, { enabled: true, version: 'v2', workspaceId: 'w' });
  // Off and on again before the answer: the last tap's version goes with it.
  s.store.turn('a', false);
  second.answer({ outcome: 'saved', automation: row({ version: 'v2' }) });
  const off = await s.next();
  assert.deepEqual(off.body, { enabled: false, workspaceId: 'w' });
  off.answer({ outcome: 'saved', automation: row({ state: 'off', version: 'v2' }) });
  await s.flush();
  assert.equal(listed(s), 'off');
});

test('a refused change goes back to the stored state and says why', async () => {
  const s = server([row({ state: 'off' })]);
  await s.ready();
  for (const kind of ['running', 'key_missing_scope', 'invalid', 'changed'] as const) {
    s.store.turn('a', true);
    (await s.next()).answer({ outcome: kind, automation: row({ state: 'off' }) });
    await s.flush();
    assert.deepEqual([listed(s), s.store.get().pending.a, s.store.get().problem?.kind], ['off', undefined, kind]);
  }
  s.store.turn('a', true);
  (await s.next()).answer({ outcome: 'gone', automation: null });
  await s.flush();
  assert.deepEqual([s.store.get().automations, s.store.get().opened.a, s.store.get().problem?.kind], [[], 'gone', 'gone']);
});

test('without an answer the switch stays where it was put and the change goes again', async () => {
  const s = server();
  await s.ready();
  s.store.turn('a', false);
  (await s.next()).fail();
  await s.tick();
  (await s.next()).fail();
  await s.flush();
  assert.deepEqual([listed(s), s.store.get().pending.a, s.store.get().problem], ['on', false, undefined]);
  // The first one had arrived, and only its answer was lost.
  await s.tick();
  (await s.next()).answer({ outcome: 'saved', automation: row({ state: 'off' }) });
  await s.flush();
  assert.deepEqual([listed(s), s.store.get().pending.a, s.calls.length], ['off', undefined, 0]);
});

test('switched back after a lost answer: only the last tap is asked for, and the server ends there', async () => {
  for (const on of [true, false]) for (const arrived of [true, false]) {
    const at = (on: boolean) => row({ state: on ? 'on' : 'off' });
    /** What it is on the server. */
    let truth = !on;
    const s = server([at(!on)]);
    const answer = (call: Call) => { truth = call.enabled!; call.answer({ outcome: 'saved', automation: at(truth) }); };
    await s.ready();
    s.store.turn('a', on);
    const first = await s.next();
    if (arrived) truth = on;
    first.fail();
    await s.flush();
    s.store.turn('a', !on);
    const second = await s.next();
    // Never the tap before it: an automation that is on starts at once.
    assert.equal(second.enabled, !on);
    // And once more while that is on its way.
    s.store.turn('a', on);
    s.store.turn('a', !on);
    answer(second);
    await s.flush();
    assert.deepEqual([truth, s.store.get().automations?.[0].state === 'on', s.store.get().pending.a, s.store.get().problem, s.calls.length],
      [!on, !on, undefined, undefined, 0]);
    // Lost, switched back, lost again, and switched once more, also by an app that was closed in between.
    s.store.turn('a', on);
    (await s.next()).fail();
    await s.flush();
    s.store.turn('a', !on);
    (await s.next()).fail();
    await s.flush();
    s.store.stop();
    s.shelf.set('typed/outbox', JSON.parse(JSON.stringify(s.shelf.get('typed/outbox'))));
    const later = server([at(truth)], 0, s.shelf);
    later.store.turn('a', on);
    const last = await later.next();
    assert.deepEqual([last.enabled, last.body], [!on, on ? { enabled: false, workspaceId: 'w' } : { enabled: true, version: 'v1', workspaceId: 'w' }]);
    last.fail();
    await later.tick();
    const end = await later.next();
    assert.equal(end.enabled, on);
    answer(end);
    await later.flush();
    assert.deepEqual([truth, later.store.get().pending.a, later.store.get().problem, later.calls.length], [on, undefined, undefined, 0]);
  }
});

test('switched twice before anybody was asked: nothing has changed, so nothing is asked', async () => {
  const s = server([row(), row({ id: 'b' })]);
  await s.ready();
  s.store.turn('a', false);
  const first = await s.next();
  s.store.turn('b', false);
  s.store.turn('b', true);
  first.answer({ outcome: 'saved', automation: row({ state: 'off' }) });
  await s.flush();
  assert.deepEqual([s.calls.length, s.store.get().pending, s.outbox.snapshot()], [0, {}, []]);
});

test('an answer that decides nothing is checked with the server, never assumed', async () => {
  const s = server();
  await s.ready();
  // Not allowed: asking again doesn’t help.
  s.store.turn('a', false);
  (await s.next()).fail(403);
  const check = await s.next();
  assert.equal(check.path, '/automations');
  check.answer({ automations: [row({ state: 'off' })] });
  await s.flush();
  assert.deepEqual([listed(s), s.store.get().problem?.kind, s.store.get().pending.a], ['off', 'failed', undefined]);
  // A server in trouble gets a little time, and so does whoever answers in its place.
  for (const why of [503, 408, 429, new NotOurs('Request failed')]) {
    s.store.turn('a', true);
    for (let i = 0; i < 7; i++) {
      (await s.next()).fail(why);
      await s.flush();
      assert.deepEqual([s.store.get().problem, s.store.get().pending.a], [undefined, true]);
      await s.tick();
    }
    (await s.next()).fail(why);
    (await s.next()).answer({ automations: [row({ state: 'off' })] });
    await s.flush();
    assert.deepEqual([listed(s), s.store.get().problem?.kind, s.store.get().pending.a], ['off', 'failed', undefined]);
  }
});

test('the app opens with the automations it had, and brings a switch from before to the server', async () => {
  const first = server();
  await first.ready();
  const opening = first.store.open('a');
  (await first.next()).answer({ automation: row(), runs: [run()], next: at(8) });
  await opening;
  first.store.turn('a', false);
  (await first.next()).fail();
  await first.flush();
  first.store.stop();
  // What is on the phone is text.
  const kept = Object.fromEntries(['copy/automations', 'typed/outbox'].map(key => [key, JSON.parse(JSON.stringify(first.shelf.get(key)))]));
  const phone = (values: Record<string, unknown>) => {
    const shelf = createStore().shelf('casey', 'w');
    Object.entries(values).forEach(([key, value]) => shelf.set(key, value));
    return shelf;
  };
  const again = server([row()], 0, phone(kept));
  const { automations, opened, canManage, pending, stale } = again.store.get();
  assert.deepEqual([automations, canManage, pending, stale], [[row()].map(({ filter, ...rest }) => rest), true, { a: false }, false]);
  assert.ok(typeof opened.a === 'object');
  assert.deepEqual([opened.a.runs, opened.a.next, opened.a.automation], [[run()], at(8), row()]);
  const call = await again.next();
  assert.deepEqual([call.method, call.enabled], ['PATCH', false]);
  call.answer({ outcome: 'saved', automation: row({ state: 'off' }) });
  await again.flush();
  assert.deepEqual([listed(again), again.store.get().pending], ['off', {}]);

  // From another version of the app, or never there: the first read shows it.
  for (const broken of [undefined, 'text', { automations: [{ id: 'a' }], opened: {} }, { automations: [row()], opened: { a: 7 } }]) {
    const { automations, opened } = server([], 0, phone({ 'copy/automations': broken })).store.get();
    assert.deepEqual([automations, opened], [undefined, {}]);
  }
});

test('a list read that overlaps a change is read again instead of undoing it', async () => {
  const s = server();
  await s.ready();
  const reading = s.store.refresh();
  const old = await s.next();
  s.store.turn('a', false);
  const change = await s.next();
  old.answer({ automations: [row()] });
  await s.flush();
  assert.equal(s.calls.length, 0);
  change.answer({ outcome: 'saved', automation: row({ state: 'off' }) });
  await s.flush();
  assert.equal(listed(s), 'off');
  (await s.next()).answer({ automations: [row({ state: 'off', name: 'Renamed' })] });
  await reading;
  assert.deepEqual([listed(s), s.store.get().automations?.[0].name], ['off', 'Renamed']);
});

test('two switches move at once and go to the server in the order they were tapped', async () => {
  const s = server([row(), row({ id: 'b' })]);
  await s.ready();
  s.store.turn('a', false);
  s.store.turn('b', false);
  assert.deepEqual(s.store.get().pending, { a: false, b: false });
  const a = await s.next();
  assert.deepEqual([a.path, s.calls.length], ['/automations/a', 0]);
  a.answer({ outcome: 'changed', automation: row({ failing: true }) });
  const b = await s.next();
  assert.equal(b.path, '/automations/b');
  b.answer({ outcome: 'saved', automation: row({ id: 'b', state: 'off' }) });
  await s.flush();
  assert.deepEqual(s.store.get().automations?.map(item => item.state), ['on', 'off']);
});

test('a reader without the role cannot send a change', async () => {
  const s = server();
  const done = s.store.refresh();
  (await s.next()).answer({ automations: [row()], canManage: false });
  await done;
  s.store.turn('a', false);
  await s.flush();
  assert.deepEqual([s.calls.length, s.store.get().pending.a], [0, undefined]);
});

test('after a lost connection the list and the open page catch up by themselves', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = server([row()], 5000);
  const runs = { runs: [], next: null };
  await s.ready();
  const page = s.store.open('a');
  (await s.next()).answer({ automation: row(), ...runs });
  await page;
  const lost = [s.store.refresh(), s.store.open('a')];
  (await s.next()).fail();
  (await s.next()).fail();
  await Promise.all(lost);
  assert.equal(s.store.get().stale, true);
  t.mock.timers.tick(4999);
  await s.flush();
  assert.equal(s.calls.length, 0);
  t.mock.timers.tick(1);
  // Still offline: the next try waits longer, and there is only one at a time.
  (await s.next()).fail();
  (await s.next()).fail();
  await s.flush();
  t.mock.timers.tick(5000);
  await s.flush();
  assert.equal(s.calls.length, 0);
  t.mock.timers.tick(5000);
  const detail = await s.next();
  const list = await s.next();
  assert.deepEqual([detail.path, list.path], ['/automations/a', '/automations']);
  list.answer({ automations: [row()] });
  await s.flush();
  assert.equal(s.store.get().stale, true);
  detail.answer({ automation: row(), ...runs });
  await s.flush();
  assert.equal(s.store.get().stale, false);
  t.mock.timers.tick(60000);
  await s.flush();
  assert.equal(s.calls.length, 0);
  s.store.stop();
});

test('a page that opens does not hide that the list could not be read', async () => {
  const s = server();
  await s.ready();
  const lost = s.store.refresh();
  (await s.next()).fail();
  await lost;
  const opening = s.store.open('a');
  (await s.next()).answer({ automation: row(), runs: [], next: null });
  await opening;
  const { opened, stale } = s.store.get();
  assert.equal(stale, true);
  // The page itself is up to date.
  assert.ok(typeof opened.a === 'object' && !opened.a.stale);
  await s.ready();
  assert.equal(s.store.get().stale, false);
});

test('offline keeps the last list and marks it, and a first failure is not an empty list', async () => {
  const s = server();
  const first = s.store.refresh();
  (await s.next()).fail();
  await first;
  assert.deepEqual([s.store.get().automations, s.store.get().stale], [undefined, true]);
  await s.ready();
  const later = s.store.refresh();
  (await s.next()).fail();
  await later;
  assert.deepEqual([listed(s), s.store.get().stale], ['on', true]);
  // Another workspace's reply is never shown.
  const moved = s.store.refresh();
  (await s.next()).answer({ automations: [], workspaceId: 'other' });
  await moved;
  assert.equal(listed(s), 'on');
});

test('an open page follows the list, pages its history once, and closes when deleted', async () => {
  const s = server();
  await s.ready();
  const opening = s.store.open('a');
  (await s.next()).answer({ automation: row(), runs: [run({ id: '3' }), run({ id: '2' })], next: at(8) });
  await opening;
  const page = () => { const value = s.store.get().opened.a; assert.ok(value && typeof value === 'object'); return value; };
  const more = s.store.more('a');
  void s.store.more('a');
  const older = await s.next();
  assert.equal(older.path, '/automations/a/runs?before=' + encodeURIComponent(at(8)));
  assert.equal(s.calls.length, 0);
  older.answer({ runs: [run({ id: '2' }), run({ id: '1' })], next: null });
  await more;
  assert.deepEqual([page().runs.map(item => item.id), page().next], [['3', '2', '1'], null]);
  const elsewhere = s.store.refresh();
  (await s.next()).answer({ automations: [row({ state: 'stopped', name: 'Renamed' })] });
  await elsewhere;
  assert.deepEqual([page().automation.state, page().automation.name, page().automation.targets], ['stopped', 'Renamed', ['Reading']]);
  const deleted = s.store.refresh();
  (await s.next()).answer({ automations: [] });
  await deleted;
  assert.equal(s.store.get().opened.a, 'gone');
});

test('the account transport reaches only the automation reads and the one switch', async () => {
  const uuid = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const sent: string[] = [];
  const headers = { 'x-mcpemails-mobile': 'settings-v1', 'content-type': 'application/json' };
  const transport = (async (input: string, options: { method?: string }) => {
    const probe = !options.method;
    if (!probe) sent.push(options.method + ' ' + input.split('/api/mobile')[1]);
    const response = Response.json({ user: { id: 'me' } }, { status: probe ? 401 : 200, headers });
    Object.defineProperty(response, 'url', { value: input });
    return response;
  }) as unknown as typeof fetch;
  const go = (path: string, method: 'GET' | 'PATCH' | 'POST' | 'DELETE' = 'GET') =>
    hosted(transport, 'me', 'test-token', () => true, path, { method, body: {} });
  const allowed: [string, ('GET' | 'PATCH')?][] = [['/automations'], ['/automations/' + uuid], ['/automations/' + uuid, 'PATCH'],
    ['/automations/' + uuid + '/runs?before=' + encodeURIComponent('2026-12-22T09:00:00.123456+00:00')], ['/automations/' + uuid + '/runs/' + uuid]];
  for (const [path, method] of allowed) await go(path, method);
  assert.equal(sent.length, allowed.length);
  for (const [path, method] of [['/automations', 'POST'], ['/automations', 'PATCH'], ['/automations/' + uuid, 'DELETE'], ['/automations/../settings'],
    ['/automations/' + uuid + '/runs', 'PATCH'], ['/automations/' + uuid + '/runs?before=x&run_id=' + uuid], ['/automations/' + uuid + '\n']] as const)
    await assert.rejects(go(path, method));
  assert.equal(sent.length, allowed.length);
});

test('a switch the server turns down says so, and never waits for a connection', async () => {
  let status = 404;
  let ours = true;
  const transport = (async (input: string, options: { method?: string }) => {
    const response = Response.json({}, { status: options.method ? status : 401, headers: ours || !options.method ? { 'x-mcpemails-mobile': 'settings-v1' } : {} });
    Object.defineProperty(response, 'url', { value: input });
    return response;
  }) as unknown as typeof fetch;
  const go = (method: 'GET' | 'PATCH') => hosted(transport, 'me', 'test-token', () => true, '/automations/11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { method, body: {} });
  for (status of [400, 403, 404, 409, 429, 503]) await assert.rejects(go('PATCH'), { status });
  // A page is read again without anybody asking why it failed.
  await assert.rejects(go('GET'), error => error instanceof Error && !('status' in error));
  ours = false;
  for (status of [200, 404, 502]) await assert.rejects(go('PATCH'), NotOurs);
});
