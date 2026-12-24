import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Record<string, unknown> }) => void };
class MobileError extends Error {
  readonly status: number;
  constructor(status: number) { super(); this.status = status; }
}
const calls: unknown[][] = [];
let fixture = false;
let limited = false;
let signedIn = true;
const spy = (name: string, value: unknown) => async (...args: unknown[]) => { calls.push([name, ...args]); return value; };
nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async () => {
  if (!signedIn) throw new MobileError(401);
  return { userId: 'u', workspaceId: 'w', role: 'owner', fixture };
} } });
nodeMock.module('@/lib/mobile/deployment', { namedExports: { managedMobileReady: () => true } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => limited } });
nodeMock.module('@/lib/supabase/bearer', { namedExports: { createBearerClient: (token: string) => ({ token }) } });
nodeMock.module('@/lib/mobile/allow', { namedExports: {
  allowOffer: spy('offer', null), allowAlways: spy('create', 'saved'), changeRule: spy('change', 'done'),
  allowRules: spy('list', { canManage: true, pausedAll: false, rules: [] }),
} });
nodeMock.module('../settings/handler', { namedExports: { readBody: (request: Request) => request.json() } });
const { POST } = await import('./route');

const key = { id: 'a', mailboxId: 'b', createdAt: 'c', revision: 1 };
const send = (body: object) => POST(new Request('https://mcpemails.com/api/mobile/allow', {
  method: 'POST', headers: { authorization: 'Bearer own.session.token', 'content-type': 'application/json' }, body: JSON.stringify(body),
}));

test('only exact requests from the signed-in person’s workspace are read', async () => {
  for (const [body, status] of [
    [{ action: 'offer', workspaceId: 'w' }, 400], [{ action: 'other', workspaceId: 'w' }, 400], [{ action: 'toString', workspaceId: 'w' }, 400],
    [{ action: 'create', workspaceId: 'w', ...key, version: 'v', timeZone: 'UTC', recipients: ['x@example.com'] }, 400],
    [{ action: 'pause', workspaceId: 'w', ruleId: 'r', version: 'v', enabled: true }, 400],
    [{ action: 'list', workspaceId: 'other' }, 409],
  ] as const) assert.equal((await send(body)).status, status, JSON.stringify(body));
  assert.equal(calls.length, 0);
});

test('no session, a fixture account or too many writes stop before the rules', async () => {
  signedIn = false;
  assert.equal((await send({ action: 'list', workspaceId: 'w' })).status, 401);
  signedIn = true;
  fixture = true;
  assert.equal((await send({ action: 'list', workspaceId: 'w' })).status, 403);
  fixture = false;
  limited = true;
  assert.equal((await send({ action: 'remove', workspaceId: 'w', ruleId: 'r', version: 'v' })).status, 429);
  limited = false;
  assert.equal(calls.length, 0);
});

test('writes run as the person, and answers carry the account the app checks', async () => {
  const response = await send({ action: 'create', workspaceId: 'w', ...key, version: 'v', timeZone: 'UTC' });
  assert.deepEqual(await response.json(), { user: { id: 'u' }, workspaceId: 'w', result: 'saved' });
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(calls.at(-1)?.[2], { token: 'own.session.token' });
  const changed = await send({ action: 'pause', workspaceId: 'w', ruleId: 'r', version: 'v' });
  assert.deepEqual(await changed.json(), { user: { id: 'u' }, workspaceId: 'w', result: 'done', canManage: true, pausedAll: false, rules: [] });
  assert.deepEqual(await (await send({ action: 'offer', workspaceId: 'w', ...key })).json(), { user: { id: 'u' }, workspaceId: 'w', offer: null });
});
