import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOutbox, type Answer, type Courier } from '../src/storage/outbox.ts';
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
  const asked: { value: Edit; now?: unknown; answer: (reply: Reply) => Promise<void>; lost: () => Promise<void> }[] = [];
  const back: { value: Edit; why?: string }[] = [];
  const courier: Courier<Edit, number, string> = {
    deliver: (value, now) => new Promise((resolve, reject) => {
      asked.push({ value, now, answer: async reply => { resolve(reply); await settle(); }, lost: async () => { reject(new Error('No connection')); await settle(); } });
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

test('one that keeps failing doesn’t hold up the others, and goes back after three times', async () => {
  const app = phone().start();
  const { asked, back, courier } = server();
  app.courier('request', courier);
  app.put('request', 'a', { text: 'Stuck', from: 1 });
  app.put('request', 'b', { text: 'Fine', from: 1 });
  await settle();
  await asked[0].answer('failed');
  await asked[1].answer({ done: 2 });
  assert.deepEqual(app.snapshot().map(({ target }) => target), ['a']);
  await app.tick();
  await asked[2].answer('failed');
  await app.tick();
  assert.deepEqual(back, []);
  await asked[3].answer('failed');
  assert.deepEqual(back, [{ value: { text: 'Stuck', from: 1 }, why: undefined }]);
  assert.deepEqual(app.snapshot(), []);
  assert.deepEqual(app.pauses(), []);
});

test('an app closed in the middle of a delivery makes it again, and the late answer goes nowhere', async () => {
  const device = phone();
  const first = device.start();
  const before = server();
  first.courier('request', before.courier);
  first.put('request', 'a', { text: 'One', from: 1 }, 'only while the app is open');
  first.put('request', 'b', { text: 'Two', from: 1 });
  await settle();
  assert.equal(before.asked[0].now, 'only while the app is open');
  first.stop();

  const second = device.start();
  const after = server();
  second.courier('request', after.courier);
  await settle();
  assert.deepEqual(after.asked.map(({ value, now }) => ({ value, now })), [{ value: { text: 'One', from: 1 }, now: undefined }]);
  await before.asked[0].answer({ refused: 'changed' });
  assert.deepEqual(before.back, []);
  assert.deepEqual(first.pauses(), []);
  assert.deepEqual(second.snapshot().map(({ target }) => target), ['a', 'b']);
  await after.asked[0].answer({ done: 2 });
  await after.asked[1].answer({ done: 2 });
  assert.equal(device.kept(), undefined);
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
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(app.pauses(), []);
});

test('a change can be taken back until it is on its way', async () => {
  const device = phone();
  const app = device.start();
  const { asked, courier } = server();
  app.courier('draft', courier);
  app.put('draft', 'a', { text: 'On its way', from: 1 });
  app.put('draft', 'b', { text: 'Waiting', from: 1 });
  await settle();
  assert.equal(app.take('draft', 'a'), undefined);
  assert.deepEqual(app.take('draft', 'b'), { text: 'Waiting', from: 1 });
  assert.equal(app.take('draft', 'b'), undefined);
  await asked[0].answer({ done: 2 });
  assert.equal(asked.length, 1);
  assert.equal(device.kept(), undefined);
});

test('whoever needs the saved version gets it, and nothing while the server doesn’t have it', async () => {
  const app = phone().start();
  const { asked, courier } = server();
  app.courier('draft', courier);
  assert.deepEqual(await app.settled('draft', 'a'), {});
  app.put('draft', 'a', { text: 'One', from: 1 });
  await settle();
  let answer: unknown = 'none yet';
  void app.settled('draft', 'a').then(value => { answer = value; });
  await settle();
  assert.equal(answer, 'none yet');
  await asked[0].answer({ done: 2 });
  assert.deepEqual(answer, { done: 2 });
  // Also a moment later, for somebody who still looks at the unsaved version.
  assert.deepEqual(await app.settled('draft', 'a'), { done: 2 });

  app.put('draft', 'a', { text: 'Two', from: 2 });
  await settle();
  void app.settled('draft', 'a').then(value => { answer = value; });
  await asked[1].answer('later');
  await asked[2].answer('later');
  assert.equal(answer, undefined);
  await app.tick();
  // Refused: there is no version to go on with.
  await asked[3].answer({ refused: 'changed' });
  assert.deepEqual(await app.settled('draft', 'a'), {});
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
