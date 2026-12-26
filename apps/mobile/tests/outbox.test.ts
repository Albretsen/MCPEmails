import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOutbox, outboxOf, type Answer, type Courier } from '../src/storage/outbox.ts';
import { createStore } from '../src/storage/store.ts';

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };

/** The text somebody saved, and the version it was made from. */
type Edit = { text: string; from: number };
type Reply = Answer<number, string>;

/** What the phone keeps, and the app opened on it as often as needed. */
function phone() {
  const store = createStore();
  const shelf = () => store.shelf('staging:casey', 'w');
  /** What is on the phone is text, whatever it was in the app. */
  const reopen = () => { const kept = shelf().get('typed/outbox'); if (kept) shelf().set('typed/outbox', JSON.parse(JSON.stringify(kept))); };
  return {
    kept: () => shelf().get<{ kind: string; target: string; value: Edit }[]>('typed/outbox'),
    shelf,
    start() {
      reopen();
      const timers = new Map<number, { run: () => void; ms: number }>();
      let next = 0;
      const box = createOutbox(shelf(), { clock: {
        set: (run, ms) => { timers.set(++next, { run, ms }); return next; }, clear: timer => { timers.delete(timer as number); },
      } });
      return { ...box, pauses: () => [...timers.values()].map(timer => timer.ms),
        /** The next moment it tries again by itself. */
        async tick() { for (const [id, { run }] of [...timers]) { timers.delete(id); run(); } await settle(); } };
    },
  };
}

/** A server that answers when the test says so. */
function server() {
  const asked: { value: Edit; answer: (reply: Reply) => Promise<void>; lost: () => Promise<void> }[] = [];
  const back: { value: Edit; why?: string }[] = [];
  const courier: Courier<Edit, number, string> = {
    deliver: value => new Promise((resolve, reject) => {
      asked.push({ value, answer: async reply => { resolve(reply); await settle(); }, lost: async () => { reject(new Error('No connection')); await settle(); } });
    }),
    merge: (first, second) => ({ text: second.text, from: first.from }),
    after: (value, done) => ({ text: value.text, from: done }),
    back: (value, why) => { back.push({ value, why }); },
  };
  return { asked, back, courier };
}

test('changes leave one at a time, in the order they were made', async () => {
  const app = phone().start();
  const { asked, courier } = server();
  app.courier('request', courier);
  app.put('request', 'a', { text: 'First', from: 1 });
  app.put('request', 'b', { text: 'Second', from: 4 });
  app.put('request', 'c', { text: 'Third', from: 2 });
  await settle();
  assert.deepEqual(asked.map(({ value }) => value), [{ text: 'First', from: 1 }]);
  await asked[0].answer({ done: 2 });
  await asked[1].answer({ done: 5 });
  await asked[2].answer({ done: 3 });
  assert.deepEqual(asked.map(({ value }) => value.text), ['First', 'Second', 'Third']);
  assert.deepEqual(app.snapshot(), []);
  assert.deepEqual(app.pauses(), []);
});

test('two changes of the same thing before either has left are one, made from the first version', async () => {
  const device = phone();
  const app = device.start();
  const { asked, courier } = server();
  app.courier('request', courier);
  app.put('request', 'other', { text: 'Holds the line', from: 1 });
  await settle();
  app.put('request', 'a', { text: 'One', from: 7 });
  app.put('request', 'a', { text: 'Two', from: 7.5 });
  assert.deepEqual(app.find('request', 'a'), { text: 'Two', from: 7 });
  await asked[0].answer({ done: 2 });
  await asked[1].answer({ done: 8 });
  assert.deepEqual(asked.map(({ value }) => value), [{ text: 'Holds the line', from: 1 }, { text: 'Two', from: 7 }]);
  assert.equal(device.kept(), undefined);
});

test('the same name in another kind is another thing', async () => {
  const app = phone().start();
  const [text, name] = [server(), server()];
  app.courier('text', text.courier);
  app.courier('name', name.courier);
  app.put('text', 'other', { text: 'Holds the line', from: 1 });
  await settle();
  app.put('text', 'a', { text: 'A text', from: 1 });
  app.put('name', 'a', { text: 'A name', from: 5 });
  assert.deepEqual([app.find('text', 'a'), app.find('name', 'a')], [{ text: 'A text', from: 1 }, { text: 'A name', from: 5 }]);
  await text.asked[0].answer({ done: 2 });
  await text.asked[1].answer({ done: 3 });
  assert.deepEqual(name.asked.map(({ value }) => value), [{ text: 'A name', from: 5 }]);
  await name.asked[0].answer({ refused: 'taken' });
  assert.deepEqual([text.back, name.back.map(({ value }) => value.text), app.snapshot()], [[], ['A name'], []]);
});

test('a change made while the one before it is on its way goes next, from what that one became', async () => {
  const app = phone().start();
  const { asked, courier } = server();
  app.courier('request', courier);
  app.put('request', 'a', { text: 'One', from: 1 });
  await settle();
  app.put('request', 'a', { text: 'Two', from: 1.5 });
  app.put('request', 'a', { text: 'Three', from: 1.5 });
  assert.equal(asked.length, 1);
  await asked[0].answer({ done: 2 });
  assert.deepEqual(asked.map(({ value }) => value), [{ text: 'One', from: 1 }, { text: 'Three', from: 2 }]);
  await asked[1].answer({ done: 3 });
  assert.deepEqual(app.snapshot(), []);
});

test('a refusal brings the newest text back with its reason, and the rest goes on', async () => {
  const device = phone();
  const app = device.start();
  const { asked, back, courier } = server();
  app.courier('request', courier);
  app.put('request', 'a', { text: 'One', from: 1 });
  await settle();
  app.put('request', 'b', { text: 'Other', from: 3 });
  app.put('request', 'a', { text: 'Two', from: 1.5 });
  await asked[0].answer({ refused: 'changed' });
  assert.deepEqual(back, [{ value: { text: 'Two', from: 1.5 }, why: 'changed' }]);
  assert.equal(app.find('request', 'a'), undefined);
  assert.deepEqual(device.kept()?.map(({ target }) => target), ['b']);
  await asked[1].answer({ done: 4 });
  assert.equal(asked.length, 2);
  assert.equal(back.length, 1);
});

test('without a connection everything waits, and it tries less and less often', async () => {
  const app = phone().start();
  const { asked, back, courier } = server();
  app.courier('request', courier);
  app.put('request', 'a', { text: 'One', from: 1 });
  app.put('request', 'b', { text: 'Two', from: 1 });
  await settle();
  const seen: number[] = [];
  for (let i = 0; i < 6; i++) {
    // Nobody asks for the second one while the first one gets no answer.
    assert.equal(asked.length, i + 1);
    assert.equal(asked[i].value.text, 'One');
    await (i % 2 ? asked[i].lost() : asked[i].answer('later'));
    seen.push(...app.pauses());
    await app.tick();
  }
  assert.deepEqual(seen, [2000, 5000, 15_000, 30_000, 30_000, 30_000]);
  // The connection is back.
  await asked[6].answer('later');
  app.poke();
  await settle();
  await asked[7].answer({ done: 2 });
  await asked[8].answer({ done: 2 });
  assert.deepEqual(app.snapshot(), []);
  assert.deepEqual(back, []);
  assert.deepEqual(app.pauses(), []);
});

test('one that keeps failing doesn’t hold up the others, and goes back after a few minutes', async () => {
  const app = phone().start();
  const { asked, back, courier } = server();
  app.courier('request', courier);
  app.put('request', 'a', { text: 'Stuck', from: 1 });
  app.put('request', 'b', { text: 'Fine', from: 1 });
  await settle();
  await asked[0].answer('failed');
  await asked[1].answer({ done: 2 });
  assert.deepEqual(app.snapshot().map(({ target }) => target), ['a']);
  let waited = 0;
  for (let i = 2; i < 9; i++) {
    assert.deepEqual(back, []);
    waited += app.pauses()[0];
    // Each answer reads the account again, which says that there is a connection. That is not what was missing.
    app.poke();
    await settle();
    assert.equal(asked.length, i);
    await app.tick();
    await asked[i].answer('failed');
  }
  assert.deepEqual(back, [{ value: { text: 'Stuck', from: 1 }, why: undefined }]);
  assert.equal(waited, 142_000);
  assert.deepEqual(app.snapshot(), []);
  assert.deepEqual(app.pauses(), []);
});

test('an app closed in the middle of a delivery makes it again', async () => {
  const device = phone();
  const first = device.start();
  const before = server();
  first.courier('request', before.courier);
  first.put('request', 'a', { text: 'One', from: 1 });
  first.put('request', 'b', { text: 'Two', from: 1 });
  await settle();
  assert.equal(before.asked.length, 1);

  const second = device.start();
  const after = server();
  second.courier('request', after.courier);
  await settle();
  assert.deepEqual(after.asked.map(({ value }) => value), [{ text: 'One', from: 1 }]);
  await after.asked[0].answer({ done: 2 });
  await after.asked[1].answer({ done: 2 });
  assert.equal(device.kept(), undefined);
});

test('a change made after one that got no answer goes behind it, because the server may have that one', async () => {
  const device = phone();
  const app = device.start();
  const { asked, back, courier } = server();
  app.courier('request', courier);
  app.put('request', 'a', { text: 'One', from: 1 });
  await settle();
  // It arrived. Only the answer didn’t.
  await asked[0].lost();
  app.put('request', 'a', { text: 'Two', from: 1.5 });
  // Nobody has asked for this one yet, so the next one still goes into it.
  app.put('request', 'a', { text: 'Three', from: 1.75 });
  assert.deepEqual(app.find('request', 'a'), { text: 'Three', from: 1.5 });
  await settle();
  await asked[1].answer({ done: 2 });
  await asked[2].answer({ done: 3 });
  assert.deepEqual(asked.map(({ value }) => value), [{ text: 'One', from: 1 }, { text: 'One', from: 1 }, { text: 'Three', from: 2 }]);
  assert.deepEqual([app.snapshot(), back, device.kept()], [[], [], undefined]);
});

test('what an app that was closed left behind may have been asked for, also when it isn’t the first in line', async () => {
  const device = phone();
  const first = device.start();
  const before = server();
  first.courier('request', before.courier);
  first.put('request', 'b', { text: 'In trouble', from: 1 });
  first.put('request', 'a', { text: 'One', from: 1 });
  await settle();
  await before.asked[0].answer('failed');
  assert.equal(before.asked[1].value.text, 'One');

  const second = device.start();
  second.courier('request', server().courier);
  second.put('request', 'a', { text: 'Two', from: 1.5 });
  await settle();

  // There are never more than two: the one that was asked for, and everything since.
  const third = device.start();
  const { asked, courier } = server();
  third.courier('request', courier);
  third.put('request', 'a', { text: 'Three', from: 1.75 });
  await settle();
  await asked[0].answer({ done: 2 });
  await asked[1].answer({ done: 2 });
  await asked[2].answer({ done: 3 });
  assert.deepEqual(asked.map(({ value }) => value), [{ text: 'In trouble', from: 1 }, { text: 'One', from: 1 }, { text: 'Three', from: 2 }]);
  assert.deepEqual(third.snapshot(), []);
});

test('somebody who saves again while the server is in trouble gets the whole time again', async () => {
  const app = phone().start();
  const { asked, back, courier } = server();
  app.courier('request', courier);
  app.put('request', 'a', { text: 'One', from: 1 });
  const fail = async (times: number) => { for (let i = 0; i < times; i++) { await settle(); await asked.at(-1)!.answer('failed'); await app.tick(); } };
  await fail(7);
  app.put('request', 'a', { text: 'Two', from: 1.5 });
  await fail(7);
  assert.deepEqual(back, []);
  // Something else that is saved now has its own time, and gives this one no more.
  app.put('request', 'b', { text: 'Another', from: 3 });
  await settle();
  await asked.at(-1)!.answer('failed');
  assert.deepEqual(back, [{ value: { text: 'Two', from: 1.5 }, why: undefined }]);
  await asked.at(-1)!.answer({ done: 4 });
  assert.deepEqual([asked.at(-1)!.value.text, app.snapshot()], ['Another', []]);
});

test('a change waits for somebody who can bring it, and says so to nobody', async () => {
  const device = phone();
  device.start().put('draft', 'a', { text: 'Typed yesterday', from: 1 });
  const app = device.start();
  const { asked, courier } = server();
  await settle();
  // No timer runs for a kind that nobody brings anywhere yet.
  assert.deepEqual(app.pauses(), []);
  assert.deepEqual(app.find('draft', 'a'), { text: 'Typed yesterday', from: 1 });
  const gone = app.courier('draft', courier);
  await settle();
  await asked[0].answer({ done: 2 });
  gone();
  app.put('draft', 'b', { text: 'Later', from: 1 });
  app.put('draft', 'b', { text: 'Later still', from: 2 });
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(app.pauses(), []);
  // Only who brings them can say how two become one. Until then both wait.
  app.courier('draft', courier);
  await settle();
  await asked[1].answer({ done: 7 });
  await asked[2].answer({ done: 8 });
  assert.deepEqual(asked.slice(1).map(({ value }) => value), [{ text: 'Later', from: 1 }, { text: 'Later still', from: 7 }]);
});

test('what is being delivered when the screens go away still arrives, and then nothing leaves any more', async () => {
  const device = phone();
  const app = device.start();
  const { asked, courier } = server();
  const gone = app.courier('draft', courier);
  app.put('draft', 'a', { text: 'One', from: 1 });
  app.put('draft', 'b', { text: 'Two', from: 1 });
  await settle();
  gone();
  // Whoever holds the last seconds for it knows when that is.
  let ended = false;
  void app.poke().then(() => { ended = true; });
  await asked[0].answer({ done: 2 });
  assert.deepEqual([asked[1].value.text, ended], ['Two', false]);
  await asked[1].answer({ done: 2 });
  assert.deepEqual([app.snapshot(), ended], [[], true]);
  app.put('draft', 'a', { text: 'Three', from: 2 });
  await settle();
  assert.equal(asked.length, 2);
  // The next screens take it from there, also while the ones before them still had something to finish.
  app.courier('draft', courier);
  await settle();
  assert.equal(asked[2].value.text, 'Three');
});

test('screens that are back before the old ones have finished go on bringing', async () => {
  const app = phone().start();
  const [old, now] = [server(), server()];
  const leave = app.courier('request', old.courier);
  app.put('request', 'a', { text: 'One', from: 1 });
  await settle();
  leave();
  app.courier('request', now.courier);
  await old.asked[0].answer({ done: 2 });
  app.put('request', 'b', { text: 'Two', from: 4 });
  await settle();
  assert.deepEqual([old.asked.length, now.asked.map(({ value }) => value.text)], [1, ['Two']]);
});

test('whoever shows a change hears about every step of it', async () => {
  const app = phone().start();
  const { asked, courier } = server();
  const seen: number[] = [];
  const stop = app.subscribe(() => { seen.push(app.snapshot().length); });
  app.courier('draft', courier);
  app.put('draft', 'a', { text: 'One', from: 1 });
  app.put('draft', 'b', { text: 'Two', from: 1 });
  await settle();
  await asked[0].answer({ done: 2 });
  stop();
  await asked[1].answer({ done: 2 });
  assert.deepEqual(seen, [1, 2, 1]);
});

test('everybody who asks for the queue of a workspace gets the same one', () => {
  const store = createStore();
  const here = store.shelf('staging:casey', 'w');
  assert.equal(outboxOf(here), outboxOf(store.shelf('staging:casey', 'w')));
  assert.notEqual(outboxOf(here), outboxOf(store.shelf('staging:casey', 'other')));
  // Another account: whatever was waiting is not theirs.
  outboxOf(here).put('draft', 'a', { text: 'Of the one before', from: 1 });
  assert.deepEqual(outboxOf(store.shelf('staging:sam', 'w')).snapshot(), []);
});

test('what can’t be read is not delivered', async () => {
  for (const broken of ['text', { kind: 'draft' }, [null, 7, { kind: 'draft' }, { target: 'a' }]]) {
    const device = phone();
    device.shelf().set('typed/outbox', broken);
    const app = device.start();
    const { asked, courier } = server();
    app.courier('draft', courier);
    await settle();
    assert.deepEqual(app.snapshot(), []);
    assert.equal(asked.length, 0);
  }
});
