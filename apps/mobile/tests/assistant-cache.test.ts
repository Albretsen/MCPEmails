import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { assistantHints, assistantView, createAssistantCache } from '../src/onboarding/assistantCache.ts';
import { AccountAccessLost } from '../src/auth/accountTransport.ts';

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
  const hints = assistantHints({
    get: async () => saved,
    set: async value => { saved = value; },
    remove: async () => { saved = null; },
    digest: async value => createHash('sha256').update(value).digest('hex'),
  });
  return { hints, saved: () => saved };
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
