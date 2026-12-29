import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUndo, times, type Ended } from '../src/ui/undo.ts';

function manual() {
  let now = 0;
  let list: { at: number; run: () => void }[] = [];
  return {
    set(run: () => void, ms: number) { const timer = { at: now + ms, run }; list.push(timer); return timer; },
    clear(timer: unknown) { list = list.filter(item => item !== timer); },
    now: () => now,
    pass(ms: number) {
      now += ms;
      for (let next = list.find(item => item.at <= now); next; next = list.find(item => item.at <= now)) {
        list = list.filter(item => item !== next);
        next.run();
      }
    },
  };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function setup() {
  const clock = manual();
  const queue = createUndo(clock);
  const calls: string[] = [];
  function offer(name: string, ended: Ended | void | Promise<Ended | void> = { message: 'Sent' }) {
    return queue.offer({
      title: name, message: 'Approved', undo: () => calls.push('undo ' + name),
      commit: async say => { calls.push('commit ' + name); say('Sending…'); return ended; },
    });
  }
  return { clock, queue, calls, offer };
}

test('nothing reaches the server while it can be undone, and then exactly once', async () => {
  const { clock, queue, calls, offer } = setup();
  offer('a');
  assert.deepEqual(queue.get(), { id: 1, title: 'a', message: 'Approved', phase: 'open', open: undefined });
  clock.pass(times.open - 1);
  await settle();
  assert.deepEqual(calls, []);
  clock.pass(1);
  assert.equal(queue.get()?.phase, 'working');
  await settle();
  assert.deepEqual(calls, ['commit a']);
  assert.equal(queue.get()?.phase, 'done');
  assert.equal(queue.get()?.message, 'Sent');
  clock.pass(times.done);
  assert.equal(queue.get(), undefined);
  assert.equal(queue.busy(), false);
});

test('the draft ring follows the actual undo window across views, accessibility settings and holds', async () => {
  const { clock, queue } = setup();
  clock.pass(123);
  queue.setReading(20000);
  const id = queue.offer({ draftSend: true, scope: 'studio', message: 'Sending…', undo() {}, commit: async () => ({ message: 'Sent', sent: true }) });
  const window = queue.get()!.draftSend;
  assert.deepEqual(window, { startedAt: 123, duration: 20000 });
  assert.equal(queue.receiptStatus(id, 'other'), undefined);
  clock.pass(19999);
  assert.equal(queue.receiptStatus(id, 'studio')?.draftSend, window);
  queue.hold(id, true);
  clock.pass(100);
  assert.equal(queue.get()!.phase, 'open');
  queue.hold(id, false);
  assert.equal(queue.get()!.phase, 'working');
  await settle();
  assert.deepEqual(queue.receiptStatus(id, 'studio'), { phase: 'done', message: 'Sent', draftSend: window });
});

test('undo puts it back and the server never hears of it', async () => {
  const { clock, queue, calls, offer } = setup();
  const id = offer('a');
  assert.equal(queue.undo(id), true);
  assert.equal(queue.undo(id), false);
  clock.pass(60000);
  await queue.flush();
  assert.deepEqual(calls, ['undo a']);
  assert.equal(queue.get(), undefined);
});

test('undo is too late once the server has been told', async () => {
  const { clock, queue, calls, offer } = setup();
  const id = offer('a', new Promise(() => {}));
  clock.pass(times.open);
  assert.equal(queue.undo(id), false);
  await settle();
  assert.deepEqual(calls, ['commit a']);
});

test('several in a row: each new one settles the one before, and only the newest can be undone', async () => {
  const { queue, calls, offer } = setup();
  const first = offer('a');
  const second = offer('b');
  const third = offer('c');
  await settle();
  assert.deepEqual(calls, ['commit a', 'commit b']);
  assert.equal(queue.undo(first), false);
  assert.equal(queue.undo(second), false);
  assert.equal(queue.get()?.title, 'c');
  assert.equal(queue.undo(third), true);
  assert.deepEqual(calls, ['commit a', 'commit b', 'undo c']);
  // The first two went through. Nobody asked to hear it again.
  assert.equal(queue.get(), undefined);
});

test('a failure of an earlier one is said after the newest, and stays', async () => {
  const { clock, queue, offer } = setup();
  offer('a', { message: 'Couldn’t approve', failed: true });
  offer('b');
  await settle();
  assert.equal(queue.get()?.title, 'b');
  clock.pass(times.open);
  await settle();
  assert.equal(queue.get()?.title, 'a');
  assert.equal(queue.get()?.phase, 'failed');
  clock.pass(600000);
  assert.equal(queue.get()?.phase, 'failed');
  queue.dismiss(queue.get()!.id);
  assert.equal(queue.get(), undefined);
});

test('leaving the app settles it at once and waits for the answer', async () => {
  const { queue, calls, offer } = setup();
  let answer!: (ended: Ended) => void;
  offer('a', new Promise<Ended>(resolve => { answer = resolve; }));
  let left = false;
  const leaving = queue.flush().then(() => { left = true; });
  await settle();
  assert.deepEqual(calls, ['commit a']);
  assert.equal(left, false);
  assert.equal(queue.busy(), true);
  answer({ message: 'Sent' });
  await leaving;
  assert.equal(left, true);
  await queue.flush();
  assert.deepEqual(calls, ['commit a']);
});

test('the time does not run out under a finger', async () => {
  const { clock, queue, calls, offer } = setup();
  const id = offer('a');
  queue.hold(id, true);
  clock.pass(times.open * 3);
  assert.equal(queue.get()?.phase, 'open');
  assert.equal(queue.undo(id), true);
  const other = offer('b');
  queue.hold(other, true);
  clock.pass(times.open);
  queue.hold(other, false);
  await settle();
  assert.deepEqual(calls, ['undo a', 'commit b']);
});

test('swiping the card away settles it without another word, unless it fails', async () => {
  const { queue, calls, offer } = setup();
  queue.dismiss(offer('a'));
  assert.equal(queue.get(), undefined);
  await settle();
  assert.deepEqual(calls, ['commit a']);
  assert.equal(queue.get(), undefined);
  queue.dismiss(offer('b', { message: 'Couldn’t approve', failed: true }));
  await settle();
  assert.equal(queue.get()?.message, 'Couldn’t approve');
});

test('what ended without a card is said without an Undo, after what can still be undone', async () => {
  const { clock, queue, offer } = setup();
  const id = queue.tell({ message: 'Assistant connected' });
  assert.deepEqual(queue.get(), { id, title: undefined, message: 'Assistant connected', phase: 'done', open: undefined });
  assert.equal(queue.undo(id), false);
  assert.equal(queue.busy(), false);
  offer('a');
  const open = () => {};
  queue.tell({ title: 'b', message: 'Not saved', failed: true, open });
  assert.equal(queue.get()?.title, 'a');
  clock.pass(times.open);
  await settle();
  assert.deepEqual([queue.get()?.title, queue.get()?.phase, queue.get()?.open], ['b', 'failed', open]);
  clock.pass(600000);
  assert.equal(queue.get()?.phase, 'failed');
  // The caller hears whether it was still there.
  assert.equal(queue.dismiss(queue.get()!.id), true);
  assert.equal(queue.dismiss(id), false);
  assert.equal(queue.get(), undefined);
});

test('a finger also keeps a card that can no longer be undone', async () => {
  const { clock, queue, offer } = setup();
  let answer!: (ended: Ended) => void;
  const id = offer('a', new Promise<Ended>(resolve => { answer = resolve; }));
  clock.pass(times.open);
  await settle();
  queue.hold(id, true);
  clock.pass(times.working * 2);
  assert.equal(queue.get()?.message, 'Sending…');
  answer({ message: 'Sent' });
  await settle();
  clock.pass(times.done * 2);
  assert.equal(queue.get()?.message, 'Sent');
  queue.hold(id, false);
  assert.equal(queue.get(), undefined);
});

test('what waited behind a card is said once that one was undone', () => {
  const { clock, queue, offer } = setup();
  const failed = queue.tell({ title: 'a', message: 'Not sent', failed: true });
  assert.deepEqual([queue.get()?.phase, queue.busy(), queue.undo(failed)], ['failed', false, false]);
  offer('b');
  assert.equal(queue.get()?.title, 'b');
  assert.equal(queue.undo(queue.get()!.id), true);
  assert.equal(queue.get()?.title, 'a');
  assert.equal(queue.dismiss(failed), true);
  queue.tell({ title: 'c', message: 'Sent' });
  assert.equal(queue.get()?.phase, 'done');
  clock.pass(times.done);
  assert.equal(queue.get(), undefined);
});

test('what was told under another card has its whole time once somebody can see it', async () => {
  const { clock, queue, offer } = setup();
  offer('a');
  const told = queue.tell({ message: 'Assistant connected' });
  clock.pass(times.open - 1);
  assert.equal(queue.get()?.title, 'a');
  // Something else is done. What came of the first is old news then, but this one nobody has seen.
  queue.undo(offer('b'));
  await settle();
  assert.equal(queue.get()?.id, told);
  clock.pass(times.done - 1);
  assert.equal(queue.get()?.id, told);
  clock.pass(1);
  assert.equal(queue.get(), undefined);
  // Under what didn't work as well, and that stays until somebody has read it.
  const failed = queue.tell({ message: 'Not sent', failed: true });
  const later = queue.tell({ message: 'Assistant connected' });
  clock.pass(600000);
  queue.dismiss(failed);
  assert.equal(queue.get()?.id, later);
  // Once it was there, it leaves with the next thing that is done.
  queue.undo(offer('c'));
  assert.equal(queue.get(), undefined);
});

test('a screen hears of every change, for as long as it listens', async () => {
  const { clock, queue, offer } = setup();
  let screen = queue.get();
  const leave = queue.subscribe(() => { screen = queue.get(); });
  const shows = () => screen && screen.phase + ' ' + screen.message;
  let answer!: (ended: Ended) => void;
  offer('a', new Promise<Ended>(resolve => { answer = resolve; }));
  assert.equal(shows(), 'open Approved');
  clock.pass(times.open);
  assert.equal(shows(), 'working Approved');
  await settle();
  assert.equal(shows(), 'working Sending…');
  answer({ message: 'Sent' });
  await settle();
  assert.equal(shows(), 'done Sent');
  clock.pass(times.done);
  assert.equal(shows(), undefined);
  queue.undo(offer('b'));
  assert.equal(shows(), undefined);
  const failed = queue.tell({ message: 'Not sent', failed: true });
  assert.equal(shows(), 'failed Not sent');
  queue.dismiss(failed);
  assert.equal(shows(), undefined);
  queue.tell({ message: 'Not saved', failed: true, about: 'settings' });
  queue.again('settings');
  assert.equal(shows(), undefined);
  offer('c', new Promise(() => {}));
  void queue.flush();
  assert.equal(shows(), 'working Approved');
  queue.clear();
  assert.equal(shows(), undefined);
  leave();
  offer('d');
  assert.equal(shows(), undefined);
});

test('a slow answer lets the card go. A late failure brings it back', async () => {
  const { clock, queue, offer } = setup();
  let answer!: (ended: Ended) => void;
  offer('a', new Promise<Ended>(resolve => { answer = resolve; }));
  clock.pass(times.open);
  await settle();
  assert.equal(queue.get()?.message, 'Sending…');
  clock.pass(times.working);
  assert.equal(queue.get(), undefined);
  assert.equal(queue.busy(), true);
  answer({ message: 'Not sent', failed: true });
  await settle();
  assert.equal(queue.get()?.message, 'Not sent');
});

test('a screen reader gets more time', async () => {
  const { clock, queue, calls, offer } = setup();
  queue.setReading(true);
  offer('a');
  clock.pass(times.open * 2);
  assert.equal(queue.get()?.phase, 'open');
  clock.pass(times.open);
  await settle();
  assert.deepEqual(calls, ['commit a']);
});

test('one that throws leaves without a claim', async () => {
  const { clock, queue } = setup();
  queue.offer({ message: 'Approved', undo: () => {}, commit: async () => { throw new Error('gone'); } });
  clock.pass(times.open);
  await settle();
  assert.equal(queue.get(), undefined);
  assert.equal(queue.busy(), false);
});

test('the same card keeps its identity, so nothing draws it again', () => {
  const { queue, offer } = setup();
  const id = offer('a');
  const before = queue.get();
  queue.hold(id, true);
  queue.hold(id, false);
  assert.equal(queue.get(), before);
});

test('what the server has to know before a certain time is told by then, also under a finger', async () => {
  const { clock, queue, calls } = setup();
  const offer = (name: string, until: number) => queue.offer({ title: name, message: 'Approved', until,
    undo: () => calls.push('undo ' + name), commit: async () => { calls.push('commit ' + name); } });
  offer('soon', 2000);
  clock.pass(1999);
  assert.equal(queue.get()?.phase, 'open');
  clock.pass(1);
  await settle();
  assert.deepEqual(calls, ['commit soon']);
  const held = offer('held', clock.now() + 9000);
  queue.hold(held, true);
  clock.pass(8999);
  assert.equal(queue.get()?.phase, 'open');
  clock.pass(1);
  await settle();
  assert.deepEqual(calls, ['commit soon', 'commit held']);
  // No time left at all: nothing to take back, and no Undo that would lie.
  offer('over', clock.now());
  assert.equal(queue.get()?.phase, 'working');
  await settle();
  assert.deepEqual(calls, ['commit soon', 'commit held', 'commit over']);
  // A time far away changes nothing.
  offer('later', clock.now() + 3600000);
  clock.pass(times.open);
  await settle();
  assert.equal(calls.at(-1), 'commit later');
});

test('a quiet one leaves with its Undo. Only a failure brings it back', async () => {
  const { clock, queue } = setup();
  const reject = (ended: Ended | void) => queue.offer({ message: 'Rejected', quiet: true, undo: () => {}, commit: async () => ended });
  reject();
  clock.pass(times.open);
  assert.equal(queue.get(), undefined);
  await settle();
  assert.equal(queue.get(), undefined);
  reject({ message: 'Couldn’t reject', failed: true });
  clock.pass(times.open);
  assert.equal(queue.get(), undefined);
  await settle();
  assert.equal(queue.get()?.message, 'Couldn’t reject');
});

test('leaving waits for the server, not for the news that follows', async () => {
  const { queue } = setup();
  let agree!: () => void;
  let finish!: (ended: Ended) => void;
  queue.offer({ message: 'Approved', undo: () => {}, commit: (say, told) => {
    say('Sending…');
    agree = told;
    return new Promise<Ended>(resolve => { finish = resolve; });
  } });
  let left = false;
  const leaving = queue.flush().then(() => { left = true; });
  await settle();
  assert.equal(left, false);
  assert.equal(queue.busy(), true);
  agree();
  await leaving;
  assert.equal(queue.busy(), false);
  assert.equal(queue.get()?.message, 'Sending…');
  finish({ message: 'Sent' });
  await settle();
  assert.equal(queue.get()?.phase, 'done');
});

test('leaving also waits for what an answer starts', async () => {
  const { queue, calls } = setup();
  queue.offer({ message: 'Approved', undo: () => {}, commit: async () => {
    calls.push('first');
    queue.offer({ message: 'Rejected', undo: () => {}, commit: async () => { calls.push('second'); } });
  } });
  await queue.flush();
  await queue.flush();
  assert.deepEqual(calls, ['first', 'second']);
});

test('signed out: every card goes, whatever it was about to say', async () => {
  const { clock, queue, calls, offer } = setup();
  let answer!: (ended: Ended) => void;
  offer('a', new Promise<Ended>(resolve => { answer = resolve; }));
  offer('b');
  await settle();
  queue.clear();
  assert.equal(queue.get(), undefined);
  clock.pass(600000);
  answer({ message: 'Not sent', failed: true });
  await settle();
  assert.equal(queue.get(), undefined);
  // The second was still up for Undo: it was never told, and it still waits.
  assert.deepEqual(calls, ['commit a']);
  assert.equal(queue.busy(), false);
});

test('whoever tries again sees one card about it, not the old one as well', async () => {
  const { queue, offer } = setup();
  const failed = (about?: string) => queue.tell({ message: 'Couldn’t save', failed: true, about });
  failed('settings');
  const other = failed('updates');
  const second = failed('settings');
  assert.equal(queue.get()?.id, other, 'the other one still has to be read');
  queue.dismiss(other);
  assert.equal(queue.get()?.id, second);
  queue.dismiss(second);
  assert.equal(queue.get(), undefined);
  // A switch has no card of its own. The failure still leaves with the next tap on it.
  failed('settings');
  queue.again('updates');
  assert.ok(queue.get());
  queue.again('settings');
  assert.equal(queue.get(), undefined);
  // The next try offers Undo. It takes the place of the failure right away.
  failed('settings');
  queue.offer({ message: 'Turned on', about: 'settings', undo() {}, commit: async () => {} });
  await queue.flush();
  assert.equal(queue.get(), undefined);
  // Without a subject nothing is replaced, and neither is anything that didn't fail.
  failed();
  failed();
  offer('a');
  await queue.flush();
  let left = 0;
  for (; queue.get(); left++) queue.dismiss(queue.get()!.id);
  assert.equal(left, 3);
  // Done twice in a row: the first one hadn't been told yet. Then a third time, while the second is on its way.
  const told: string[] = [];
  let answer = () => {};
  const turn = (message: string) => queue.offer({ message, about: 'settings', undo() {}, commit: () => { told.push(message); return new Promise<void>(resolve => { answer = resolve; }); } });
  turn('Turned off');
  turn('Turned on');
  await Promise.resolve();
  assert.deepEqual(told, ['Turned off']);
  answer();
  queue.tell({ message: 'Couldn’t save', failed: true, about: 'settings' });
  assert.equal(queue.get()?.message, 'Turned on', 'it can still be undone');
  const flushed = queue.flush();
  await Promise.resolve();
  assert.deepEqual(told, ['Turned off', 'Turned on']);
  answer();
  await flushed;
  assert.equal(queue.get()?.message, 'Couldn’t save');
});

test('the phone’s own setting for how long a choice stays is followed', async () => {
  const { clock, queue, calls, offer } = setup();
  queue.setReading(20000);
  offer('a');
  clock.pass(19999);
  assert.equal(queue.get()?.phase, 'open');
  clock.pass(1);
  await settle();
  assert.deepEqual(calls, ['commit a']);
  // Shorter than our own time: ours stays.
  queue.setReading(1000);
  offer('b');
  clock.pass(times.open - 1);
  assert.equal(queue.get()?.title, 'b');
  assert.equal(queue.get()?.phase, 'open');
});

test('a failure in another workspace neither leaks nor blocks the current receipt', () => {
  const queue = createUndo(manual());
  queue.showing('team');
  queue.tell({ scope: 'personal', title: 'Private', message: 'Not sent', failed: true });
  assert.equal(queue.get(), undefined);
  queue.tell({ scope: 'team', title: 'Project', message: 'Sent' });
  assert.equal(queue.get()?.title, 'Project');
  queue.showing('personal');
  assert.equal(queue.get()?.title, 'Private');
  queue.showing('team');
  assert.equal(queue.get()?.title, 'Project');
});

test('an open receipt still reports a delayed failure behind a newer toast, only in its own workspace', async () => {
  const clock = manual();
  const queue = createUndo(clock);
  let finish!: (result: Ended) => void;
  const result = new Promise<Ended>(resolve => { finish = resolve; });
  const id = queue.offer({ message: 'Approved', scope: 'studio', undo() {}, commit: () => result });
  queue.showing('studio');
  const status = () => queue.receiptStatus(id, 'studio');
  assert.equal(status()?.phase, 'open');
  assert.equal(status(), status());
  assert.equal(queue.receiptStatus(id), undefined);
  assert.equal(queue.receiptStatus(id, 'other'), undefined);
  clock.pass(times.open);
  clock.pass(times.working);
  assert.equal(queue.get(), undefined);
  assert.equal(status()?.phase, 'working');
  const other = queue.offer({ message: 'Saved', scope: 'studio', undo() {}, commit: async () => {} });
  finish({ failed: true, message: 'Couldn’t approve' });
  await settle();
  assert.equal(queue.get()?.id, other);
  assert.deepEqual(status(), { phase: 'failed', message: 'Couldn’t approve' });
  queue.showing('personal');
  assert.equal(status(), undefined);
  queue.showing('studio');
  assert.equal(status()?.phase, 'failed');
  queue.clear();
  assert.equal(status(), undefined);
});
