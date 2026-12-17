import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

const root = 'https://staging.mcpemails.com';
const endpoint = root + '/api/mobile/consent';
const env = { APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: root,
  NEXT_PUBLIC_SUPABASE_URL: 'https://wwsstwvvkjfqmuuasecu.supabase.co', VERCEL_REGION: 'arn1',
  EU_DIRECT_STAGING: '0', EU_SELF_HOSTED: '0', ENCRYPTION_KEY: '27'.repeat(32) };
const params = { client_id: 'dyn_test', redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  code_challenge: 'P'.repeat(43), code_challenge_method: 'S256', state: 'original-request',
  scope: 'read:email openid', resource: root + '/api/mcp' };
const form = { csrf_token: 'request-bound', client_id: params.client_id, redirect_uri: params.redirect_uri,
  code_challenge: params.code_challenge, challenge_method: 'S256', state: params.state,
  resource: params.resource, identity_scopes: ['openid'] };
let actor;
const grants = new Map();
class MobileError extends Error { constructor(status) { super(); this.status = status; } }
mock.module('@/lib/mobile/auth', { namedExports: {
  MobileError, admit: () => false,
  mobileContext: async req => {
    if (req.headers.get('authorization') !== 'Bearer private-bearer' || !actor) throw new MobileError(401);
    return actor;
  },
} });
mock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => ({
  async rpc(name, { p_key: key, p_sealed: value }) {
    assert.equal(name, 'mobile_browser_handoff');
    assert.match(key, /^[a-f0-9]{64}$/);
    if (value) {
      if (grants.has(key)) return { error: true };
      assert.ok(!value.includes('private-bearer'));
      grants.set(key, value);
      return { data: 'ok' };
    }
    const data = grants.get(key) ?? null;
    grants.delete(key);
    return { data };
  },
}) } });
mock.module('@/lib/supabase/bearer', { namedExports: { createBearerClient: token => {
  assert.equal(token, 'private-bearer');
  return { scoped: true };
} } });
Object.assign(process.env, env);
const { offerConsent, claimLaunch, reviewConsent, submitConsent, consentCookie, random } = await import('@/lib/mobile/consent');
const { GET, POST } = await import('./route.ts');
test.beforeEach(() => {
  actor = { sessionId: 'session-a', userId: 'account-a', workspaceId: 'workspace-a', email: 'account@example.invalid' };
  grants.clear();
  Object.assign(process.env, env);
});
const app = { Authorization: 'Bearer private-bearer' };
const browser = cookie => ({ Origin: root, Cookie: cookie ?? '' });
const post = (body, headers = app) => POST(new NextRequest(endpoint, { method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
const get = (ticket, nonce, cookie) => GET(new NextRequest(endpoint + '?ticket=' + ticket + '&nonce=' + nonce,
  { headers: { Cookie: cookie ?? '' } }));
function cookieOf(response) {
  assert.match(response.headers.get('set-cookie'), /Secure/);
  assert.match(response.headers.get('set-cookie'), /HttpOnly/);
  assert.equal(response.cookies.getAll().length, 1);
  return consentCookie + '=' + response.cookies.get(consentCookie).value;
}
const cookies = cookie => new NextRequest(root + '/authorize', { headers: { Cookie: cookie } }).cookies;
async function launch(client = 'claude') {
  const response = await post({ action: 'launch', client, workspaceId: actor.workspaceId });
  const data = await response.json();
  assert.equal(data.user.id, actor.userId);
  assert.equal(data.workspaceId, actor.workspaceId);
  return data.launch;
}
async function appOffer(fields) {
  const offer = offerConsent(fields);
  assert.equal(await claimLaunch(offer, await launch(offer.client)), true);
  return offer;
}
async function start(fields = params) {
  const { intent, digest, client } = await appOffer(fields);
  const result = await post({ action: 'start', intent, path: '/authorize?' + new URLSearchParams(fields) }, browser());
  const { ticket } = await result.json();
  const cookie = cookieOf(result);
  const nonce = random();
  const binding = { ticket, nonce, workspaceId: actor.workspaceId };
  const ready = await post({ ...binding, prepare: true });
  assert.equal((await ready.json()).client, client);
  return { cookie, binding, nonce, ticket, digest };
}
async function claim(fields) {
  const { cookie, binding, nonce, ticket, digest } = await start(fields);
  const location = (await get(ticket, nonce, cookie)).headers.get('location');
  assert.ok(location.startsWith('mcpemails-dev://consent/complete?ticket=' + ticket + '&nonce=' + nonce + '&proof='));
  const proof = new URL(location).searchParams.get('proof');
  assert.ok(!location.includes(cookie.split('=')[1]));
  const submit = { ...binding, proof };
  return { cookie, submit, ticket, digest };
}
async function open() {
  const { cookie, submit, ticket, digest } = await claim();
  assert.ok((await post(submit)).ok);
  assert.ok(!(await post(submit)).ok);
  const body = { action: 'review', ticket };
  assert.ok(!(await post(body, browser())).ok);
  const response = await post(body, browser(cookie));
  assert.deepEqual(await response.json(), { ready: true });
  assert.ok(!(await post(body, browser(cookie))).ok);
  const secret = cookieOf(response);
  assert.notEqual(secret, cookie);
  assert.equal(await reviewConsent(cookies(secret), offerConsent({ ...params, state: 'changed' }).digest), null);
  const account = await reviewConsent(cookies(secret), digest);
  assert.equal(account.user.id, actor.userId);
  assert.equal(account.workspace, actor.workspaceId);
  assert.equal(await reviewConsent(cookies(secret), digest), null);
  return { secret, body: { ...form, mobile_review: await account.form(form) } };
}

test('managed staging only, validated vendor callbacks, exact PKCE and state required', async () => {
  for (const change of [{ state: '' }, { code_challenge: 'tiny' }, { code_challenge_method: 'plain' },
    { resource: 'https://other.example' }, { redirect_uri: 'https://claude.ai.evil.invalid/api/mcp/auth_callback' },
    { redirect_uri: 'https://claude.ai/api/mcp/other' }, { redirect_uri: 'http://chatgpt.com/connector_platform_oauth_redirect' },
    { redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect?open=elsewhere' }]) {
    assert.equal(offerConsent({ ...params, ...change }), null);
  }
  assert.equal(offerConsent({ ...params, redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect' }).client, 'chatgpt');
  const { intent } = offerConsent(params);
  assert.equal((await post({ action: 'start', intent }, { Origin: 'https://other.example' })).status, 403);
  process.env.APP_ENV = 'production';
  assert.equal(offerConsent(params), null);
  assert.equal((await post({ action: 'start', intent }, browser())).status, 404);
});
test('the original cookie, enrolled nonce and exact ticket are required together, once', async () => {
  const { ticket, nonce, cookie, binding } = await start();
  for (const args of [[ticket, nonce], [ticket, nonce, consentCookie + '=' + random()],
    [ticket, random(), cookie], [ticket.replace('claude', 'chatgpt'), nonce, cookie],
    [ticket, nonce, cookie + '; sb-other-auth-token=other']]) {
    assert.equal((await get(...args)).headers.get('location'), 'mcpemails-dev://consent/denied');
  }
  assert.ok(!(await post({ ...binding, proof: random() })).ok);
  assert.match((await get(ticket, nonce, cookie)).headers.get('location'), /consent\/complete/);
  assert.match((await get(ticket, nonce, cookie)).headers.get('location'), /consent\/denied/);
});
test('expired and cross-session proof or wrong workspace cannot pair', async t => {
  const { submit } = await claim();
  assert.ok(!(await post({ ...submit, workspaceId: 'wrong' })).ok);
  actor.sessionId = 'session-b';
  assert.ok(!(await post(submit)).ok);
  const { ticket, nonce, cookie } = await start();
  const future = Date.now() + 121000;
  t.mock.method(Date, 'now', () => future);
  assert.match((await get(ticket, nonce, cookie)).headers.get('location'), /denied/);
  assert.ok(!(await post({ ...submit, prepare: true })).ok);
});
test('denial consumes a review and session revocation prevents submission', async () => {
  const { secret, body } = await open();
  assert.ok((await post({ action: 'cancel', review: body.mobile_review }, browser(secret))).ok);
  await assert.rejects(submitConsent(cookies(secret), body));
  const fresh = await open();
  actor = null;
  await assert.rejects(submitConsent(cookies(fresh.secret), fresh.body));
});
test('a form alone cannot authenticate, and no field can retarget the exact OAuth request', async () => {
  for (const change of [{ client_id: 'other' }, { state: 'other' }, { redirect_uri: 'https://elsewhere.test' },
    { code_challenge: random() }, { challenge_method: 'plain' }, { resource: null }, { identity_scopes: [] }, { csrf_token: random() }]) {
    const { secret, body } = await open();
    await assert.rejects(submitConsent(cookies(secret), { ...body, ...change }));
  }
  const { secret, body } = await open();
  await assert.rejects(submitConsent(cookies(''), body));
  await assert.rejects(submitConsent(cookies(secret + '; sb-other-auth-token=other'), body));
  assert.equal((await submitConsent(cookies(secret), body)).user.id, actor.userId);
  await assert.rejects(submitConsent(cookies(secret), body));
});

test('app fallback is bound to the original browser and validated request, never a redirect supplied by the app', async () => {
  const { intent } = offerConsent(params);
  const path = '/authorize?' + new URLSearchParams(params);
  for (const target of ['https://other.example/', '/dashboard', path + '&next=other',
    path + '&client_id=other', path.replace('original-request', 'other')]) {
    assert.ok(!(await post({ action: 'start', intent, path: target }, browser())).ok);
  }
  const { cookie, submit, ticket, digest } = await claim();
  assert.ok(!cookie.includes('original-request'));
  const { resume } = await (await post(submit)).json();
  assert.match(resume, /^[\w-]{43}$/);
  const reopen = (value, code = resume, extra = {}) => GET(new NextRequest(endpoint + '?resume=' + code,
    { headers: { Cookie: value, ...extra } }));
  for (const denied of [await reopen(''), await reopen(cookie, random()), await reopen(cookie, resume + '&next=other'),
    await reopen(cookie, resume, { 'sec-purpose': 'prefetch' }), await reopen(cookie + '; sb-other-auth-token=other')]) {
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('location'), null);
  }
  const review = await reopen(cookie);
  assert.equal(review.status, 303);
  assert.equal(review.headers.get('location'), root + path);
  assert.equal((await reopen(cookie)).status, 403);
  assert.equal((await post({ action: 'review', ticket }, browser(cookie))).status, 409);
  const account = await reviewConsent(cookies(cookieOf(review)), digest);
  assert.equal(account.user.id, actor.userId);
});

test('both paths compete for just one review, original-tab-only clients remain supported', async () => {
  const { cookie, submit, ticket } = await claim();
  const { resume } = await (await post(submit)).json();
  const replies = await Promise.all([
    post({ action: 'review', ticket }, browser(cookie)),
    GET(new NextRequest(endpoint + '?resume=' + resume, { headers: { Cookie: cookie } })),
  ]);
  assert.equal(replies.filter(r => r.ok || r.status === 303).length, 1);
  const { intent } = await appOffer(params);
  assert.ok((await post({ action: 'start', intent }, browser())).ok);
});

test('web user agent or forged query cannot launch the native option', async () => {
  const offer = offerConsent(params);
  assert.equal(await claimLaunch(offer, undefined), false);
  assert.equal(await claimLaunch(offer, random()), false);
  assert.equal((await post({ action: 'start', intent: offer.intent }, browser())).status, 403);
  assert.ok(!(await post({ action: 'launch', client: 'claude', workspaceId: actor.workspaceId }, browser())).ok);
  const marker = await launch();
  const chat = offerConsent({ ...params, redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect' });
  assert.equal(await claimLaunch(chat, marker), false);
  assert.equal(await claimLaunch(offer, marker), true);
  assert.equal(await claimLaunch(offerConsent(params), marker), false);
  const start = () => post({ action: 'start', intent: offer.intent }, browser());
  const { ticket } = await (await start()).json();
  assert.equal((await start()).status, 403);
  actor.sessionId = 'other-session';
  assert.equal((await post({ ticket, nonce: random(), workspaceId: actor.workspaceId, prepare: true })).status, 403);
});

test('only the same assistant arrival can consume the tab marker once', async () => {
  const { takeAssistantLaunch } = await import('@/lib/mobile/assistant-launch');
  const redirect = '/authorize?state=a%2Bb&mcpe_entry=signup';
  const marker = await launch();
  const storage = new Map();
  const consume = from => takeAssistantLaunch({
    getItem: key => storage.get(key), removeItem: key => storage.delete(key),
  }, redirect, 'claude', from);
  for (const from of ['', 'https://claude.ai.example.com', 'https://chatgpt.com', 'https://claude.ai/']) {
    storage.set('mcpe.assistantLaunch', JSON.stringify({ client: 'claude', launch: marker }));
    assert.equal(consume(from), from === 'https://claude.ai/' ? redirect + '&app_launch=' + marker : null);
    assert.equal(consume(from), null);
  }
});

test('production consent binds the production resource, browser origin and callback scheme', async () => {
  const live = 'https://mcpemails.com';
  Object.assign(process.env, {
    MOBILE_PRODUCTION_API: 'enabled', APP_ENV: 'production', NEXT_PUBLIC_APP_ENV: 'production',
    NEXT_PUBLIC_APP_URL: live, NEXT_PUBLIC_SUPABASE_URL: 'https://swvaxorwumispmjaaszb.supabase.co',
    SUPABASE_URL: '', VERCEL: '1', VERCEL_ENV: 'production',
  });
  const launch = await import('./launch/route.ts');
  const html = await launch.GET(new Request(live + '/api/mobile/consent/launch')).text();
  const { JSDOM } = await import('jsdom');
  const script = JSDOM.fragment(html).querySelector('script').textContent;
  const targets = JSON.parse(script.match(/const targets = (.+);/)[1]);
  assert.equal(new URL(targets.ChatGPT).origin, 'https://chatgpt.com');
  assert.match(new URL(targets.ChatGPT).pathname, /^\/plugins\//);
  const claude = new URL(targets.Claude);
  assert.equal(claude.origin, 'https://claude.ai');
  assert.equal(claude.searchParams.get('connectorUrl'), live + '/api/mcp');
  assert.equal(offerConsent(params), null);
  assert.ok(offerConsent({ ...params, resource: live + '/api/mcp' }));
  assert.equal((await GET(new NextRequest(endpoint))).status, 404);
  const result = await GET(new NextRequest(live + '/api/mobile/consent'));
  assert.equal(result.headers.get('location'), 'mcpemails://consent/denied');
});
