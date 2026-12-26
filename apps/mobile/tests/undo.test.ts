import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUndo, times, type Ended } from '../src/ui/undo.ts';

function manual() {
  let now = 0;
  let list: { at: number; run: () => void }[] = [];
  return {
    set(run: () => void, ms: number) { const timer = { at: now + ms, run }; list.push(timer); return timer; },
    clear(timer: unknown) { list = list.filter(item => item !== timer); },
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

test('what ended without a card is said without an Undo, after what can still be undone', () => {
  const { clock, queue, offer } = setup();
  const failed = queue.tell({ title: 'a', message: 'Not sent', failed: true });
  assert.deepEqual([queue.get()?.title, queue.get()?.phase, queue.busy(), queue.undo(failed)], ['a', 'failed', false, false]);
  offer('b');
  assert.equal(queue.get()?.title, 'b');
  assert.equal(queue.undo(queue.get()!.id), true);
  assert.equal(queue.get()?.title, 'a');
  // Whoever said it can tell whether somebody has closed it.
  assert.equal(queue.dismiss(failed), true);
  assert.equal(queue.dismiss(failed), false);
  queue.tell({ title: 'c', message: 'Sent' });
  assert.equal(queue.get()?.phase, 'done');
  clock.pass(times.done);
  assert.equal(queue.get(), undefined);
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
