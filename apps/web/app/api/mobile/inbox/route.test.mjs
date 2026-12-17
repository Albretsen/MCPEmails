import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { NextRequest } from 'next/server';

const user = { id: 'member' };
const workspaceId = 'current-workspace';
const server = { auth: { getUser: async () => ({ data: { user: null } }) } };
let calls, ctx, managed, response, limited;
class MobileError extends Error { constructor(status) { super(); this.status = status; } }
mock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async () => ctx } });
mock.module('@/lib/env/app-env', { namedExports: { managedStagingReady: () => managed } });
mock.module('@/lib/supabase/bearer', { namedExports: { createBearerClient: token => ({ token }) } });
mock.module('@/lib/supabase/server', { namedExports: { createClient: () => server } });
mock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: () => workspaceId } });
mock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => limited } });
mock.module('../settings/handler', { namedExports: { readBody: request => request.json() } });
const { inboxSession } = await import('@/lib/inboxes/session');
const handle = async request => {
  calls.push({ url: request.url, headers: [...request.headers.keys()], account: await inboxSession(request),
    body: request.method === 'POST' ? await request.json() : null });
  return response;
};
mock.module('../../onboarding/detect/route', { namedExports: { GET: handle } });
for (const name of ['imap', 'app-password', 'fastmail-app-password']) {
  mock.module('../../inboxes/' + name + '/route', { namedExports: { POST: handle } });
}
const { POST } = await import('./route.ts');
const send = data => POST(new Request('https://staging.mcpemails.com/api/mobile/inbox', {
  method: 'POST', headers: { Authorization: 'Bearer example', Cookie: 'untrusted', 'Content-Type': 'application/json' },
  body: JSON.stringify({ workspaceId, ...data }),
}));
const body = { email: 'person@example.com', mode: 'imap', appPassword: 'synthetic' };
const connect = { action: 'connect', endpoint: '/api/inboxes/imap', body };
test.beforeEach(() => {
  calls = [];
  managed = true;
  limited = false;
  ctx = { userId: user.id, workspaceId, role: 'owner' };
  response = Response.json({ success: true, email: body.email, password: body.appPassword });
});
test('connection uses only the verified user and bearer, never forwarding cookies or returning secrets', async () => {
  const answer = await send(connect);
  assert.deepEqual(await answer.json(), { user, workspaceId, connected: true });
  assert.equal(answer.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(calls, [{ url: 'https://staging.mcpemails.com/api/inboxes/imap', headers: ['content-type'],
    account: { user, workspaceId, supabase: { token: 'example' } }, body }]);
});
test('web routes cannot be switched to a native session via headers or JSON', async () => {
  const request = new NextRequest('https://example.com', { method: 'POST', headers: { authorization: 'Bearer example',
    'x-mcpemails-mobile': 'settings-v1' }, body: JSON.stringify({ account: { user, workspaceId } }) });
  assert.equal((await inboxSession(request)).status, 401);
});
test('unauthorized accounts, switched workspace, fixture and other deployments cannot initiate connections', async () => {
  assert.equal((await send({ ...connect, workspaceId: 'other' })).status, 409);
  ctx.role = 'viewer';
  assert.equal((await send(connect)).status, 403);
  ctx.role = 'owner';
  ctx.fixture = true;
  assert.equal((await send(connect)).status, 403);
  managed = false;
  assert.equal((await send(connect)).status, 404);
  assert.equal(calls.length, 0);
});
test('accepts a domain only for provider detection and rejects route injection or billing overrides', async () => {
  for (const invalid of [{ action: 'detect', domain: body.email }, { action: 'detect', domain: 'example.com', email: body.email },
    { ...connect, body: { ...body, approval: 'bad' } }, { ...connect, endpoint: 'constructor' },
    { ...connect, body: { ...body, mode: 'smtp' } }]) assert.equal((await send(invalid)).status, 400);
  assert.equal(calls.length, 0);
  const detection = { kind: 'imap' };
  response = Response.json({ detection });
  assert.deepEqual(await (await send({ action: 'detect', domain: 'example.com' })).json(), { user, workspaceId, detection });
  assert.ok(calls[0].url.endsWith('/api/onboarding/detect?domain=example.com'));
});
test('rate limit and provider failures only expose safe issues', async () => {
  limited = true;
  assert.deepEqual(await (await send(connect)).json(), { user, workspaceId, issue: 'rate' });
  assert.equal(calls.length, 0);
  limited = false;
  response = Response.json({ error: body.appPassword, error_code: 'auth_failed' }, { status: 422 });
  assert.deepEqual(await (await send(connect)).json(), { user, workspaceId, issue: 'password' });
});
