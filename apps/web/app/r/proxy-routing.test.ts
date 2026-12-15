// ---------------------------------------------------------------------------
// /r/<code> reaches its route handler through apps/web/proxy.ts.
//
// The proxy sends every path it recognises as a marketing page to next-intl,
// which rewrites it under [locale] and strips Set-Cookie. A referral link
// swallowed that way would lose the very cookie it exists to set. This pins
// that /r/<code> is NOT a localized route (it goes to the Supabase session
// branch, which passes the handler's response through untouched) and that the
// proxy's matcher runs on it at all.
//
// Run: npm run test:referrals-server
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown>; defaultExport?: unknown }) => void;
};

const routed: string[] = [];
const publicRequests: Request[] = [];

nodeMock.module('next-intl/middleware', {
  defaultExport: () => (req: Request) => {
    publicRequests.push(req);
    routed.push('intl');
    return new Response(null, { status: 200 });
  },
});
nodeMock.module('@/lib/supabase/middleware', {
  namedExports: {
    updateSession: async () => {
      routed.push('session');
      return new Response(null, { status: 200 });
    },
    signedInDashboardRedirect: async () => null,
  },
});

const { default: proxy, config } = await import('../../proxy.ts');

function request(path: string) {
  const url = new URL(`https://mcpemails.test${path}`);
  return {
    method: 'GET',
    url: url.toString(),
    nextUrl: url,
    headers: new Headers(),
    cookies: { get: () => undefined, getAll: () => [] },
  };
}

async function route(path: string): Promise<string> {
  routed.length = 0;
  await proxy(request(path) as unknown as Parameters<typeof proxy>[0]);
  return routed.join(',');
}

test('/r/<code> goes to the session branch, never to next-intl', async () => {
  assert.equal(await route('/r/ABCD2345'), 'session');
  assert.equal(await route('/r/abcd-2345'), 'session');
});

test('control: the home page and a localized page do go to next-intl', async () => {
  assert.equal(await route('/pricing'), 'intl');
  assert.equal(await route('/nb'), 'intl');
});

test('the proxy matcher runs on /r/<code>', () => {
  const pattern = new RegExp(`^${config.matcher[0]}$`);
  assert.ok(pattern.test('/r/ABCD2345'));
});

test('staging accepts session work only on EU middleware instances', async (t) => {
  const original = process.env;
  process.env = { ...original, APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging' };
  t.after(() => { process.env = original; });
  const invoke = (req: ReturnType<typeof request>) => proxy(req as unknown as Parameters<typeof proxy>[0]);
  for (const region of ['arn1', 'cdg1', 'dub1', 'fra1']) {
    process.env.VERCEL_REGION = region;
    routed.length = 0;
    const res = await invoke(request('/dashboard/settings'));
    assert.equal(res.headers.get('x-staging-proxy-region'), region);
    assert.deepEqual(routed, ['session']);
  }

  routed.length = 0;
  for (const region of ['iad1', 'lhr1', 'unrecognised', '']) {
    process.env.VERCEL_REGION = region;
    for (const path of ['/dashboard', '/authorize', '/login', '/auth/gmail/callback?code=secret', '/api/inboxes/imap', '/api/internal/invoices/dispatch']) {
      const req = request(path);
      req.headers.set('x-vercel-region', 'arn1');
      req.headers.set('x-region', 'eu-central-1');
      Object.defineProperty(req, 'cookies', { get: () => assert.fail('read cookies before region check') });
      const res = await invoke(req);
      assert.equal(res.status, 503);
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      assert.equal(res.headers.get('x-staging-proxy-region'), region || 'unknown');
      assert.equal(res.headers.has('set-cookie'), false);
    }
  }
  assert.deepEqual(routed, []);

  const page = request('/de/pricing?code=secret');
  page.headers.set('cookie', 'sb-test=private');
  page.headers.set('authorization', 'Bearer secret');
  const response = await invoke(page);
  assert.equal(response.status, 200);
  assert.deepEqual(routed, ['intl']);
  assert.equal(publicRequests.at(-1)?.url, 'https://mcpemails.test/de/pricing');
  assert.equal(publicRequests.at(-1)?.headers.has('cookie'), false);
  assert.equal(publicRequests.at(-1)?.headers.has('authorization'), false);
  assert.ok(response.headers.has('content-security-policy'));
  assert.equal(response.headers.has('set-cookie'), false);
  page.method = 'POST';
  assert.equal((await invoke(page)).status, 503);

  for (const path of ['/api/automations/preview/health', '/api/stripe/webhook', '/api/webhooks/resend']) {
    const req = request(path);
    req.method = path.endsWith('/health') ? 'GET' : 'POST';
    assert.equal((await invoke(req)).headers.get('x-middleware-next'), '1');
    const query = request(path + '?code=private');
    query.method = req.method;
    assert.equal((await invoke(query)).status, 503);
    for (const key of ['cookie', 'authorization', 'proxy-authorization']) {
      req.headers.set(key, 'private');
      assert.equal((await invoke(req)).status, 503);
      req.headers.delete(key);
    }
  }
  assert.deepEqual(routed, ['intl']);
  process.env.APP_ENV = process.env.NEXT_PUBLIC_APP_ENV = 'production';
  assert.equal(await route('/dashboard'), 'session');
});

test('direct TLS uses the shared session handler only on its configured host', async t => {
  const previous = process.env;
  const origin = 'https://localhost:18443';
  process.env = { ...previous, APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', EU_SELF_HOSTED: '1',
    NEXT_PUBLIC_APP_URL: origin, NEXT_PUBLIC_SUPABASE_URL: origin };
  delete process.env.VERCEL;
  delete process.env.VERCEL_REGION;
  t.after(() => { process.env = previous; });
  routed.length = 0;
  const invoke = (host: string, proto: string) => {
    const req = request('/dashboard');
    req.headers.set('host', host);
    req.headers.set('x-forwarded-proto', proto);
    return proxy(req as unknown as Parameters<typeof proxy>[0]);
  };
  assert.equal((await invoke('localhost:18443', 'https')).status, 200);
  assert.equal((await invoke('other.test', 'https')).status, 503);
  assert.equal((await invoke('localhost:18443', 'http')).status, 503);
  process.env.VERCEL_REGION = 'arn1';
  assert.equal((await invoke('localhost:18443', 'https')).status, 503);
  assert.deepEqual(routed, ['session']);
});


test('direct staging needs server configuration and the canonical TLS ingress', async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  const host = 'staging.mcpemails.com';
  const env = {
    NODE_ENV: original.NODE_ENV, APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', EU_DIRECT_STAGING: '1',
    NEXT_PUBLIC_APP_URL: 'https://' + host, NEXT_PUBLIC_SUPABASE_URL: 'https://' + host,
    SUPABASE_URL: 'http://backend:8080',
  };
  const invoke = (headers = {}) => {
    const req = request('/dashboard');
    req.headers = new Headers({
      host, 'x-forwarded-host': host, 'x-forwarded-proto': 'https',
      'x-vercel-region': 'arn1', 'x-region': 'eu-central-1', 'x-eu-direct-staging': '1',
      ...headers,
    });
    return proxy(req as unknown as Parameters<typeof proxy>[0]);
  };
  routed.length = 0;
  process.env = env;
  assert.equal((await invoke()).headers.get('x-staging-proxy-region'), 'direct-de');
  for (const headers of [
    { host: 'other.invalid' }, { 'x-forwarded-proto': 'http' },
    { 'x-forwarded-host': 'other.invalid' }, { forwarded: 'host=other.invalid' },
  ]) assert.equal((await invoke(headers)).status, 503);
  for (const override of [
    { EU_DIRECT_STAGING: '' }, { VERCEL_REGION: 'arn1' }, { VERCEL: '1' },
    { APP_ENV: 'production' }, { NEXT_PUBLIC_APP_ENV: 'production' }, { EU_SELF_HOSTED: '1' },
    { SUPABASE_URL: 'https://example.invalid' }, { NEXT_PUBLIC_APP_URL: 'https://mcpemails.com' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://wwsstwvvkjfqmuuasecu.supabase.co' },
  ]) {
    process.env = { ...env, ...override };
    assert.equal((await invoke()).status, 503);
  }
  assert.deepEqual(routed, ['session']);
});
