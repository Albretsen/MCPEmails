import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { backTo, initialSetup, reduceSetup, setupHistory, type SetupEvent } from '../src/onboarding/model.ts';
import { blankProgress, createGuideStore } from '../src/onboarding/progress.ts';

const digest = async (scope: string) => createHash('sha256').update(scope).digest('hex');
function device() {
  const saved = new Map<string, string>();
  const storage = {
    digest,
    async get(key: string) { return saved.get(key) ?? null; },
    async set(key: string, value: string) { saved.set(key, value); },
  };
  return { saved, storage, load: createGuideStore(storage) };
}
function run(...events: SetupEvent[]) {
  return events.reduce(reduceSetup, initialSetup(true));
}
const next = { type: 'next' } as const;
const selected = { type: 'assistant', assistant: 'ChatGPT' } as const;

test('first encounter is once per environment and stable user, independent of sign-out, restart or other users', async () => {
  const { load, storage, saved } = device();
  const a = await load('fixture', 'synthetic-one');
  assert.equal(a.firstVisit, true);
  assert.equal(await a.save(a.progress), true);
  assert.equal((await load('fixture', 'synthetic-one')).firstVisit, false);
  const setup = run(next, selected, next);
  await a.save({ setup, completed: false });
  const signedOut = await load('fixture', null);
  assert.equal(signedOut.firstVisit, false);
  assert.equal(await signedOut.save(blankProgress()), false);
  assert.equal((await load('staging', 'synthetic-one')).firstVisit, true);
  const other = await load('fixture', 'synthetic-two');
  assert.equal(other.firstVisit, true);
  await other.save({ setup: run(next), completed: false });
  const restart = createGuideStore(storage);
  const back = await restart('fixture', 'synthetic-one');
  assert.equal(back.firstVisit, false);
  assert.deepEqual(back.progress, { completed: false, setup });
  assert.deepEqual((await restart('fixture', 'synthetic-two')).progress.setup, run(next));
  assert.equal(saved.size, 2);
  for (const [key, value] of saved) {
    assert.match(key, /^mcpemails\.setup\.v1\.[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(JSON.parse(value)).sort(), ['assistant', 'step']);
  }
  await back.save({ setup, completed: true });
  const complete = await restart('fixture', 'synthetic-one');
  assert.equal(complete.firstVisit, false);
  assert.equal(complete.progress.completed, true);
  assert.deepEqual(complete.progress.setup, initialSetup(true));
  assert.ok([...saved.values()].includes('{"completed":true}'));
});

test('corrupt and impossible progress returns a fresh manual guide without relaunching it', async () => {
  const { storage } = device();
  for (const raw of ['{', 'null', '{}', '[]', '{"path":"existing","step":"mailbox","assistant":null}',
    '{"path":"new","step":"approvals","assistant":null}', '{"path":"existing","step":"prompts","assistant":"fake"}']) {
    const guide = await createGuideStore({ ...storage, get: async () => raw })('fixture', 'synthetic');
    assert.equal(guide.firstVisit, false);
    assert.deepEqual(guide.progress, blankProgress());
  }
});

test('same-account writes stay serialized across re-login while another account remains independent', async () => {
  const { storage } = device();
  const delay = Promise.withResolvers<void>();
  let first = true;
  const load = createGuideStore({ ...storage, async set(key, value) {
    if (first) { first = false; await delay.promise; }
    await storage.set(key, value);
  } });
  const current = await load('fixture', 'one');
  const writing = current.save(blankProgress());
  const finishing = current.save({ setup: run(next), completed: true });
  const relogin = load('fixture', 'one');
  assert.equal((await load('fixture', 'two')).firstVisit, true);
  delay.resolve();
  assert.ok(await writing);
  assert.ok(await finishing);
  assert.equal((await relogin).progress.completed, true);
});

test('secure storage failures fall back to manual setup without overwriting unknown data', async () => {
  const { storage, saved } = device();
  const fail = async () => { throw new Error('unavailable'); };
  const guide = await createGuideStore({ ...storage, get: fail })('fixture', 'one');
  assert.equal(guide.firstVisit, false);
  assert.equal(await guide.save(blankProgress()), false);
  assert.equal(saved.size, 0);
  const blocked = await createGuideStore({ ...storage, set: fail })('fixture', 'one');
  assert.equal(await blocked.save(blankProgress()), false);
});
