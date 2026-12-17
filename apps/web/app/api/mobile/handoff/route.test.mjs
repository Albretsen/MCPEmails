import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

const origin = 'https://staging.mcpemails.com';
const endpoint = origin + '/api/mobile/handoff';
const project = 'wwsstwvvkjfqmuuasecu';
const cookieName = 'sb-' + project + '-auth-token';
const token = 'header.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url') + '.signature';
const user = { id: 'test-owner', email: 'owner@example.invalid', email_confirmed_at: '2026-01-01', app_metadata: {} };
const workspace = 'test-workspace';
const session = 'test-session';
const grants = new Map();
Object.assign(process.env, {
  APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: origin,
  NEXT_PUBLIC_SUPABASE_URL: 'https://' + project + '.supabase.co', ENCRYPTION_KEY: '10'.repeat(32),
  EMAIL_RECIPIENT_ALLOWLIST: user.email, VERCEL_REGION: 'arn1', EU_SELF_HOSTED: '0', EU_DIRECT_STAGING: '0',
});
let browser, revoked, active, fixture;
const server = {
  auth: {
    async getUser() { return { data: { user: browser } }; },
    async getClaims() { return { data: { claims: { sub: browser.id, session_id: session, role: 'authenticated' } } }; },
  },
  async rpc() { return { data: revoked ? [] : [{ id: session }] }; },
};
mock.module('@/lib/mobile/auth', { namedExports: {
  MobileError: class extends Error { constructor(status) { super(); this.status = status; } },
  admit: () => false,
  mobileContext: async request => {
    assert.equal(request.headers.get('authorization'), 'Bearer ' + token);
    if (revoked) throw Error();
    return { userId: user.id, sessionId: session, workspaceId: active, fixture };
  },
} });
mock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: async () => active } });
mock.module('@/lib/supabase/server', { namedExports: { createClient: async () => server } });
mock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => ({
  async rpc(name, { p_key: key, p_sealed: value }) {
    assert.equal(name, 'mobile_browser_handoff');
    assert.match(key, /^[0-9a-f]{64}$/);
    if (value) {
      assert.ok(!value.includes(token));
      grants.set(key, value);
      return { data: 'ok' };
    }
    const data = grants.get(key) ?? null;
    grants.delete(key);
    return { data };
  },
}) } });
mock.module('@/lib/supabase/bearer', { namedExports: { createBearerClient: () => ({
  auth: { getUser: async () => ({ data: { user } }) },
  rpc: server.rpc,
  from(table) {
    return {
      select() { return this; }, eq() { return this; }, is() { return this; },
      order() { return this; }, limit() { return this; },
      async maybeSingle() { return { data: { id: table === 'users' ? user.id : active, workspace_id: active } }; },
    };
  },
}) } });
const { GET, POST } = await import('./route.ts');
const { applyBrowserGrant, browserCookie, pairCookie } = await import('@/lib/mobile/browser');

test.beforeEach(() => {
  browser = null;
  active = workspace;
  revoked = fixture = false;
  grants.clear();
});
function issue(body) {
  return POST(new Request(endpoint, { method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token } }));
}
async function pair(target = 'mailbox') {
  const start = await GET(new NextRequest(endpoint + '?pair=' + 'N'.repeat(43)));
  const callback = new URL(start.headers.get('location'));
  assert.equal(callback.origin, 'null');
  assert.equal(callback.protocol, 'mcpemails-dev:');
  assert.equal(callback.pathname, '/paired');
  const proof = callback.searchParams.get('proof');
  const secret = start.cookies.get(pairCookie).value;
  assert.ok(!callback.href.includes(secret));
  const response = await issue({ target, workspaceId: workspace, proof });
  const result = await response.json();
  assert.equal(result.paired, true);
  for (const v of [user.id, workspace, token, session, proof, secret]) assert.ok(!result.context.includes(v));
  const url = endpoint + '?context=' + result.context;
  return { url, redeem: () => GET(new NextRequest(url, { headers: { Cookie: pairCookie + '=' + secret } })) };
}

test('the link alone cannot sign in, and only one browser redemption succeeds', async () => {
  const { url, redeem } = await pair();
  const unpaired = await GET(new NextRequest(url));
  assert.equal(new URL(unpaired.headers.get('location')).pathname, '/login');
  assert.equal(unpaired.cookies.has(browserCookie), false);
  const results = await Promise.all([redeem(), redeem()]);
  assert.equal(results.filter(r => r.cookies.has(browserCookie)).length, 1);
  const granted = results.find(r => r.cookies.has(browserCookie));
  assert.equal(granted.headers.get('location'), origin + '/dashboard/inboxes');
  assert.equal(granted.headers.get('x-frame-options'), 'DENY');
  assert.match(granted.headers.get('set-cookie'), /Secure.*HttpOnly|HttpOnly.*Secure/i);
  assert.ok(!granted.headers.get('set-cookie').includes(token));
});

test('existing browser sessions must match both account and workspace', async () => {
  const { context } = await (await issue({ target: 'security', workspaceId: workspace })).json();
  const check = async value => (await GET(new NextRequest(endpoint + '?context=' + value))).headers.get('location');
  const refused = origin + '/auth/error?reason=mobile_context';
  browser = user;
  assert.equal(await check(context), origin + '/dashboard/security');
  assert.equal(await check(context.replace('security', 'keys')), refused);
  active = 'other';
  assert.equal(await check(context), refused);
  active = workspace;
  browser = { ...user, id: 'wrong' };
  assert.equal(await check(context), refused);
  browser = user;
  revoked = true;
  assert.equal(await check(context), refused);
});

test('invalid destinations, fixtures, revoked mobile sessions and framed pairing fail closed', async () => {
  for (const target of ['__proto__', 'https://example.invalid', 'billing']) {
    assert.ok(!(await issue({ target, workspaceId: workspace })).ok);
  }
  assert.ok(!(await issue({ target: 'keys', workspaceId: 'other' })).ok);
  const framed = await GET(new NextRequest(endpoint + '?pair=' + 'X'.repeat(43), { headers: { 'Sec-Fetch-Dest': 'iframe' } }));
  assert.equal(framed.cookies.has(pairCookie), false);
  fixture = true;
  assert.ok(!(await issue({ target: 'keys', workspaceId: workspace })).ok);
  fixture = false;
  const { redeem } = await pair();
  revoked = true;
  assert.equal((await redeem()).cookies.has(browserCookie), false);
});

test('only the paired surface gets a nonrenewable internal session, revoked or wrong workspace fails closed', async () => {
  const { redeem } = await pair();
  const cookie = (await redeem()).cookies.get(browserCookie);
  const read = async (path, method = 'GET', extra = {}, suffix = '') => {
    const req = new NextRequest(origin + path, { method, headers: { Cookie: cookie.name + '=' + cookie.value + suffix, ...extra } });
    await applyBrowserGrant(req);
    return req.cookies.get(cookieName)?.value;
  };
  const stored = await read('/dashboard/inboxes');
  const payload = JSON.parse(Buffer.from(stored.slice(7), 'base64url').toString());
  assert.equal(payload.refresh_token, '');
  assert.equal(payload.access_token, token);
  assert.equal(await read('/api/user/delete-account', 'DELETE', { origin }), undefined);
  assert.equal(await read('/dashboard/inboxes', 'POST', { origin, 'next-action': 'unrelated' }), undefined);
  assert.equal(await read('/api/inboxes', 'POST', { origin: 'https://example.invalid' }), undefined);
  assert.equal(await read('/dashboard/inboxes', 'GET', {}, '; ' + cookieName + '=existing'), 'existing');
  active = 'other';
  assert.equal(await read('/dashboard/inboxes'), undefined);
  active = workspace;
  revoked = true;
  assert.equal(await read('/dashboard/inboxes'), undefined);
});
