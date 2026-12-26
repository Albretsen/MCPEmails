import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { assistantHints, assistantView, createAssistantCache } from '../src/onboarding/assistantCache.ts';
import { assistantState } from '../src/onboarding/assistantStatus.ts';
import { AccountAccessLost } from '../src/auth/accountTransport.ts';
import { createStore } from '../src/storage/store.ts';

const workspaceId = 'workspace-a';
const user = { id: 'owner-secret' };
const empty = { user, workspaceId };
const ready = { ...empty, initialized: ['claude'] };
function account(read: () => Promise<unknown>) {
  return {
    userId: user.id, environment: 'staging',
    async request<T>(path: string) {
      assert.equal(path, '/assistant');
      return await read() as T;
    },
  };
}
function device() {
  let saved: string | null = null;
  const completions = new Map<string, string>();
  const hints = assistantHints({
    getCompletion: async key => completions.get(key) ?? null,
    setCompletion: async (key, value) => { completions.set(key, value); },
    get: async () => saved,
    set: async value => { saved = value; },
    remove: async () => { saved = null; },
    digest: async value => createHash('sha256').update(value).digest('hex'),
  });
  return { hints, completions, saved: () => saved };
}

test('parallel prefetch shares its request, preserves layout on navigation and detects revocation', async () => {
  const pending = Promise.withResolvers<unknown>();
  let count = 0;
  const cache = createAssistantCache(account(async () => ++count === 1 ? pending.promise : empty));
  const first = cache.refresh();
  await cache.refresh(workspaceId);
  assert.equal(count, 1);
  assert.equal(assistantView(cache.snapshot(), workspaceId).hint, undefined);
  pending.resolve(ready);
  await first;
  const initial = cache.snapshot();
  assert.equal(assistantView(initial, workspaceId).hint, true);
  await cache.refresh(workspaceId);
  assert.equal(count, 1);
  assert.equal(initial, cache.snapshot());
  const next = cache.refresh(workspaceId, true);
  assert.equal(initial, cache.snapshot());
  await next;
  assert.equal(assistantView(cache.snapshot(), workspaceId).hint, false);
});

test('cold protected launch hint expires, cannot claim a connection and never crosses scope', async () => {
  const { hints, saved } = device();
  const auth = account(async () => ready);
  await createAssistantCache(auth, hints).refresh();
  const cold = createAssistantCache(auth, hints);
  await cold.hydrate();
  assert.doesNotMatch(saved()!, /owner-secret|claude|access_token|email/);
  const view = assistantView(cold.snapshot(), workspaceId);
  assert.equal(view.hint, true);
  assert.equal(view.status, undefined);
  assert.equal(assistantView(cold.snapshot(), 'workspace-b').hint, undefined);
  assert.equal(assistantView(cold.snapshot(), workspaceId, Date.now() + 121000).hint, undefined);
  const foreign = createAssistantCache({ ...auth, userId: 'second' }, hints);
  await foreign.hydrate();
  assert.deepEqual(foreign.snapshot(), {});
  assert.equal(saved(), null);
});

test('slow and failed background refresh keeps the last answer until expiry, explicit loss clears it', async () => {
  const { hints, saved } = device();
  let response: unknown = ready;
  const auth = account(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  const cache = createAssistantCache(auth, hints);
  await cache.refresh(workspaceId);
  response = Error('unavailable');
  await cache.refresh(workspaceId, true);
  assert.equal(assistantView(cache.snapshot(), workspaceId).hint, true);
  assert.equal(assistantView(cache.snapshot(), workspaceId, Date.now()+121000).status, undefined);
  response = new AccountAccessLost(401);
  await cache.refresh(workspaceId, true);
  assert.deepEqual(cache.snapshot(), { unavailable: true });
  assert.equal(await hints.read(auth), undefined);
  assert.equal(saved(), null);
});

test('sign-out and workspace change reject late, ignored-abort and cross-workspace responses', async () => {
  const { hints, saved } = device();
  const pending = Promise.withResolvers<unknown>();
  const auth = account(() => pending.promise);
  const cache = createAssistantCache(auth, hints);
  const first = cache.refresh(workspaceId);
  cache.reset();
  await hints.clear();
  pending.resolve(ready);
  await first;
  assert.deepEqual(cache.snapshot(), {});
  assert.equal(saved(), null);
  await cache.refresh('workspace-b');
  assert.deepEqual(cache.snapshot(), { unavailable: true });
  assert.equal(await hints.read(auth), undefined);
  const other = createAssistantCache(auth, hints);
  await other.refresh(workspaceId);
  await hints.clear();
  assert.equal(saved(), null);
});

test('slow transport ignoring abort exposes retry without a late result changing the UI', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const pending = Promise.withResolvers<unknown>();
  const cache = createAssistantCache(account(() => pending.promise));
  const task = cache.refresh(workspaceId);
  t.mock.timers.tick(10001);
  assert.deepEqual(cache.snapshot(), { unavailable: true });
  pending.resolve(ready);
  await task;
  assert.deepEqual(cache.snapshot(), { unavailable: true });
});

const initial = { ...empty, milestone: { completed: false, resetAt: null } };
const verified = {
  ...ready, milestone: { completed: true, resetAt: null },
  connection: { id: 'i'.repeat(43), client: 'claude', connectedAt: '2026-12-17T10:00:00.000Z', attempt: 'p'.repeat(43) },
};

const receipt = { ...verified, status: { connected: true, connectedClient: 'claude', initialized: [] } };

test('completion waits for sheet dismissal, survives revocation and logout, and only a newer reset restores setup', async () => {
  const { hints, completions } = device();
  let response: unknown = initial;
  const auth = account(async () => response);
  const cache = createAssistantCache(auth, hints);
  await cache.refresh(workspaceId);
  cache.beginSetup(workspaceId);
  response = verified;
  await cache.refresh(workspaceId, true);
  assert.equal(cache.takeSuccess(), false);
  cache.expectSetup(workspaceId, receipt.connection.attempt);
  cache.endSetup(workspaceId, receipt);
  assert.equal(cache.takeSuccess(), 'Claude');
  assert.equal(cache.takeSuccess(), false);
  response = initial;
  await cache.refresh(workspaceId, true);
  assert.equal(assistantView(cache.snapshot(), workspaceId).completed, true);
  assert.equal(assistantView(cache.snapshot(), workspaceId).hint, false);
  cache.reset();
  await hints.clear();
  assert.deepEqual([...completions.values()], [JSON.stringify(verified.milestone)]);
  assert.equal(await hints.completion({ ...auth, userId: 'other' }, workspaceId), undefined);
  assert.equal(await hints.completion(auth, 'other'), undefined);
  assert.equal(await hints.completion({ ...auth, environment: 'production' }, workspaceId), undefined);
  const cold = createAssistantCache(auth, hints);
  await cold.refresh(workspaceId);
  assert.equal(cold.snapshot().milestone?.completed, true);
  assert.equal(cold.takeSuccess(), false);
  const resetAt = '2026-12-17T11:00:00.000Z';
  response = { ...empty, milestone: { completed: false, resetAt } };
  await cold.refresh(workspaceId, true);
  response = verified;
  await cold.refresh(workspaceId, true);
  assert.equal(cold.snapshot().milestone?.completed, false);
  response = { ...empty, milestone: { completed: true, resetAt },
    assistant: { client: 'claude', connectedAt: '2026-12-17T11:01:00.000Z' } };
  await cold.refresh(workspaceId, true);
  assert.equal(cold.takeSuccess(), 'Claude');
  await cold.refresh(workspaceId, true);
  assert.equal(cold.takeSuccess(), false);
});

test('verified dismissal immediately retires setup and refresh supersedes an in-flight older result', async () => {
  const pending = Promise.withResolvers<unknown>();
  let response: unknown = initial;
  const cache = createAssistantCache(account(async () => response));
  await cache.refresh(workspaceId);
  cache.beginSetup(workspaceId);
  response = pending.promise;
  const old = cache.refresh(workspaceId, true);
  cache.expectSetup(workspaceId, receipt.connection.attempt);
  cache.endSetup(workspaceId, receipt);
  assert.equal(cache.snapshot().milestone?.completed, true);
  assert.equal(cache.takeSuccess(), 'Claude');
  response = verified;
  await cache.refresh(workspaceId, true);
  pending.resolve(initial);
  await old;
  assert.equal(cache.snapshot().milestone?.completed, true);
  assert.equal(cache.takeSuccess(), false);
  cache.reset();
  await cache.refresh(workspaceId);
  assert.equal(cache.takeSuccess(), false);
});

test('only a fresh verified setup earns feedback before launch prefetch returns', async () => {
  const cache = createAssistantCache(account(async () => verified));
  cache.beginSetup(workspaceId);
  cache.expectSetup(workspaceId, receipt.connection.attempt);
  cache.endSetup(workspaceId, receipt);
  assert.equal(cache.takeSuccess(), 'Claude');
  cache.expectSetup(workspaceId, receipt.connection.attempt);
  cache.endSetup(workspaceId, receipt);
  await cache.refresh(workspaceId);
  assert.equal(cache.takeSuccess(), false);
  cache.beginSetup(workspaceId);
  cache.expectSetup(workspaceId, receipt.connection.attempt);
  cache.endSetup(workspaceId, receipt);
  assert.equal(cache.takeSuccess(), false);
});

test('existing verified account never replays feedback or exposes the receipt', async () => {
  let response: unknown = { ...verified, initialized: ['chatgpt'] };
  const cache = createAssistantCache(account(async () => response));
  await cache.refresh(workspaceId);
  assert.equal(cache.takeSuccess(), false);
  const view = assistantView(cache.snapshot(), workspaceId);
  assert.equal(view.status?.connectedClient, 'claude');
  assert.equal(assistantView(cache.snapshot(), 'unrelated').status, undefined);
  assert.ok(!JSON.stringify(cache.snapshot()).includes(verified.connection.id));
  assert.ok(!JSON.stringify(cache.snapshot()).includes(verified.connection.attempt));
  response = { ...empty, milestone: verified.milestone };
  await cache.refresh(workspaceId, true);
  assert.equal(cache.snapshot().milestone?.completed, true);
  assert.equal(cache.snapshot().status?.connectedClient, undefined);
  assert.equal(cache.takeSuccess(), false);
});

test('a lock during browser setup keeps only the incomplete baseline and needs fresh proof on unlock', async () => {
  let response: unknown = initial;
  const auth = account(async () => response);
  const { hints } = device();
  const cache = createAssistantCache(auth, hints);
  await cache.refresh(workspaceId);
  cache.beginSetup(workspaceId);
  cache.reset();
  response = verified;
  const unlocked = createAssistantCache(auth, hints);
  await unlocked.refresh(workspaceId);
  assert.equal(unlocked.takeSuccess(), 'Claude');
  assert.equal(hints.returning(auth, workspaceId), undefined);
  unlocked.reset();
  await unlocked.refresh(workspaceId);
  assert.equal(unlocked.takeSuccess(), false);
});

test('reset and workspace change drop even an unconsumed success before presentation', async () => {
  let response: unknown = initial;
  const cache = createAssistantCache(account(async () => response));
  await cache.refresh(workspaceId);
  response = verified;
  await cache.refresh(workspaceId, true);
  response = { ...verified, workspaceId: 'second' };
  await cache.refresh('second', true);
  assert.equal(cache.takeSuccess(), false);
  cache.reset();
  assert.equal(cache.snapshot().status, undefined);
});

const additional = {
  ...receipt,
  connection: { ...receipt.connection, id: 'j'.repeat(43), client: 'chatgpt', attempt: 'q'.repeat(43) },
  status: { ...receipt.status, connectedClient: 'chatgpt' },
};

test('additional assistant shows one named confirmation for this launch only', async () => {
  let response = verified;
  const cache = createAssistantCache(account(async () => response));
  await cache.refresh(workspaceId);
  cache.beginSetup(workspaceId);
  cache.expectSetup(workspaceId, additional.connection.attempt);
  cache.endSetup(workspaceId, receipt);
  assert.equal(cache.takeSuccess(), false);
  await cache.refresh(workspaceId, true);
  assert.equal(cache.takeSuccess(), false);
  cache.beginSetup(workspaceId);
  cache.expectSetup(workspaceId, additional.connection.attempt);
  cache.endSetup(workspaceId, additional);
  assert.equal(cache.takeSuccess(), 'ChatGPT');
  response = additional;
  await cache.refresh(workspaceId, true);
  assert.equal(cache.takeSuccess(), false);
  cache.beginSetup(workspaceId);
  cache.expectSetup(workspaceId, additional.connection.attempt);
  cache.endSetup(workspaceId, additional);
  assert.equal(cache.takeSuccess(), false);
});

test('returning to the app after pairing is silent until a matching fresh receipt, including after lock', async () => {
  const { hints, completions } = device();
  let response = verified;
  const auth = account(async () => response);
  const cache = createAssistantCache(auth, hints);
  await cache.refresh(workspaceId);
  cache.beginSetup(workspaceId);
  cache.expectSetup(workspaceId, additional.connection.attempt);
  cache.endSetup(workspaceId);
  await cache.refresh(workspaceId, true);
  assert.equal(cache.takeSuccess(), false);
  cache.reset();
  const unlocked = createAssistantCache(auth, hints);
  await unlocked.refresh(workspaceId);
  assert.equal(unlocked.takeSuccess(), false);
  response = additional;
  await unlocked.refresh(workspaceId, true);
  assert.equal(unlocked.takeSuccess(), 'ChatGPT');
  assert.equal(hints.returning(auth, workspaceId), undefined);
  assert.deepEqual([...completions.values()], [JSON.stringify(verified.milestone)]);
  unlocked.reset();
  await unlocked.refresh(workspaceId);
  assert.equal(unlocked.takeSuccess(), false);
});

test('later redemptions outside setup are not confirmation events', async () => {
  let response = verified;
  const cache = createAssistantCache(account(async () => response));
  await cache.refresh(workspaceId);
  cache.beginSetup(workspaceId);
  cache.endSetup(workspaceId);
  response = additional;
  await cache.refresh(workspaceId, true);
  assert.equal(cache.takeSuccess(), false);
});

/** What the phone keeps for this person, workspace by workspace. */
function shelves() {
  const store = createStore();
  let over = false;
  return {
    kept(id: string) {
      assert.equal(over, false, 'after signing out nobody opens it again');
      return store.shelf('staging:' + user.id, id);
    },
    async signOut() { over = true; await store.wipe(); over = false; },
  };
}
const offline = account(async () => { throw new Error('Offline'); });

test('what the server said last is shown after a restart without a connection, and proves nothing', async () => {
  const { kept } = shelves();
  const first = createAssistantCache(account(async () => verified), undefined, kept);
  assert.equal(first.last(workspaceId), undefined);
  await first.refresh(workspaceId);
  // Two minutes later nobody can say whether it still holds. It is shown all the same.
  assert.equal(assistantView(first.snapshot(), workspaceId, Date.now() + 121000).status, undefined);
  assert.equal(assistantState('Claude', first.last(workspaceId))?.connected, true);
  assert.doesNotMatch(JSON.stringify(kept(workspaceId).all('')), new RegExp(verified.connection.id + '|' + verified.connection.attempt));

  const cache = createAssistantCache(offline, undefined, kept);
  for (const look of [false, true]) {
    if (look) await cache.refresh(workspaceId, true);
    assert.equal(assistantState('Claude', cache.last(workspaceId))?.connected, true);
    const { status, completed, hint } = assistantView(cache.snapshot(), workspaceId);
    assert.deepEqual([status, completed, hint], [undefined, undefined, undefined]);
    assert.equal(cache.takeSuccess(), false);
  }
  cache.beginSetup(workspaceId);
  cache.endSetup(workspaceId);
  assert.equal(cache.takeSuccess(), false);
  // Each workspace has its own.
  assert.equal(cache.last('workspace-b'), undefined);
});

test('a newer answer takes the place of the kept one, whatever it says', async () => {
  const { kept } = shelves();
  let response: unknown = verified;
  const cache = createAssistantCache(account(async () => response), undefined, kept);
  const last = () => createAssistantCache(offline, undefined, kept).last(workspaceId);
  await cache.refresh(workspaceId);
  response = { ...empty, milestone: verified.milestone, disconnected: ['claude'] };
  await cache.refresh(workspaceId, true);
  assert.equal(assistantState('Claude', last())?.connected, false);
  // Connected in the browser just now, before any other read.
  cache.beginSetup(workspaceId);
  cache.expectSetup(workspaceId, additional.connection.attempt);
  cache.endSetup(workspaceId, additional);
  assert.equal(assistantState('ChatGPT', last())?.connected, true);
  // From another version of the app.
  kept(workspaceId).set('copy/assistants', { clients: ['claude'] });
  assert.equal(last(), undefined);
});

test('signing out takes the kept answer along, also one that is still on its way', async () => {
  const phone = shelves();
  const pending = Promise.withResolvers<unknown>();
  let response: unknown = verified;
  const cache = createAssistantCache(account(async () => response), undefined, phone.kept);
  await cache.refresh(workspaceId);
  response = pending.promise;
  const late = cache.refresh(workspaceId, true);
  cache.reset();
  const out = phone.signOut();
  pending.resolve(verified);
  await Promise.all([late, out]);
  assert.equal(createAssistantCache(offline, undefined, phone.kept).last(workspaceId), undefined);
});
