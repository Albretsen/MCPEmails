/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { reduceAttention, sample } from '../src/attention/model.ts';
import { askCard, asks, askSummary, createAskMemory, createAskWriter } from '../src/settings/asking.ts';
import { askSample, askSamples } from '../src/settings/askSample.ts';
import type { AppData, Policy } from '../src/settings/contract.ts';
import type { PendingRule } from '../src/settings/presentation.ts';
import { createRuleWriter } from '../src/settings/ruleWriter.ts';

const card = (data: AppData, rest: Partial<Parameters<typeof askCard>[0]> = {}) =>
  askCard({ data, stale: false, ready: true, known: [], kept: false, ...rest });
const tick = () => new Promise(done => setImmediate(done));

test('the card counts the connected mailboxes that send without asking', () => {
  const shown = card(askSample('ask'));
  assert.deepEqual([shown?.sending.map(box => box.id), shown?.boxes.length, shown?.single, shown?.locked],
    [['hello', 'bookings'], 3, undefined, false]);
  const data = askSample('ask');
  data.mailboxes[0].status = 'pending';
  assert.deepEqual(card(data)?.sending.map(box => box.id), ['bookings']);
});

test('no card while loading, on stale data, before the basics, with work waiting or when all ask', () => {
  const data = askSample('ask');
  assert.equal(card(data, { stale: true }), undefined);
  assert.equal(card(data, { known: undefined }), undefined);
  assert.equal(card(data, { ready: false }), undefined);
  for (const kind of ['approval', 'failed', 'disconnected'] as const) assert.equal(card({ ...data, attention: [
    { id: 'x', mailboxId: 'hello', kind, subject: 'x', createdAt: '', recipients: [], revision: 0 }] }), undefined);
  for (const box of data.mailboxes) box.policy = 'inline';
  assert.equal(card(data), undefined);
  assert.equal(card({ ...data, mailboxes: [] }), undefined);
});

test('confirming in chat is asking, until the workspace pauses it', () => {
  assert.deepEqual((['dashboard', 'inline', 'chat', 'off'] as const).map(p => [asks(p, true), asks(p, false)]),
    [[true, true], [true, true], [true, false], [false, false]]);
  const data = askSample('ask-paused');
  assert.equal(card(data)?.sending.length, 2);
  assert.equal(card({ ...data, chatEnabled: true }), undefined);
});

test('Settings says in a word how many inboxes ask', () => {
  const summary = (...policies: Policy[]) => {
    const data = askSample('ask-one');
    const [box] = data.mailboxes;
    data.mailboxes = policies.map((policy, i) => ({ ...box, id: 'box' + i, policy }));
    return askSummary({ data, saving: false, stale: false, save: async () => false });
  };
  assert.equal(summary('dashboard'), 'On');
  assert.equal(summary('dashboard', 'inline', 'chat'), 'On');
  assert.equal(summary('off'), 'Off');
  assert.equal(summary('off', 'off'), 'Off');
  assert.equal(summary('off', 'dashboard', 'off'), '1 of 3');
  assert.equal(summary(), undefined);
  // One that isn't connected sends nothing, whatever its rule.
  const data = askSample('ask');
  data.mailboxes.forEach((box, i) => { box.policy = i ? 'off' : 'dashboard'; box.status = i ? 'pending' : 'active'; });
  const store = { data, saving: false, stale: false, save: async () => false };
  assert.equal(askSummary(store), 'On');
  // A switch that was just moved counts at once.
  assert.equal(askSummary({ ...store, pendingRule: { id: data.mailboxes[0].id, policy: 'off', inFlight: 'off' } }), 'Off');
});

test('one mailbox has its switch in the card, which stays to show the result', () => {
  const data = askSample('ask-one');
  assert.equal(card(data)?.single?.id, 'hello');
  data.mailboxes[0].policy = 'dashboard';
  assert.equal(card(data), undefined);
  assert.deepEqual(card(data, { kept: true })?.sending, []);
  // More than one mailbox uses the sheet, so nothing keeps that card.
  const more = askSample('ask');
  for (const box of more.mailboxes) box.policy = 'dashboard';
  assert.equal(card(more, { kept: true }), undefined);
});

test('without permission there is no switch and no button, and a mix keeps the button', () => {
  assert.equal(card(askSample('ask-locked'))?.locked, true);
  assert.equal(card(askSample('ask-mixed'))?.locked, false);
  assert.equal(card({ ...askSample('ask'), canWrite: false })?.locked, true);
  const one = askSample('ask-one');
  one.mailboxes[0].canEdit = false;
  assert.deepEqual([card(one)?.locked, card(one)?.single], [true, undefined]);
  // Only the mailbox that already asks can be changed: nothing to choose.
  const mixed = askSample('ask-mixed');
  mixed.mailboxes[0].policy = 'dashboard';
  assert.equal(card(mixed)?.locked, true);
});

test('hidden stays hidden for that account and workspace, and only a new mailbox brings it back', async () => {
  const disk = new Map<string, string>();
  const storage = { digest: async (s: string) => 'h' + Buffer.from(s).toString('hex'),
    get: async (key: string) => disk.get(key) ?? null, set: async (key: string, value: string) => { disk.set(key, value); } };
  const id = (n: number) => n.toString().repeat(8) + '-0000-4000-8000-000000000000';
  const data = askSample('ask');
  data.mailboxes.forEach((box, i) => { box.id = id(i + 1); });
  const memory = createAskMemory(storage);
  assert.deepEqual(await memory.read('me/one'), []);
  memory.hide('me/one', [], data.mailboxes.map(box => box.id));
  assert.equal(card(data, { known: await memory.read('me/one') }), undefined);
  await tick();
  // A new launch reads it back. Another account or workspace is not affected.
  const later = createAskMemory(storage);
  const known = await later.read('me/one');
  assert.equal(card(data, { known }), undefined);
  assert.ok(card(data, { known: await later.read('me/two') }));
  // Turning an old mailbox's approvals off later was a choice, not news.
  data.mailboxes[2].policy = 'off';
  assert.equal(card(data, { known }), undefined);
  data.mailboxes.push({ ...data.mailboxes[0], id: id(4), policy: 'dashboard' });
  assert.equal(card(data, { known }), undefined);
  data.mailboxes[3].policy = 'off';
  assert.equal(card(data, { known })?.sending.length, 4);
  assert.ok(![...disk.keys(), ...disk.values()].some(text => text.includes('@') || text.includes(id(1))));
});

test('unreadable storage keeps the card away and a failed save still hides it until restart', async () => {
  const broken = async () => { throw new Error('locked'); };
  const memory = createAskMemory({ digest: async s => s, get: broken, set: broken });
  assert.equal(await memory.read('me'), undefined);
  memory.hide('me', [], ['11111111-x']);
  await tick();
  assert.deepEqual(await memory.read('me'), ['11111111']);
});

// The real rule writer behind the switches, with a server that answers on demand.
function account(data = askSample('ask')) {
  const writes: string[] = [];
  const answers: ((ok: boolean) => void)[] = [];
  const failed: string[][] = [], saved: string[] = [];
  let pending: PendingRule | undefined;
  const rules = createRuleWriter({ shown: () => data, fresh: () => data, read: async () => data, write(id, change) {
    writes.push([id, change.expectedPolicy, change.policy].join(' '));
    return new Promise(done => answers.push(ok => {
      if (ok) data.mailboxes.find(box => box.id === id)!.policy = change.policy;
      done(ok);
    }));
  }, display: value => { pending = value; }, failed: () => {} });
  const writer = createAskWriter((id, change) => rules.select(id, change), {
    changed: () => {}, saved: id => saved.push(id), failed: ids => failed.push(ids) });
  const policy = (id: string) => data.mailboxes.find(box => box.id === id)!.policy;
  const shown = (id: string) => writer.shown(id) ?? (pending?.id === id ? pending.policy : policy(id));
  return { data, writes, failed, saved, writer, shown,
    choose: (id: string, next: Policy, seen = shown(id)) => writer.choose(id, next, seen),
    async answer(ok = true) { answers.shift()!(ok); await tick(); } };
}

test('two switches move at once and are saved one after the other', async () => {
  const s = account();
  s.choose('hello', 'dashboard');
  s.choose('bookings', 'dashboard');
  assert.deepEqual([s.shown('hello'), s.shown('bookings')], ['dashboard', 'dashboard']);
  assert.deepEqual(s.writes, ['hello off dashboard']);
  await s.answer();
  assert.deepEqual(s.writes, ['hello off dashboard', 'bookings off dashboard']);
  await s.answer();
  assert.deepEqual(s.saved, ['hello', 'bookings']);
  assert.equal(s.writer.active(), false);
  assert.equal(s.data.mailboxes[2].policy, 'dashboard');
});

test('turned off again during its own save, the last choice wins with one write at a time', async () => {
  const s = account();
  s.choose('hello', 'dashboard');
  s.choose('hello', 'off');
  assert.equal(s.shown('hello'), 'off');
  assert.equal(s.writes.length, 1);
  await s.answer();
  assert.deepEqual(s.writes, ['hello off dashboard', 'hello dashboard off']);
  await s.answer();
  assert.deepEqual([s.shown('hello'), s.failed.length, s.writer.active()], ['off', 0, false]);
});

test('a waiting choice that is taken back is never sent', async () => {
  const s = account();
  s.choose('hello', 'dashboard');
  s.choose('bookings', 'dashboard');
  s.choose('bookings', 'off');
  await s.answer();
  assert.deepEqual(s.writes, ['hello off dashboard']);
  assert.equal(s.shown('bookings'), 'off');
});

test('a failed write puts every unsaved switch back and names them', async () => {
  const s = account();
  s.choose('hello', 'dashboard');
  s.choose('bookings', 'dashboard');
  await s.answer(false);
  assert.deepEqual([s.shown('hello'), s.shown('bookings')], ['off', 'off']);
  assert.deepEqual(s.failed, [['hello', 'bookings']]);
  assert.equal(s.writes.length, 1);
  s.choose('hello', 'dashboard');
  await s.answer();
  assert.deepEqual(s.saved, ['hello']);
});

test('a rule changed elsewhere since the tap is left alone', async () => {
  const s = account();
  s.data.mailboxes[0].policy = 'inline';
  s.choose('hello', 'dashboard', 'off');
  await tick();
  assert.deepEqual([s.writes, s.failed, s.shown('hello')], [[], [['hello']], 'inline']);
});

test('each development scenario opens all caught up with its own sample mailboxes', () => {
  for (const name of askSamples) {
    const state = sample(name);
    assert.deepEqual([state.scenario, state.ask, state.items.length], ['clear', name, 0]);
    assert.ok(card(askSample(name)));
    assert.equal(reduceAttention(state, { type: 'select', scenario: 'clear' }).ask, undefined);
  }
});
