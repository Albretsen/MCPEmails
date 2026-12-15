// Run in a separate Node process. This test neither accepts credentials nor
// opens sockets. The browser and both providers are synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { registerHooks } from 'node:module';
import { fixture } from './fixture.mjs';

const origin = 'https://eu-staging.mcpemails.com';
process.env = {
  APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', EU_SELF_HOSTED: '1',
  NEXT_PUBLIC_APP_URL: origin, ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  GMAIL_CLIENT_ID: 'gmail-id', GMAIL_CLIENT_SECRET: 'gmail-secret',
  OUTLOOK_CLIENT_ID: 'outlook-id', OUTLOOK_CLIENT_SECRET: 'outlook-secret',
  OUTLOOK_TENANT_ID: 'organizations',
};
globalThis.fetch = async () => assert.fail('Unexpected network call');
const web = new URL('../../../apps/web/', import.meta.url);
const doubles = new Set([
  'next/server', '../../../dashboard/contacts/store', '../../../dashboard/calendars/store',
  ...[
    'supabase/server', 'supabase/service', 'workspace/active', 'workspace/roles',
    'stripe/mailbox-consent', 'stripe/mailbox-addon', 'analytics/product-funnel',
    'plans/effective-plan', 'plans/check-inbox-limit', 'plans/check-private-inbox-limit',
    'plans/inbox-cap-events', 'inboxes/visibility', 'inboxes/provider-conflict',
    'accounts/other-accounts', 'errors/capture', 'oauth/gmail-oauth-gate',
    'onboarding/state', 'cloud-storage/oauth',
  ].map(path => '@/lib/' + path),
]);
registerHooks({
  resolve(name, context, next) {
    if (doubles.has(name)) return { shortCircuit: true, url: new URL('./fixture.mjs', import.meta.url).href };
    if (name.startsWith('@/')) return { shortCircuit: true, url: new URL('src/' + name.slice(2) + '.ts', web).href };
    return next(name, context);
  },
});
const { decryptToken } = await import('@/lib/crypto');

const microsoft = 'https://login.microsoftonline.com/organizations/oauth2/v2.0/';
const providers = {
  gmail: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    probe: 'https://gmail.googleapis.com/gmail/v1/users/me/profile',
    scopes: 'openid email https://www.googleapis.com/auth/gmail.modify',
  },
  outlook: {
    authorize: microsoft + 'authorize',
    token: microsoft + 'token',
    probe: 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox?$select=id',
    scopes: 'Mail.ReadWrite Mail.Send offline_access openid profile email',
  },
};
function location(response) {
  return new URL(response.headers.get('location'));
}
for (const [name, provider] of Object.entries(providers)) {
  const start = (await import(new URL('app/auth/' + name + '/route.ts', web))).GET;
  const callback = (await import(new URL('app/auth/' + name + '/callback/route.ts', web))).GET;
  const adapter = await import('@/lib/email-providers/' + name);
  const refresh = adapter.refreshGmailAccessToken ?? adapter.refreshOutlookAccessToken;
  const verify = adapter.verifyGmailAccess ?? adapter.verifyOutlookAccess;
  const path = origin + '/auth/' + name;
  const redirect = path + '/callback';
  async function begin() {
    Object.assign(fixture, { user: { id: 'operator' }, state: null, mailbox: null });
    const url = location(await start(new Request(path)));
    assert.equal(url.origin + url.pathname, provider.authorize);
    const params = url.searchParams;
    assert.equal(params.get('response_type'), 'code');
    assert.equal(params.get('client_id'), name + '-id');
    assert.equal(params.get('redirect_uri'), redirect);
    assert.equal(params.get('scope'), provider.scopes);
    assert.equal(params.has('client_secret'), false);
    if (name === 'gmail') assert.equal(params.get('access_type'), 'offline');
    const state = params.get('state');
    assert.match(state, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(fixture.state.state, state);
    assert.equal(fixture.state.redirect_uri, redirect);
    assert.equal(fixture.state.provider, name);
    assert.equal(fixture.state.user_id, 'operator');
    assert.equal(fixture.state.workspace_id, 'synthetic-workspace');
    const ttl = Date.parse(fixture.state.expires_at) - Date.now();
    assert.ok(ttl > 590_000 && ttl <= 600_000);
    return async (query = 'code=test-code') => {
      const req = new Request(redirect + '?' + query + '&state=' + state);
      req.cookies = new Map();
      const result = location(await callback(req));
      assert.equal(result.origin, origin);
      return result.searchParams;
    };
  }

  test(name + ' requires sign-in before starting consent', async () => {
    Object.assign(fixture, { user: null, state: null });
    assert.equal(location(await start(new Request(path))).href, origin + '/login?next=/dashboard');
    assert.equal(fixture.state, null);
  });
  test(name + ' consumes a cancelled consent without exchanging tokens', async t => {
    const send = t.mock.method(globalThis, 'fetch');
    const finish = await begin();
    const cancelled = await finish('error=access_denied');
    assert.equal(cancelled.get('error'), name === 'gmail' ? 'cancelled' : 'outlook_cancelled');
    assert.equal(fixture.state, null);
    assert.equal((await finish()).get('error'), 'invalid_state');
    assert.equal(send.mock.callCount(), 0);
    assert.equal(fixture.mailbox, null);
  });

  for (const [reason, error, change] of [
    ['expired session', 'session_expired', () => { fixture.user = null; }],
    ['different user', 'session_mismatch', () => { fixture.user = { id: 'wrong-user' }; }],
    ['different provider', 'invalid_state', () => { fixture.state.provider = name === 'gmail' ? 'outlook' : 'gmail'; }],
    ['expired state', 'invalid_state', () => { fixture.state.expires_at = new Date(0).toISOString(); }],
    ['wrong callback', 'redirect_uri_mismatch', () => { fixture.state.redirect_uri = 'https://example.invalid/'; }],
  ]) {
    test(name + ' refuses ' + reason + ' before exchange', async t => {
      const send = t.mock.method(globalThis, 'fetch');
      const finish = await begin();
      change();
      assert.equal((await finish()).get('error'), error);
      assert.equal(send.mock.callCount(), 0);
      assert.equal(fixture.mailbox, null);
    });
  }

  test(name + ' exchanges once, encrypts, refreshes, verifies and detects revocation', async t => {
    const finish = await begin();
    const email = name + '@example.invalid';
    const identity = Buffer.from(JSON.stringify({ email })).toString('base64url');
    const calls = [];
    const probes = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      calls.push(url);
      if (url === provider.probe) {
        // A failed Graph probe can be treated as inconclusive by the
        // callback. Assert the request outside the handler's catch block.
        probes.push([options.method ?? 'GET', new Headers(options.headers).get('authorization')]);
        return Response.json({});
      }
      assert.equal(url, provider.token);
      assert.equal(options.method, 'POST');
      const form = options.body;
      assert.equal(form.get('client_id'), name + '-id');
      assert.equal(form.get('client_secret'), name + '-secret');
      if (form.get('grant_type') === 'authorization_code') {
        assert.equal(form.get('code'), 'test-code');
        assert.equal(form.get('redirect_uri'), redirect);
        return Response.json({
          access_token: 'access', refresh_token: 'refresh', expires_in: 3600,
          scope: provider.scopes, id_token: 'test.' + identity + '.fixture',
        });
      }
      assert.equal(form.get('grant_type'), 'refresh_token');
      if (form.get('refresh_token') === 'revoked') return Response.json({ error: 'invalid_grant' }, { status: 400 });
      assert.equal(form.get('refresh_token'), 'refresh');
      return Response.json({ access_token: 'fresh', refresh_token: 'rotated', expires_in: 3600 });
    });
    assert.equal((await finish()).get('connected'), name);
    assert.equal(fixture.state, null);
    const row = fixture.mailbox;
    assert.equal(row.email_address, email);
    assert.equal(row.provider, name);
    assert.equal(row.workspace_id, 'synthetic-workspace');
    assert.equal(row.owner_user_id, 'operator');
    assert.equal(decryptToken(row.oauth_access_token), 'access');
    assert.equal((await finish()).get('error'), 'invalid_state');
    const fresh = await refresh(decryptToken(row.oauth_refresh_token));
    assert.equal(fresh.accessToken, 'fresh');
    if (name === 'outlook') assert.equal(fresh.refreshToken, 'rotated');
    assert.equal(await verify(fresh.accessToken), name === 'gmail' ? true : 'ok');
    await assert.rejects(refresh('revoked'), { code: 'REFRESH_TOKEN_INVALID' });
    assert.deepEqual(probes, [
      ...(name === 'outlook' ? [['GET', 'Bearer access']] : []),
      ['GET', 'Bearer fresh'],
    ]);
    assert.deepEqual(calls, [
      provider.token, ...(name === 'outlook' ? [provider.probe] : []),
      provider.token, provider.probe, provider.token,
    ]);
  });
}
