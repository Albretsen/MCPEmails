// Only fake DB/auth and synthetic records. Never contact a vendor or staging.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { FakeSupabase } from '@/lib/billing/fake-supabase';
import { computeS256Challenge } from '@/lib/oauth/crypto';

const origin = 'https://staging.mcpemails.com';
const user = 'tester', workspace = 'space', session = 'test-session';
const token = 'test.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now()/1000)+1200 })).toString('base64url') + '.fake';
const verifier = 'synthetic-proof-of-key-for-an-isolated-in-memory-test';
const fields = { client_id: 'dyn_test', redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  code_challenge: computeS256Challenge(verifier), code_challenge_method: 'S256',
  scope: 'read:email', state: 'original', resource: origin + '/api/mcp' };
Object.assign(process.env, { APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: origin,
  NEXT_PUBLIC_SUPABASE_URL: 'https://wwsstwvvkjfqmuuasecu.supabase.co', VERCEL_REGION: 'arn1',
  EU_DIRECT_STAGING: '0', EU_SELF_HOSTED: '0', ENCRYPTION_KEY: '28'.repeat(32) });
let db, actor;
class MobileError extends Error { constructor(status) { super(); this.status = status; } }
mock.module('@/lib/mobile/auth', { namedExports: { MobileError, admit: () => false, mobileContext: async request => {
  assert.equal(request.headers.get('authorization'), 'Bearer ' + token);
  if (!actor) throw new MobileError(401);
  // Resuming asks for the workspace the consent was started in, never the default one.
  if (new URL(request.url).pathname === '/' && request.headers.get('x-mcpemails-workspace') !== actor.workspaceId) throw new MobileError(412);
  return actor;
} } });
mock.module('@/lib/supabase/server', { namedExports: { createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }) },
}) } });
mock.module('@/lib/supabase/bearer', { namedExports: { createBearerClient: () => db } });
mock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
mock.module('@/lib/oauth/csrf', { namedExports: { validateCsrfToken: async token => token === 'csrf' } });
mock.module('@/lib/oauth/state', { namedExports: { consumeStateNonce: async (id, state) => id === user && state === fields.state } });
mock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => false } });
mock.module('@/lib/analytics/product-funnel', { namedExports: { recordProductFunnelEvent: async () => {} } });
mock.module('@/lib/api-keys/unique-name', { namedExports: {
  getActiveApiKeyNames: async () => [], disambiguateApiKeyName: (_names, name) => name,
} });
const cimdId = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const cimd = await import('@/lib/oauth/cimd');
mock.module('@/lib/oauth/cimd', { namedExports: {
  ...cimd,
  async resolveCimdClient(id) {
    assert.equal(id, cimdId);
    const document = cimd.validateCimdDocument({ client_id: id, redirect_uris: [fields.redirect_uri] }, id);
    assert.ok(document.ok);
    return { ok: true, value: { ...document.value, client_name: 'claude.ai', scopes_allowed: [fields.scope] } };
  },
} });
const { seal, browserCookie } = await import('@/lib/mobile/browser');
const { reviewConsent, offerConsent } = await import('@/lib/mobile/consent');
const { GET: launch, POST: issue } = await import('../handoff/route.ts');
const { markerCookie, connectionAttempt } = await import('@/lib/mobile/assistant-attempt');
const { POST: cancel } = await import('./route.ts');
const { POST: authorize } = await import('../../oauth/authorize/route.ts');
const { POST: exchange } = await import('../../oauth/token/route.ts');

test.beforeEach(() => {
  actor = { userId: user, sessionId: session, workspaceId: workspace };
  db = new FakeSupabase();
  db.seed('workspaces', [{ id: workspace, deleted_at: null }]);
  db.seed('workspace_members', [{ workspace_id: workspace, user_id: user, role: 'owner' }]);
  db.seed('inboxes', [{ id: 'active', workspace_id: workspace, status: 'active', deleted_at: null }]);
  db.seed('oauth_clients', [{ client_id: fields.client_id, client_name: 'Test', deactivated_at: null,
    redirect_uris: [fields.redirect_uri], scopes_allowed: [fields.scope] }]);
  const grants = new Map();
  db.rpc = async (name, { p_key, p_sealed }) => {
    assert.equal(name, 'mobile_browser_handoff');
    if (p_sealed) { grants.set(p_key, p_sealed); return { data: 'ok' }; }
    const data = grants.get(p_key);
    grants.delete(p_key);
    return { data };
  };
});
const grant = (options = {}, purpose = 'browser') => browserCookie + '=' + seal({
  user, workspace, session, token, expires: Date.now() + 120000, target: 'assistant', ...options,
}, purpose);
const open = (cookie, client_id = fields.client_id) => reviewConsent(new NextRequest(origin + '/authorize', {
  headers: { Cookie: cookie },
}).cookies, offerConsent({ ...fields, client_id }).digest, true);
async function form(cookie, client_id = fields.client_id) {
  const account = await open(cookie, client_id);
  assert.equal(account.user.id, user);
  const fixed = { csrf_token: 'csrf', client_id, redirect_uri: fields.redirect_uri,
    code_challenge: fields.code_challenge, challenge_method: 'S256', resource: fields.resource,
    state: fields.state, identity_scopes: [] };
  return { ...fixed, mobile_review: await account.form(fixed), scopes: [fields.scope], all_inboxes: true };
}
const request = (path, cookie, body, site = origin) => new NextRequest(origin + path, { method: 'POST',
  headers: { Cookie: cookie, Origin: site, 'content-type': 'application/json', 'x-mcpemails-consent': 'mobile-v1' },
  body: JSON.stringify(body) });
const submit = (cookie, body, site) => authorize(request('/api/oauth/authorize', cookie, body, site));

test('only an active assistant grant can open a review, separate from web login and native pairing', async () => {
  for (const cookie of ['', grant({ target: 'mailbox' }), grant({ expires: Date.now() - 1 }),
    grant({}, 'exchange'), grant() + 'bad']) assert.equal(await open(cookie), null);
  for (const cookie of [grant() + '; __Host-mcpe-consent=stale', grant() + '; sb-project-auth-token=login',
    grant({ session: 'another' }), grant({ workspace: 'wrong' }), grant({ user: 'other' })]) {
    await assert.rejects(open(cookie));
  }
});

test('review cannot be moved, retargeted, used after denial, or submitted with a revoked session', async () => {
  const cookie = grant();
  const body = await form(cookie);
  assert.equal((await submit(cookie, body, 'https://other.example')).status, 401);
  assert.equal((await submit(grant(), body)).status, 403);
  assert.equal((await submit(cookie, { ...body, state: 'other' })).status, 403);
  const again = await form(cookie);
  assert.ok((await cancel(request('/api/mobile/consent', cookie, { action: 'cancel', review: again.mobile_review }))).ok);
  assert.equal((await submit(cookie, again)).status, 403);
  const last = await form(cookie);
  actor = null;
  assert.equal((await submit(cookie, last)).status, 403);
  assert.equal(db.table('oauth_auth_codes').length, 0);
});

async function safari() {
  const path = origin + '/api/mobile/handoff';
  const post = async body => (await issue(new NextRequest(path, { method:'POST', headers: {
    'Content-Type':'application/json', Authorization: 'Bearer ' + token,
  }, body: JSON.stringify({ target: 'assistant', workspaceId: workspace, ...body }) }))).json();
  const ticket = await post({ safari:true });
  const start = await launch(new NextRequest(path + '?launch=' + ticket.launch));
  const proof = start.headers.get('location').split('.').pop();
  const approved = await post({ launch: ticket.launch, proof });
  assert.match(approved.attempt, /^[\w-]{43}$/);
  const response = await launch(new NextRequest(path + '?wait=' + ticket.launch, {
    headers: { Cookie: '__Host-mcpe-pair=' + start.cookies.get('__Host-mcpe-pair').value },
  }));
  const cookie = [browserCookie, markerCookie].map(name => name + '=' + response.cookies.get(name).value).join('; ');
  return { cookie, attempt: approved.attempt };
}

for (const [kind, client_id] of [['registered', fields.client_id], ['CIMD', cimdId]]) {
  test(kind + ' client exchanges a scoped approval once with S256, in memory only', async () => {
    const { cookie, attempt } = await safari();
    const body = await form(cookie, client_id);
    assert.equal(db.table('oauth_auth_codes').length, 0);
    const response = await submit(cookie, body);
    assert.equal(response.status, 200);
    const url = new URL((await response.json()).redirect_to);
    assert.equal(url.origin + url.pathname, fields.redirect_uri);
    assert.equal(url.searchParams.get('state'), fields.state);
    assert.equal(url.searchParams.get('iss'), origin);
    assert.equal((await submit(cookie, body)).status, 403);
    // FakeSupabase doesn't apply the SQL column default.
    db.table('oauth_auth_codes')[0].expires_at = new Date(Date.now() + 60000).toISOString();
    const redeem = proof => exchange(new NextRequest(origin + '/api/oauth/token', {
      method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id,
        redirect_uri: fields.redirect_uri, code: url.searchParams.get('code'), code_verifier: proof, resource: fields.resource }),
    }));
    assert.equal((await redeem('incorrect')).status, 400);
    assert.equal(db.table('api_keys').length, 0);
    const result = await redeem(verifier);
    assert.equal(result.status, 200);
    const data = await result.json();
    assert.ok(data.access_token && data.refresh_token);
    const id = db.table('api_keys')[0].id;
    assert.equal((await connectionAttempt(user, workspace, id, session)).attempt, attempt);
    assert.equal(await connectionAttempt(user, workspace, id, 'other'), undefined);
    assert.equal(await connectionAttempt(user, 'other', id, session), undefined);
    assert.equal(await connectionAttempt('other', workspace, id, session), undefined);
    assert.equal(await connectionAttempt(user, workspace, 'prior-key', session), undefined);
    assert.equal((await redeem(verifier)).status, 400);
  });
}
