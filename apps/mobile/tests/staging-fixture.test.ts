import assert from 'node:assert/strict';
import { request } from 'node:http';
import test from 'node:test';
import { loginFixture, type FixtureSession } from '../scripts/fixture-auth.ts';
import { fixtureServer } from '../scripts/staging-fixture.ts';
import { developmentLogin } from '../src/auth/developmentLogin.ts';
import { hosted, prepareAccount } from '../src/auth/accountTransport.ts';
import { canUseFixture, loopbackBundle, openFixture } from '../src/auth/fixtureClient.ts';

const jwt = (payload: object) => 'mock.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.test';
const account = {
  email: 'mobile@fixture.invalid', password: 'synthetic-fixture-only',
  projectRef: 'eustaging', anonKey: jwt({ role: 'anon' }),
  userId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  workspaceId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  inboxIds: ['cccccccc-cccc-cccc-cccc-cccccccccccc'],
};
function response(url: string, data: unknown, status = 200) {
  const result = new Response(typeof data === 'string' ? data : JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json', 'x-mcpemails-fixture': 'v1' },
  });
  Object.defineProperty(result, 'url', { value: url });
  return result;
}

test('Mac refuses unrelated accounts, privileged keys and stale projects before network access', async () => {
  let calls = 0;
  for (const value of [
    { email: 'other@example.com' }, { projectRef: 'prod' }, { password: '' },
    { anonKey: jwt({ role: 'service_role' }) }, { anonKey: jwt({ role: 'anon', ref: 'other' }) },
    { inboxIds: [] }, { inboxIds: ['*'] },
  ]) {
    await assert.rejects(loginFixture(() => JSON.stringify({ ...account, ...value }), async () => {
      calls++;
      throw Error();
    }));
  }
  assert.equal(calls, 0);
});

test('Mac pins EU before sending credentials, verifies grant identity, revokes mismatches', async () => {
  for (const mode of ['redirect', 'marker', 'identity']) {
    const calls: string[] = [];
    await assert.rejects(loginFixture(() => JSON.stringify(account), async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, 'https://staging.mcpemails.com');
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.credentials, 'omit');
      calls.push(url.pathname);
      if (calls.length === 1) {
        assert.equal(init?.body, undefined);
        return response(mode === 'redirect' ? 'https://example.org' : url.href,
          mode === 'marker' ? 'incorrect' : 'eu-staging:staging.mcpemails.com');
      }
      if (calls.length === 2) {
        assert.deepEqual(JSON.parse(String(init?.body)), { email: account.email, password: account.password });
        return response(url.href, {
          user: { id: account.userId, email: 'other@example.com' },
          access_token: jwt({ role: 'authenticated', sub: account.userId, session_id: account.inboxIds[0], exp: 4102444800 }),
        });
      }
      assert.equal(url.search, '?scope=local');
      return response(url.href, {});
    }), /Staging fixture unavailable/);
    assert.deepEqual(calls, ['/.well-known/eu-staging', ...(mode === 'identity' ? ['/auth/v1/token', '/auth/v1/logout'] : [])]);
  }
});

test('loopback accepts only native requests, server identity and individually revocable sessions', async t => {
  let valid = true;
  let logins = 0;
  let revocations = 0;
  let current: (() => boolean) | undefined;
  const server = fixtureServer(async input => {
    assert.equal(input.userId, account.userId);
    current = input.isCurrent;
    assert.ok(current());
    return { status: 200, body: { ok: true } };
  }, async () => {
    logins++;
    return {
      scope: { userId: account.userId } as FixtureSession['scope'],
      expiresAt: Date.now() + 30000,
      current: async () => valid,
      revoke: async () => { revocations++; },
    };
  });
  t.after(() => server.close());
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  function send(method: string, path: string, headers: Record<string, string> = {}, body = '') {
    return new Promise<{ status: number; body: Record<string, string> }>((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path, method, headers: {
        'X-MCPEmails-Fixture': 'v1', 'Content-Type': 'application/json', 'Content-Length': String(body.length), ...headers,
      } }, res => {
        let text = '';
        res.on('data', chunk => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode!, body: JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end(body);
    });
  }
  for (const header of ['Origin', 'Host', 'Cookie', 'Referer', 'Sec-Fetch-Site', 'X-Forwarded-For', 'X-MCPEmails-Fixture']) {
    assert.equal((await send('POST', '/session', { [header]: 'invalid' }, '{}')).status, 403);
  }
  assert.equal((await send('POST', '/session', {}, '{"email":"other"}')).status, 400);
  assert.equal((await send('GET', '/session')).status, 404);
  assert.equal((await send('GET', '/settings')).status, 401);
  assert.equal((await send('GET', '/settings', { Authorization: 'Bearer ' + 'x'.repeat(43) })).status, 401);
  assert.equal(logins, 0);
  async function signIn() {
    const result = await send('POST', '/session', {}, '{}');
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(result.body).sort(), ['capability', 'expiresAt', 'userId']);
    return { Authorization: 'Bearer ' + result.body.capability };
  }
  const [first, second] = await Promise.all([signIn(), signIn()]);
  assert.notDeepEqual(first, second);
  assert.equal((await send('GET', '/settings', first)).status, 200);
  assert.equal((await send('DELETE', '/session', first)).status, 200);
  assert.equal(current?.(), false);
  assert.equal((await send('GET', '/settings', first)).status, 401);
  assert.equal((await send('GET', '/settings', second)).status, 200);
  valid = false;
  assert.equal((await send('GET', '/settings', second)).status, 401);
  assert.equal(revocations, 2);
});

test('native fixture only opens in staging development and rejects redirects, malformed sessions and other paths', async () => {
  assert.ok(canUseFixture(true, 'staging', 'ios'));
  assert.ok(canUseFixture(true, 'staging', 'android'));
  assert.equal(canUseFixture(false, 'staging', 'ios'), false);
  assert.equal(canUseFixture(true, 'production', 'ios'), false);
  assert.equal(canUseFixture(true, 'staging', 'web'), false);
  const grant = { userId: account.userId, capability: 'a'.repeat(43), expiresAt: Date.now() + 60000 };
  await assert.rejects(openFixture(async () => response('https://example.com/session', grant), () => {}));
  await assert.rejects(openFixture(async url => response(String(url), {}), () => {}));
  let ended = 0;
  const calls: string[] = [];
  const session = await openFixture(async (input, init) => {
    const url = String(input);
    assert.equal(init?.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(new URL(url).origin, 'http://127.0.0.1:55473');
    const headers = new Headers(init.headers);
    calls.push(init.method!);
    if (init.method === 'POST') {
      assert.equal(headers.has('authorization'), false);
      assert.equal(init.body, '{}');
      return response(url, grant);
    }
    assert.equal(headers.get('authorization'), 'Bearer ' + grant.capability);
    return response(url, {}, init.method === 'GET' ? 401 : 200);
  }, () => { ended++; });
  assert.ok(!JSON.stringify(session).includes(grant.capability));
  await assert.rejects(session.request('https://example.com/settings'));
  await assert.rejects(session.request('/settings'), { status: 401 });
  await assert.rejects(session.request('/settings'), { status: 401 });
  session.signOut();
  assert.equal(ended, 1);
  assert.deepEqual(calls, ['POST', 'GET', 'DELETE']);
});

test('only a verified, active owner receives a session and resetting the Mac fixture invalidates it', async () => {
  let raw = JSON.stringify(account);
  let owner = false;
  let active = true;
  const user = { id: account.userId, email: account.email };
  const token = jwt({ role: 'authenticated', sub: user.id, session_id: account.inboxIds[0], exp: 4102444800 });
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === '/.well-known/eu-staging') return response(url.href, 'eu-staging:staging.mcpemails.com');
    if (url.pathname === '/auth/v1/token') return response(url.href, { user, access_token: token });
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + token);
    switch (url.pathname) {
      case '/auth/v1/user': return response(url.href, user);
      case '/auth/v1/logout': return response(url.href, {});
      case '/rest/v1/rpc/get_current_user_sessions': return response(url.href, active ? [{ id: account.inboxIds[0] }] : []);
      case '/rest/v1/workspace_members':
        return response(url.href, { workspace_id: account.workspaceId, role: owner ? 'owner' : 'member' });
      case '/rest/v1/workspaces': return response(url.href, { id: account.workspaceId, owner_id: user.id });
      default: throw Error();
    }
  };
  await assert.rejects(loginFixture(() => raw, transport));
  owner = true;
  const session = await loginFixture(() => raw, transport);
  assert.equal(await session.current(), true);
  active = false;
  assert.equal(await session.current(), false);
  active = true;
  raw = JSON.stringify({ ...account, password: 'synthetic-rotated-password' });
  assert.equal(await session.current(), false);
});


test('development sign-in restores, rotates, locks and signs out with the shared session controller', async () => {
  let opened = 0;
  let closed = 0;
  let unavailable = true;
  const { controller, request } = developmentLogin(async (url, init) => {
    if (unavailable) throw new Error();
    if (init?.method === 'POST') return response(String(url), {
      userId: account.userId, capability: String(++opened).repeat(43), expiresAt: Date.now() + 900000,
    });
    if (init?.method === 'DELETE') closed++;
    return response(String(url), { user: { id: account.userId } });
  }, async () => true);
  await controller.retry();
  assert.equal(controller.snapshot().status, 'offline');
  unavailable = false;
  await controller.retry();
  assert.equal(controller.snapshot().status, 'signedIn');
  assert.equal(controller.snapshot().userId, account.userId);
  assert.equal(controller.snapshot().newAccount, false);
  await request('/settings/approval', { method: 'PATCH', body: {} });
  await controller.checkExpiry(Date.now() + 890000);
  assert.equal(opened, 2);
  assert.equal(closed, 1);
  await controller.setLockEnabled(true);
  controller.background(Date.now());
  await assert.rejects(request('/settings'));
  await controller.foreground(Date.now() + 65000);
  assert.equal(controller.snapshot().status, 'locked');
  await controller.unlock();
  await controller.signOut();
  assert.equal(controller.snapshot().status, 'signedOut');
  assert.equal(closed, opened);
  await assert.rejects(request('/settings'));
});

test('ordinary requests only send a bearer after a pinned anonymous capability probe and check user identity', async () => {
  let sent = 0;
  let id = account.workspaceId;
  let enabled = false;
  let current = true;
  const transport: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.credentials, 'omit');
    const authorized = new Headers(init?.headers).has('authorization');
    if (authorized) sent++;
    // Android sends no language by itself, and the server words some review text.
    if (authorized) assert.equal(new Headers(init?.headers).get('accept-language'), 'en');
    const result = response(String(url), { user: { id } }, authorized ? 200 : 401);
    if (enabled) result.headers.set('x-mcpemails-mobile', 'settings-v1');
    return result;
  };
  const run = (path = '/settings') => hosted(transport, account.userId, 'local', () => current, path);
  await assert.rejects(run());
  enabled = true;
  await assert.rejects(run('/session'));
  assert.equal(sent, 0);
  await assert.rejects(run());
  id = account.userId;
  await run();
  current = false;
  await assert.rejects(run());
  assert.equal(sent, 2);
});

test('LAN and embedded bundles never attempt automatic Mac loopback login', () => {
  assert.ok(loopbackBundle('http://127.0.0.1:8087/index.bundle'));
  assert.ok(loopbackBundle('http://localhost:8087/index.bundle'));
  for (const url of [undefined, 'file:///main.jsbundle', 'http://192.168.1.1:8087/',
    'http://localhost.example.org/', 'http://127.0.0.1:8087@example.org/']) {
    assert.equal(loopbackBundle(url), false);
  }
});

test('only current verified account denials invalidate a session, including event requests', async () => {
  for (const mode of ['expired', 'lost', 'events', 'review', 'stale review', 'forbidden edit', 'unmarked', 'offline', 'aborted', 'old']) {
    let lost = 0;
    let active = true;
    const controller = new AbortController();
    const transport: typeof fetch = async (url, init) => {
      const request = new Headers(init?.headers).has('authorization');
      const result = response(String(url), {}, !request || mode === 'expired' ? 401 : mode === 'offline' ? 503 : mode === 'stale review' ? 409 : 403);
      if (!request || mode !== 'unmarked') result.headers.set('x-mcpemails-mobile', 'settings-v1');
      if (request && mode === 'aborted') controller.abort();
      if (request && mode === 'old') active = false;
      return result;
    };
    const edit = mode === 'forbidden edit';
    const review = mode === 'review' || mode === 'stale review';
    const path = review ? '/settings/review' : edit ? '/settings/approval' : mode === 'events' ? '/events' : '/settings';
    await assert.rejects(hosted(transport, account.userId, 'test', () => active, path, {
      method: review ? 'POST' : edit ? 'PATCH' : 'GET', signal: controller.signal, onEvent: () => {},
    }, () => { lost++; }));
    assert.equal(lost, ['expired', 'lost', 'events', 'review'].includes(mode) ? 1 : 0, mode);
  }
});

test('cold boot and the first concurrent reads share an anonymous probe and recheck account validity', async () => {
  let probes = 0, sent = 0;
  const release = Promise.withResolvers<void>();
  const transport: typeof fetch = async (url, init) => {
    const authorized = new Headers(init?.headers).has('authorization');
    if (authorized) sent++;
    else { probes++; await release.promise; }
    const result = response(String(url), { user: { id: account.userId } }, authorized ? 200 : 401);
    result.headers.set('x-mcpemails-mobile', 'settings-v1');
    return result;
  };
  const probe = prepareAccount(transport);
  const first = hosted(transport, account.userId, 'test', () => true, '/settings');
  const cancel = new AbortController();
  const second = hosted(transport, account.userId, 'test', () => true, '/settings', { signal: cancel.signal });
  cancel.abort();
  assert.deepEqual([probes, sent], [1, 0]);
  release.resolve();
  assert.equal(await probe, true);
  await first;
  await assert.rejects(second, /unavailable/);
  assert.deepEqual([probes, sent], [1, 1]);
});

test('native setup endpoints accept only pinned hosted requests with a matching user', async () => {
  const seen: string[] = [];
  let id = account.userId;
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://staging.mcpemails.com');
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.credentials, 'omit');
    const probe = url.pathname === '/api/mobile/settings';
    if (!probe) seen.push(init?.method + ' ' + url.pathname);
    const reply = response(url.href, { user: { id } }, probe ? 401 : 200);
    reply.headers.set('x-mcpemails-mobile', 'settings-v1');
    return reply;
  };
  await assert.rejects(hosted(transport, account.userId, 'local', () => true, '/inbox', { method: 'POST' }));
  assert.deepEqual(seen, []);
  for (const [path, method] of [['/assistant', 'GET'], ['/consent', 'POST'], ['/allow', 'POST'], ['/formatted', 'POST'], ['/settings/review', 'POST']] as const) {
    const run = (verb: 'GET' | 'POST') => hosted(transport, account.userId, 'local', () => true, path, { method: verb });
    await assert.rejects(run(method === 'GET' ? 'POST' : 'GET'));
    await run(method);
    id = 'different';
    await assert.rejects(run(method));
    id = account.userId;
    assert.deepEqual(seen.splice(0), Array(2).fill(method + ' /api/mobile' + path));
  }
});
