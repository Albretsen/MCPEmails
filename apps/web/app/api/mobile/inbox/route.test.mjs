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

const records = new Map();
let session = 'browser-session';
const marker = { web: true, session: 'native-session', user: user.id, source: session, workspace: workspaceId, attempt: 'a'.repeat(43), expires: Date.now() + 60000 };
server.auth.getClaims = async () => ({ data: { claims: { role: 'authenticated', session_id: session, sub: user.id } } });
mock.module('@vercel/functions', { namedExports: { getCache: () => ({ set: (k, v) => records.set(k, v), get: k => records.get(k) }) } });
mock.module('@/lib/mobile/assistant-attempt', { namedExports: {
  readMarker: raw => raw === 'ok' ? marker : undefined,
  connectionId: (...parts) => JSON.stringify(parts),
} });
mock.module('../../inboxes/[id]/check/route', { namedExports: { POST: async req => {
  const account = await inboxSession(req);
  assert.equal(account.user.id, user.id);
  assert.equal(account.workspaceId, workspaceId);
  return Response.json({ ok: true, lastError: 'private' });
} } });
const { recordInbox } = await import('@/lib/mobile/inbox-receipt');
const { POST: mailbox } = await import('../mailbox/route.ts');
const boxId = 'box';
const manage = data => mailbox(new Request('https://staging.mcpemails.com/api/mobile/mailbox', {
  method: 'POST', headers: { Authorization: 'Bearer example', 'Content-Type': 'application/json' },
  body: JSON.stringify({ workspaceId, mailboxId: boxId, ...data }),
}));
function configure() {
  const box = { id: boxId, email_address: 'me@example.org', display_name: 'Name', draft_editor_hidden: true,
    visibility: 'private', owner_user_id: user.id, updated_at: 'original' };
  const workspace = { draft_editor_enabled: true, draft_editor_hidden: false };
  ctx.sessionId = marker.session;
  ctx.inboxIds = [boxId];
  ctx.db = { from(table) {
    const chain = {
      select: () => chain, eq: () => chain, is: () => chain, in: () => chain,
      then(resolve) { resolve({ data: [box] }); },
      single: () => ({ data: workspace }), maybeSingle: () => ({ data: box }),
      update: fields => { if (table === 'inboxes') Object.assign(box, fields); return chain; },
    };
    return chain;
  } };
  return { box, workspace };
}
test('mailbox controls require visible managed rows and never echo provider messages', async () => {
  const { box } = configure();
  const input = { action: 'check' };
  assert.equal((await manage({ ...input, workspaceId: 'switched' })).status, 409);
  assert.equal((await manage({ ...input, mailboxId: 'other' })).status, 403);
  box.owner_user_id = 'other';
  assert.equal((await manage(input)).status, 403);
  box.owner_user_id = user.id;
  ctx.role = 'viewer';
  assert.equal((await manage(input)).status, 403);
  ctx.role = 'owner';
  assert.deepEqual(await (await manage(input)).json(), { user, workspaceId, mailboxId: boxId, health: 'healthy' });
  limited = true;
  assert.equal((await manage(input)).status, 429);
  ctx.fixture = true;
  assert.equal((await manage(input)).status, 403);
});
test('sender normalization, stale updates and draft rollout match dashboard policy', async () => {
  const { box, workspace } = configure();
  const sender = { action: 'sender', name: 'Example\n<team>', previous: 'Name' };
  assert.equal((await manage(sender)).status, 200);
  assert.equal(box.display_name, 'Exampleteam');
  assert.equal((await manage(sender)).status, 409);
  const draft = { action: 'draft', previous: false, showDraft: true };
  workspace.draft_editor_hidden = true;
  assert.equal((await manage(draft)).status, 400);
  workspace.draft_editor_hidden = false;
  assert.equal((await manage(draft)).status, 200);
  assert.equal(box.draft_editor_hidden, false);
});
test('a mobile receipt requires a matching browser session, app session, attempt and active mailbox', async () => {
  const { box } = configure();
  const verify = async (attempt = marker.attempt) => (await (await manage({ action: 'verify', attempt })).json()).mailboxId;
  session = 'wrong-browser';
  await recordInbox('ok', user.id, workspaceId, box.email_address);
  assert.equal(await verify(), undefined);
  session = marker.source;
  await recordInbox('ok', user.id, workspaceId, box.email_address);
  assert.equal(await verify(), boxId);
  assert.equal(await verify('b'.repeat(43)), undefined);
  ctx.sessionId = 'another-session';
  assert.equal(await verify(), undefined);
  ctx.sessionId = marker.session;
  box.email_address = 'another@example.org';
  assert.equal(await verify(), undefined);
});
