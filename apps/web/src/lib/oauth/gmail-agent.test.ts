import assert from 'node:assert/strict';
import { createCipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { NextRequest, NextResponse } from 'next/server';
import {
  clearGmailAgentSession, getGmailAgentOperator, gmailAgentCheck,
  readGmailAgentSession, validGmailAgentPost,
} from './gmail-agent.ts';

// Synthetic requests with fixed dependencies. No real session, grant or network calls.
const origin = 'https://staging.mcpemails.com';
const start = origin + '/auth/gmail-agent';
const callback = start + '/callback';
const dashboard = origin + '/dashboard/gmail-agent';
const email = 'owner@example.test';
const operator = { userId: 'operator', email, sessionId: 'session-1' };
const env = {
  APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: origin,
  EMAIL_RECIPIENT_ALLOWLIST: email, GMAIL_AGENT_STAGING_ENABLED: 'true', GMAIL_AGENT_STAGING_EMAIL: email,
  GMAIL_AGENT_CLIENT_ID: '123-agent.apps.googleusercontent.com', GMAIL_AGENT_CLIENT_SECRET: 'synthetic-secret',
  GMAIL_CLIENT_ID: '123-legacy.apps.googleusercontent.com',
};
// Keep this expectation independent from the implementation's scope list.
const requested = [
  'openid', 'email',
  'https://www.googleapis.com/auth/gmail.messages.readonly',
  'https://www.googleapis.com/auth/gmail.drafts.readonly',
  'https://www.googleapis.com/auth/gmail.drafts.create',
  'https://www.googleapis.com/auth/gmail.labels.readonly',
];
const scope = [...requested].reverse().join(' ').replace(' email ', ' https://www.googleapis.com/auth/userinfo.email ');
const token = { access_token: 'synthetic-token', token_type: 'Bearer', scope, expires_in: 3600 };
const identity = { email, email_verified: true };
const sessionCookie = '__Host-gmail-agent-session';
const seedCookie = '__Host-gmail-agent-check';

function harness() {
  const calls: { url: string; options?: RequestInit }[] = [];
  const replies = [Response.json(token), Response.json(identity)];
  const deps = {
    env: { ...env } as Record<string, string | undefined>,
    getUser: async () => operator,
    requestGoogle: (async (url, options) => {
      calls.push({ url: String(url), options });
      return replies.shift() ?? new Response(null, { status: 500 });
    }) satisfies typeof fetch,
  };
  return { deps, calls, replies };
}

function post(source = origin, confirm = 'gmail-agent-check', host = origin) {
  return new NextRequest(start.replace(origin, host), {
    method: 'POST', headers: { origin: source }, body: new URLSearchParams({ confirm }),
  });
}

async function begin() {
  const h = harness();
  const response = await gmailAgentCheck(post(), 'start', h.deps);
  assert.equal(response.status, 303);
  const consent = new URL(response.headers.get('location')!);
  const cookie = seedCookie + '=' + response.cookies.get(seedCookie)!.value;
  const url = new URL(callback);
  url.searchParams.set('state', consent.searchParams.get('state')!);
  url.searchParams.set('code', 'synthetic-code');
  const complete = (session = cookie) => gmailAgentCheck(
    new NextRequest(url, { headers: { cookie: session } }), 'callback', h.deps,
  );
  return { ...h, consent, cookie, url, complete, response };
}

function failure(result: NextResponse) {
  assert.equal(result.status, 303);
  assert.equal(result.headers.get('location'), dashboard + '?error=consent');
  assert.equal(result.cookies.has(sessionCookie), false);
  assert.doesNotMatch(JSON.stringify([...result.headers]), /synthetic-/);
}

function api(value: string) {
  return new NextRequest(origin + '/api/gmail-agent', { headers: { cookie: sessionCookie + '=' + value } });
}

test('closed by default, on production, and for a legacy or wrong-project Google client', async () => {
  for (const overrides of [
    { APP_ENV: 'production' }, { APP_ENV: undefined }, { NEXT_PUBLIC_APP_ENV: 'production' },
    { NEXT_PUBLIC_APP_URL: 'https://mcpemails.com' }, { GMAIL_AGENT_STAGING_ENABLED: undefined },
    { GMAIL_AGENT_STAGING_EMAIL: undefined }, { EMAIL_RECIPIENT_ALLOWLIST: '' },
    { GMAIL_AGENT_CLIENT_SECRET: '' }, { GMAIL_AGENT_CLIENT_ID: env.GMAIL_CLIENT_ID },
    { GMAIL_AGENT_CLIENT_ID: '456-agent.apps.googleusercontent.com' }, { GMAIL_CLIENT_ID: undefined },
    { CLOUD_STORAGE_GOOGLE_CLIENT_ID: env.GMAIL_AGENT_CLIENT_ID },
    { GMAIL_CLIENT_SECRET: env.GMAIL_AGENT_CLIENT_SECRET },
  ]) {
    const h = harness();
    Object.assign(h.deps.env, overrides);
    assert.equal((await gmailAgentCheck(post(), 'start', h.deps)).status, 404);
    assert.equal(h.calls.length, 0);
  }
  assert.equal((await gmailAgentCheck(post(origin, undefined, 'https://mcpemails.com'), 'start', harness().deps)).status, 404);
});

test('requires same-origin confirmation, exact owner, and a valid Supabase session', async () => {
  for (const request of [post('https://elsewhere.test'), post(origin, 'no')]) {
    assert.equal((await gmailAgentCheck(request, 'start', harness().deps)).status, 403);
  }
  for (const user of [{ ...operator, email: 'other@example.test' }, { ...operator, sessionId: '' }, null]) {
    const deps = { ...harness().deps, getUser: async () => user };
    assert.equal(await getGmailAgentOperator(post(), deps), null);
    failure(await gmailAgentCheck(post(), 'start', deps));
  }
  const h = harness();
  assert.deepEqual(await getGmailAgentOperator(post(), h.deps), operator);
  h.deps.env.GMAIL_AGENT_STAGING_USER_ID = 'different';
  assert.equal(await getGmailAgentOperator(post(), h.deps), null);
});

test('online PKCE exchange redirects without exposing credentials or querying a mailbox', async () => {
  const h = await begin();
  const q = h.consent.searchParams;
  assert.equal(h.calls.length, 0);
  assert.equal(h.consent.origin, 'https://accounts.google.com');
  assert.equal(q.get('client_id'), env.GMAIL_AGENT_CLIENT_ID);
  assert.equal(q.get('redirect_uri'), callback);
  assert.deepEqual(q.getAll('scope'), [requested.join(' ')]);
  assert.equal(q.get('access_type'), 'online');
  assert.equal(q.get('include_granted_scopes'), 'false');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.doesNotMatch(h.consent.href, /synthetic-secret|code_verifier|example.test/);
  assert.equal(h.response.cookies.get(seedCookie)?.sameSite, 'lax');
  assert.equal(h.response.cookies.get(sessionCookie)?.maxAge, 0);
  const result = await h.complete();
  assert.equal(result.status, 303);
  assert.equal(result.headers.get('location'), dashboard);
  assert.equal(await result.text(), '');
  assert.doesNotMatch(JSON.stringify([...result.headers]), /synthetic-|example.test/);
  assert.equal(result.cookies.get(seedCookie)?.maxAge, 0);
  assert.match(result.headers.get('cache-control')!, /no-store/);
  assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(h.calls.map(c => c.url), ['https://oauth2.googleapis.com/token', 'https://openidconnect.googleapis.com/v1/userinfo']);
  const form = h.calls[0].options!.body as URLSearchParams;
  assert.equal(form.get('client_secret'), env.GMAIL_AGENT_CLIENT_SECRET);
  assert.equal(form.get('redirect_uri'), callback);
  assert.equal(createHash('sha256').update(form.get('code_verifier')!).digest('base64url'), q.get('code_challenge'));
  for (const call of h.calls) assert.equal(call.options?.redirect, 'error');
  assert.equal(new Headers(h.calls[1].options?.headers).get('authorization'), 'Bearer ' + token.access_token);
});

test('denial, switched session, repeated parameters and expired state fail before exchange', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_805_000_000_000 });
  const h = await begin();
  failure(await h.complete(''));
  failure(await h.complete((await begin()).cookie));
  for (const key of ['state', 'code', 'error']) {
    const prior = h.url.search;
    h.url.searchParams.append(key, 'unexpected');
    failure(await h.complete());
    h.url.search = prior;
  }
  h.deps.getUser = async () => ({ ...operator, sessionId: 'other' });
  failure(await h.complete());
  h.deps.getUser = async () => operator;
  t.mock.timers.tick(600_000);
  failure(await h.complete());
  assert.equal(h.calls.length, 0);
});

test('wrong grants, refresh tokens and unverified or unexpected Google identities fail closed', async () => {
  for (const invalid of [{ scope: '' }, { scope: 'openid email' }, { scope: scope + ' https://www.googleapis.com/auth/drive.file' },
    { refresh_token: 'unexpected' }, { expires_in: 0 }, { expires_in: '900' }]) {
    const h = await begin();
    h.replies[0] = Response.json({ ...token, ...invalid });
    failure(await h.complete());
    assert.equal(h.calls.length, 1);
  }
  for (const wrong of [{ ...identity, email_verified: false }, { ...identity, email: 'another@example.test' }]) {
    const h = await begin();
    h.replies[1] = Response.json(wrong);
    failure(await h.complete());
  }
});

test('legacy, broadened and incomplete grants fail at exchange and in authentic encrypted cookies', async () => {
  const legacy = 'https://www.googleapis.com/auth/gmail.modify';
  const key = Buffer.from(hkdfSync('sha256', env.GMAIL_AGENT_CLIENT_SECRET, env.GMAIL_AGENT_CLIENT_ID,
    'gmail-agent/staging/session/v1', 32));
  const aad = Buffer.from(JSON.stringify([origin, env.GMAIL_AGENT_CLIENT_ID, operator.userId, operator.sessionId, email]));
  function encrypted(grant: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const payload = { accessToken: token.access_token, scope: grant, expiresAt: Date.now() + 60_000, csrf: 'x'.repeat(43) };
    const body = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
    return api(Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url'));
  }
  // Positive control ensures the synthetic cookies pass authenticated decryption.
  assert.ok(readGmailAgentSession(encrypted(requested.join(' ')), operator, env));
  for (const grant of [
    'openid email ' + legacy, scope + ' ' + legacy, scope + ' https://www.googleapis.com/auth/gmail.send',
    ...requested.map(missing => requested.filter(s => s !== missing).join(' ')),
  ]) {
    const h = await begin();
    h.replies[0] = Response.json({ ...token, scope: grant });
    failure(await h.complete());
    assert.equal(h.calls.length, 1);
    assert.equal(readGmailAgentSession(encrypted(grant), operator, env), null);
  }
});

test('provider errors and oversized tokens are never returned to callers', async () => {
  for (const index of [0, 1]) {
    const h = await begin();
    h.replies[index] = new Response('synthetic-secret', { status: 401 });
    failure(await h.complete());
  }
  const h = await begin();
  h.replies[0] = Response.json({ ...token, access_token: 'a'.repeat(4096) });
  failure(await h.complete());
});

test('encrypted cookie binds exact account, Supabase session and client for up to 15 minutes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_805_000_000_000 });
  const h = await begin();
  const result = await h.complete();
  const cookie = result.cookies.get(sessionCookie)!;
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.secure, true);
  assert.equal(cookie.sameSite, 'strict');
  assert.equal(cookie.path, '/');
  assert.equal(cookie.domain, undefined);
  assert.equal(cookie.maxAge, 900);
  const req = api(cookie.value);
  const session = readGmailAgentSession(req, operator, env)!;
  assert.equal(session.accessToken, token.access_token);
  assert.equal(session.scope, scope);
  assert.equal(session.expiresAt, Date.now() + 900_000);
  assert.ok(!cookie.value.includes(session.csrf));
  for (const diff of [{ sessionId: 'new-login' }, { email: 'wrong@example.test' }, { userId: 'other' }]) {
    assert.equal(readGmailAgentSession(req, { ...operator, ...diff }, env), null);
  }
  for (const diff of [{ GMAIL_AGENT_CLIENT_SECRET: 'rotated' }, { APP_ENV: 'production' },
    { GMAIL_AGENT_CLIENT_ID: '123-another.apps.googleusercontent.com' }]) {
    assert.equal(readGmailAgentSession(req, operator, { ...env, ...diff }), null);
  }
  const changed = (cookie.value[0] === 'a' ? 'b' : 'a') + cookie.value.slice(1);
  assert.equal(readGmailAgentSession(api(changed), operator, env), null);
  t.mock.timers.tick(900_000);
  assert.equal(readGmailAgentSession(req, operator, env), null);
  const cleared = new NextResponse(null);
  clearGmailAgentSession(cleared);
  assert.equal(cleared.cookies.get(sessionCookie)?.maxAge, 0);
  assert.equal(cleared.cookies.get(seedCookie)?.maxAge, 0);
});

test('session respects provider expiry and requires same-origin POST with exact CSRF', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_805_000_000_000 });
  const h = await begin();
  h.replies[0] = Response.json({ ...token, expires_in: 30 });
  const result = await h.complete();
  const req = api(result.cookies.get(sessionCookie)!.value);
  const session = readGmailAgentSession(req, operator, env)!;
  const postApi = (custom: Record<string, string> = {}) => new Request(req.url, {
    method: 'POST', headers: { origin, 'x-gmail-agent-csrf': session.csrf, ...custom },
  });
  assert.equal(session.expiresAt, Date.now() + 29_000);
  assert.ok(validGmailAgentPost(postApi(), session));
  assert.equal(validGmailAgentPost(req, session), false);
  const invalidHeaders: Record<string, string>[] = [
    { origin: 'https://elsewhere.test' }, { 'sec-fetch-site': 'cross-site' }, { 'x-gmail-agent-csrf': 'wrong' },
  ];
  for (const diff of invalidHeaders) {
    assert.equal(validGmailAgentPost(postApi(diff), session), false);
  }
  t.mock.timers.tick(29_000);
  assert.equal(validGmailAgentPost(postApi(), session), false);
  assert.equal(readGmailAgentSession(req, operator, env), null);
});
