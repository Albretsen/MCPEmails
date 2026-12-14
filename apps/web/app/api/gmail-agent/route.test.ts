// Offline API integration. Exercise real grant decryption, CSRF and operator
// checks, request-scoped STS exchange, Model Armor and Gmail response handling.
// No live auth flow, network, database, deployed identity or mailbox.
import assert from 'node:assert/strict';
import { createCipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { NextRequest } from 'next/server';

const origin = 'https://staging.mcpemails.com';
const endpoint = origin + '/api/gmail-agent';
const email = 'operator@example.test';
const userId = 'owner';
const csrf = 'a'.repeat(43);
const appSession = 'session-a';
const sessionName = '__Host-gmail-agent-session';
const scope = [
  'openid', 'email',
  'https://www.googleapis.com/auth/gmail.messages.readonly',
  'https://www.googleapis.com/auth/gmail.drafts.readonly',
  'https://www.googleapis.com/auth/gmail.drafts.create',
  'https://www.googleapis.com/auth/gmail.labels.readonly',
].join(' ');
const fakeEnv = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://wwsstwvvkjfqmuuasecu.supabase.co',
  APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: origin,
  EMAIL_RECIPIENT_ALLOWLIST: email, GMAIL_AGENT_STAGING_ENABLED: 'true',
  GMAIL_AGENT_STAGING_EMAIL: email, GMAIL_AGENT_STAGING_USER_ID: userId,
  GMAIL_CLIENT_ID: '123-mail.apps.googleusercontent.com',
  GMAIL_AGENT_CLIENT_ID: '123-agent.apps.googleusercontent.com',
  GMAIL_AGENT_CLIENT_SECRET: 'synthetic-secret',
};
const originalEnv = process.env;
const originalFetch = globalThis.fetch;
const sts = 'https://sts.googleapis.com/v1/token';
const armor = 'https://modelarmor.europe-west4.rep.googleapis.com/v1/projects/mcpemails-staging/locations/europe-west4/templates/mcpemails-staging-gmail';
const gmail = 'https://gmailmcp.googleapis.com/mcp/v1';
const clean = { executionState: 'EXECUTION_SUCCESS', matchState: 'NO_MATCH_FOUND' };
const passed = {
  invocationResult: 'SUCCESS', filterMatchState: 'NO_MATCH_FOUND',
  filterResults: {
    pi_and_jailbreak: { piAndJailbreakFilterResult: clean },
    malicious_uris: { maliciousUriFilterResult: clean },
  },
};
const secrets = /synthetic-|private-|googleapis\.com\/auth\/gmail\./;

function world() {
  return {
    email, session: appSession, claims: userId, confirmed: true,
    pending: true, challenge: false, challengeCreate: false, used: new Set<string>(), oidc: 0, failSts: false, staleAfterRead: false, failWrite: false, existing: false,
    rate: 'allow' as 'allow' | 'deny' | 'null' | 'error' | 'race' | 'throw',
    rpc: [] as { name: string; args: unknown }[],
    requests: [] as { url: string; init: RequestInit }[],
  };
}
let state = world();
const nodeMock = mock as unknown as {
  module(specifier: string, options: { namedExports: Record<string, unknown> }): void;
};
nodeMock.module('@/lib/supabase/server', {
  namedExports: {
    createClient: async () => ({
      auth: {
        getUser: async () => ({
          data: { user: { id: userId, email: state.email, email_confirmed_at: state.confirmed ? 'confirmed' : null } },
        }),
        getClaims: async () => ({ data: { claims: { session_id: state.session, sub: state.claims } } }),
      },
    }),
  },
});
nodeMock.module('@/lib/supabase/service', {
  namedExports: {
    createServiceRoleClient: () => ({
      rpc: async (name: string, args: unknown) => {
        state.rpc.push({ name, args });
        if (name === 'gmail_stage_check') return { data: state.pending, error: null };
        if (name === 'gmail_stage_decide') {
          const pending = state.pending;
          state.pending = false;
          return { data: pending, error: null };
        }
        const key = (args as { p_key: string }).p_key;
        if (key.startsWith('gmail-agent:approval:')) {
          if (state.used.has(key)) return { data: false, error: null };
          state.used.add(key);
        }
        if (state.rate === 'throw') throw new Error('private-db-error');
        if (state.rate === 'error') return { data: true, error: 'private-db-error' };
        if (state.rate === 'null') return { data: null, error: null };
        const allowed = state.rate === 'race' ? state.rpc.length === 1 : state.rate === 'allow';
        return { data: allowed, error: null };
      },
    }),
  },
});
nodeMock.module('@vercel/functions/oidc', {
  namedExports: { getVercelOidcToken: async () => 'synthetic-oidc-' + (++state.oidc) },
});

const { GET, POST } = await import('./route.ts');
const { exchangeIdentity, workloadForRequest } = await import('./workload.ts');

beforeEach(() => {
  state = world();
  process.env = { ...originalEnv, ...fakeEnv };
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    state.requests.push({ url, init });
    if (url === sts) {
      if (state.failSts) return new Response('private-provider-error', { status: 403 });
      return Response.json({ access_token: 'synthetic-workload', token_type: 'Bearer' });
    }
    if (url === armor + ':sanitizeUserPrompt' || url === armor + ':sanitizeModelResponse') {
      return Response.json({ sanitizationResult: passed });
    }
    if (url !== gmail) throw new Error('unexpected URL');
    const { id, params } = JSON.parse(String(init.body));
    if ((state.challenge || (state.challengeCreate && params.name === 'create_draft')) && !params.requestState) {
      return Response.json({ jsonrpc: '2.0', id, result: {
        resultType: 'input_required', requestState: 'private-continuation',
        inputRequests: { approval_choice: { method: 'elicitation/create', params: {
          mode: 'form', message: state.challengeCreate ? 'Save this draft?' : 'Check **labels**',
          requestedSchema: { type: 'object', required: ['approval_choice'], properties: {
            approval_choice: { type: 'string', title: 'Allow?', enum: ['ALLOW_ONCE','DENY_ONCE'], enumNames: ['Allow once','Deny'] },
          } },
        } } },
      } });
    }
    if ((params.name === 'list_drafts' || params.name === 'search_threads') && state.staleAfterRead) state.session = 'other-session';
    if (params.name === 'create_draft' && state.failWrite) throw new Error('private-upstream-error');
    const structuredContent = params.name === 'search_threads'
      ? { threads: [{ id: 'private-thread' }] }
      : params.name === 'list_labels'
      ? { labels: [{ labelId: 'Label_1', name: 'private-label', labelType: 'USER' }] }
      : params.name === 'list_drafts'
      ? { drafts: state.existing ? [{ id: 'private-draft', subject: 'private-text' }] : [] }
      : { id: 'private-draft', threadId: 'private-thread' };
    return Response.json({ jsonrpc: '2.0', id, result: { resultType: 'complete', structuredContent } });
  };
});
afterEach(() => {
  process.env = originalEnv;
  globalThis.fetch = originalFetch;
});

// Fabricate the same sealed session shape the server issues, entirely in memory.
function seal(expiresAt = Date.now() + 60_000, granted = scope) {
  const { GMAIL_AGENT_CLIENT_SECRET: secret, GMAIL_AGENT_CLIENT_ID: client } = fakeEnv;
  const key = hkdfSync('sha256', secret, client, 'gmail-agent/staging/session/v1', 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key), iv);
  cipher.setAAD(Buffer.from(JSON.stringify([origin, client, userId, appSession, email])));
  const session = { csrf, expiresAt, scope: granted, accessToken: 'synthetic-mail' };
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()]);
  return sessionName + '=' + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function post(action = 'search', headers: Record<string, string> = {}, body?: string) {
  return new NextRequest(endpoint, {
    method: 'POST', body,
    headers: {
      origin, cookie: seal(), 'x-gmail-agent-action': action,
      'x-gmail-agent-confirm': 'approve-' + action, 'x-gmail-agent-csrf': csrf, ...headers,
    },
  });
}

async function check(response: Response, status: number, expected: object) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.doesNotMatch(JSON.stringify([...response.headers]), secrets);
  const body = await response.text();
  assert.doesNotMatch(body, secrets);
  assert.deepEqual(JSON.parse(body), expected);
}

test('GET only returns owner status and valid CSRF; disconnect clears both cookies without upstream calls', async () => {
  const expiresAt = Date.now() + 60_000;
  await check(await GET(new NextRequest(endpoint)), 200, { email });
  await check(await GET(new NextRequest(endpoint, { headers: { cookie: seal(expiresAt) } })), 200, { email, csrf, expiresAt });
  const out = await POST(post('disconnect'));
  await check(out, 200, { ok: true });
  for (const key of [sessionName, '__Host-gmail-agent-check']) assert.equal(out.cookies.get(key)?.maxAge, 0);
  assert.deepEqual([state.requests, state.rpc], [[], []]);
});

test('non-owner, unverified, session mismatch and disabled staging fail before any services', async () => {
  for (const change of [{ email: 'other@example.test' }, { confirmed: false }, { claims: 'other' }]) {
    Object.assign(state, change);
    await check(await GET(new NextRequest(endpoint)), 404, { code: 'unavailable' });
    await check(await POST(post('create')), 404, { code: 'unavailable' });
    Object.assign(state, { email, confirmed: true, claims: userId });
  }
  state.session = 'new-login';
  await check(await POST(post()), 403, { code: 'expired' });
  process.env.APP_ENV = 'production';
  await check(await POST(post()), 404, { code: 'unavailable' });
  assert.deepEqual([state.requests, state.rpc], [[], []]);
});

test('cross-site, expired, forged, unconfirmed and arbitrary requests fail before rate limit or identity exchange', async () => {
  for (const request of [
    post('create', { cookie: '' }), post('create', { cookie: seal(Date.now() - 1) }),
    post('create', { origin: 'https://example.test' }), post('search', { 'sec-fetch-site': 'cross-site' }),
    post('disconnect', { 'x-gmail-agent-csrf': 'b'.repeat(43) }),
  ]) await check(await POST(request), 403, { code: 'expired' });
  for (const request of [
    post('threads', {}, '{"query":"in:inbox"}'), post('labels', { 'x-gmail-agent-confirm': 'approve-threads' }),
    post('send_message'), post('create', { 'x-gmail-agent-confirm': 'approve-search' }),
    post('create', {}, '{"to":["someone@example.test"]}'),
  ]) await check(await POST(request), 400, { code: 'invalid' });
  assert.deepEqual([state.requests, state.rpc], [[], []]);
});

test('shared rate guard denies a simultaneous second create and scopes each credential to its endpoint', async () => {
  state.rate = 'race';
  const responses = await Promise.all([POST(post('create')), POST(post('create'))]);
  const [winner, loser] = responses.sort((a, b) => a.status - b.status);
  await check(winner, 200, { ok: true, code: 'created', count: 1 });
  await check(loser, 429, { code: 'rate_limited' });
  assert.deepEqual(state.rpc, Array(2).fill({
    name: 'rate_limit_check', args: { p_key: 'gmail-agent:create:owner', p_max_count: 1, p_window_ms: 360000 },
  }));
  assert.equal(state.oidc, 1);
  assert.equal(state.requests.filter(r => r.url === sts).length, 1);
  assert.equal(state.requests.filter(r => r.url.startsWith(armor)).length, 6);
  assert.deepEqual(state.requests.filter(r => r.url === gmail).map(r => JSON.parse(String(r.init.body)).params.name),
    ['list_drafts', 'create_draft']);
  for (const { url, init } of state.requests) {
    const bearer = new Headers(init.headers).get('authorization');
    assert.equal(bearer, url === gmail ? 'Bearer synthetic-mail' : url === sts ? null : 'Bearer synthetic-workload');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    if (url !== sts) assert.doesNotMatch(String(init.body), secrets);
  }
});

test('denial, malformed limiter reply, database error and database outage all fail closed', async () => {
  for (const rate of ['deny', 'null', 'error'] as const) {
    state.rate = rate;
    await check(await POST(post()), 429, { code: 'rate_limited' });
  }
  assert.deepEqual(state.rpc[0], { name: 'rate_limit_check', args: {
    p_key: 'gmail-agent:search:owner', p_max_count: 10, p_window_ms: 60000,
  } });
  state.rate = 'throw';
  await check(await POST(post('create')), 503, { code: 'write_unconfirmed' });
  assert.equal(state.requests.length, 0);
});

test('rechecks operator session after search; a duplicate draft never becomes a write', async () => {
  state.staleAfterRead = true;
  await check(await POST(post('create')), 200, { ok: false, code: 'not_authorized' });
  state.staleAfterRead = false;
  state.session = appSession;
  state.existing = true;
  await check(await POST(post('create')), 200, { ok: true, code: 'already_exists', count: 1 });
  assert.equal(state.oidc, 2);
  assert.equal(state.requests.filter(r => r.url === gmail).length, 2);
  for (const { init } of state.requests.filter(r => r.url.startsWith(armor))) assert.doesNotMatch(String(init.body), secrets);
});

test('STS and Gmail errors are redacted, and ambiguous creation is not retried', async () => {
  state.failSts = true;
  await check(await POST(post()), 200, { ok: false, code: 'screening_failed' });
  assert.deepEqual(state.requests.map(r => r.url), [sts]);
  state.failSts = false;
  state.failWrite = true;
  await check(await POST(post('create')), 200, { ok: false, code: 'write_unconfirmed' });
  assert.equal(state.requests.filter(r => r.url === gmail).length, 2);
});

test('STS token exchange uses only the staging provider and coalesces within each request', async () => {
  const first = workloadForRequest();
  assert.deepEqual(await Promise.all([first(), first()]), ['synthetic-workload', 'synthetic-workload']);
  await workloadForRequest()();
  assert.equal(state.oidc, 2);
  assert.equal(state.requests.length, 2);
  const { url, init } = state.requests[0];
  assert.equal(url, sts);
  assert.equal(init.method, 'POST');
  assert.equal(new Headers(init.headers).get('content-type'), 'application/json');
  assert.deepEqual(JSON.parse(String(init.body)), {
    audience: '//iam.googleapis.com/projects/159776813561/locations/global/workloadIdentityPools/vercel-armor-staging/providers/staging-web',
    subjectToken: 'synthetic-oidc-1', scope: 'https://www.googleapis.com/auth/cloud-platform',
    grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
    requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
    subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
  });
});

test('no empty runtime identity or unusable token can reach Model Armor', async () => {
  await assert.rejects(exchangeIdentity(''), /Missing runtime identity/);
  for (const invalid of [{}, { token_type: 'Basic', access_token: 'x' },
    { token_type: 'Bearer', access_token: '' }, { token_type: 'Bearer', access_token: 'x y' }]) {
    await assert.rejects(exchangeIdentity('synthetic-oidc', async () => Response.json(invalid)), /Invalid workload identity/);
  }
  assert.deepEqual(state.requests, []);
});

test('an empty string POST body is accepted when Next exposes it as an empty stream', async () => {
  const request = post('search', {}, '');
  assert(request.body);
  await check(await POST(request), 200, { ok: true, code: 'searched', count: 0 });
  assert.equal(state.requests.filter(r => r.url === gmail).length, 1);
});

for (const [action, tool] of [['threads', 'search_threads'], ['unread', 'search_threads'], ['labels', 'list_labels']]) {
  test(action + ' screens the fixed request and count without exposing provider fields', async () => {
    await check(await POST(post(action)), 200, { ok: true, code: action, count: 1 });
    assert.deepEqual(state.rpc, [{
      name: 'rate_limit_check', args: { p_key: 'gmail-agent:' + action + ':owner', p_max_count: 10, p_window_ms: 60000 },
    }]);
    const calls = state.requests.filter(r => r.url === gmail);
    assert.deepEqual(calls.map(r => JSON.parse(String(r.init.body)).params.name), [tool]);
    const scans = state.requests.filter(r => r.url.startsWith(armor));
    assert.equal(scans.length, 3);
    for (const { init } of scans) assert.doesNotMatch(String(init.body), secrets);
  });
}

test('a screened Google approval is encrypted, operation-bound, and consumed once across requests', async () => {
  state.challenge = true;
  const response = await POST(post('labels'));
  const body = await response.text();
  assert.doesNotMatch(body, secrets);
  const { code, form, ticket } = JSON.parse(body);
  assert.equal(code, 'input_required');
  assert.equal(form.tool, 'list_labels');
  assert.match(ticket, /^[\w-]+$/);
  const decision = { 'x-gmail-agent-ticket': ticket, 'x-gmail-agent-choice': 'ALLOW_ONCE' };
  for (const request of [
    post('threads', decision), post('create', decision),
    post('labels', { ...decision, 'x-gmail-agent-ticket': ticket + 'a' }),
    post('labels', { ...decision, 'x-gmail-agent-choice': 'ALLOW_TOOL_ALWAYS' }),
  ]) await check(await POST(request), 400, { code: 'invalid' });
  const results = await Promise.all([POST(post('labels', decision)), POST(post('labels', decision))]);
  const [winner, loser] = results.sort((a, b) => a.status - b.status);
  await check(winner, 200, { ok: true, code: 'labels', count: 1 });
  await check(loser, 409, { code: 'invalid' });
  const calls = state.requests.filter(r => r.url === gmail).map(r => JSON.parse(String(r.init.body)).params);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].arguments, calls[0].arguments);
  assert.equal(calls[1].requestState, 'private-continuation');
  assert.equal(calls[1].inputResponses.approval_choice.content.approval_choice, 'ALLOW_ONCE');
  assert.doesNotMatch(JSON.stringify(state.rpc), secrets);
  for (const { init } of state.requests.filter(r => r.url.startsWith(armor))) assert.doesNotMatch(String(init.body), secrets);
});

test('ticket fails on expiry, session change, grant change or unoffered decision', async () => {
  const { issueTicket, readTicket } = await import('./ticket.ts');
  const operator = { userId, email, sessionId: appSession };
  const session = { scope, csrf, accessToken: 'fake', expiresAt: Date.now() + 60000 };
  const binding = { operator, session, plan: 'fixed' };
  const issue = (b: typeof binding) => issueTicket(b, 'private-state', ['DENY_ONCE'])!;
  const ticket = issue(binding);
  assert.equal(readTicket(binding, ticket, 'DENY_ONCE')?.resume.choice, 'DENY_ONCE');
  assert.equal(readTicket(binding, ticket, 'ALLOW_ONCE'), null);
  assert.equal(readTicket({ ...binding, operator: { ...operator, sessionId: 'different' } }, ticket, 'DENY_ONCE'), null);
  assert.equal(readTicket({ ...binding, session: { ...session, accessToken: 'different' } }, ticket, 'DENY_ONCE'), null);
  assert.equal(readTicket(binding, issue({ ...binding, session: { ...session, expiresAt: 1 } }), 'DENY_ONCE'), null);
});

async function requestWriteForm() {
  state.challengeCreate = true;
  const response = await POST(post('create'));
  const body = await response.text();
  assert.doesNotMatch(body, secrets);
  const { code, form, ticket } = JSON.parse(body);
  assert.equal(code, 'input_required');
  assert.equal(form.tool, 'create_draft');
  assert.match(ticket, /^[\w-]+$/);
  return { 'x-gmail-agent-ticket': ticket, 'x-gmail-agent-choice': 'ALLOW_ONCE' };
}

function gmailCalls() {
  return state.requests.filter(r => r.url === gmail).map(r => JSON.parse(String(r.init.body)).params);
}

test('a single write reservation covers challenge, fresh duplicate check and one explicit continuation', async () => {
  const headers = await requestWriteForm();
  await check(await POST(post('search', headers)), 400, { code: 'invalid' });
  const results = await Promise.all([POST(post('create', headers)), POST(post('create', headers))]);
  const [winner, loser] = results.sort((a, b) => a.status - b.status);
  await check(winner, 200, { ok: true, code: 'created', count: 1 });
  await check(loser, 409, { code: 'invalid' });
  const calls = gmailCalls();
  assert.deepEqual(calls.map(c => c.name), ['list_drafts', 'create_draft', 'list_drafts', 'create_draft']);
  assert.equal(calls[2].requestState, undefined);
  assert.deepEqual(calls[3].arguments, calls[1].arguments);
  assert.equal(calls[3].requestState, 'private-continuation');
  assert.equal(calls[3].inputResponses.approval_choice.content.approval_choice, 'ALLOW_ONCE');
  assert.equal(state.rpc.filter(r => JSON.stringify(r.args).includes('gmail-agent:create:owner')).length, 1);
  assert.doesNotMatch(JSON.stringify(state.rpc), secrets);
});

test('a draft appearing during review prevents continuation even after approval', async () => {
  const headers = await requestWriteForm();
  state.existing = true;
  await check(await POST(post('create', headers)), 200, { ok: true, code: 'already_exists', count: 1 });
  assert.deepEqual(gmailCalls().map(c => c.name), ['list_drafts', 'create_draft', 'list_drafts']);
  await check(await POST(post('create', headers)), 409, { code: 'invalid' });
});

test('denial consumes the draft decision and cannot be switched to approval', async () => {
  const headers = await requestWriteForm();
  await check(await POST(post('create', { ...headers, 'x-gmail-agent-choice': 'DENY_ONCE' })),
    200, { ok: false, code: 'denied' });
  await check(await POST(post('create', headers)), 409, { code: 'invalid' });
  assert.equal(gmailCalls().at(-1).inputResponses.approval_choice.content.approval_choice, 'DENY_ONCE');
});

const requestHeader = 'x-gmail-agent-request';
const receiptHeader = 'x-gmail-agent-receipt';
const firstRequest = '498cdeaf-12ab-4836-8d57-eb438756cb1e';
const anotherRequest = 'f506e552-2710-462b-8d50-a1656cfb9d44';

test('assistant search requires a separate approval and passes only its screened count, including zero', async () => {
  const headers = { [requestHeader]: firstRequest };
  const reply = await POST(post('search', headers));
  const { receipt, ...result } = await reply.json();
  assert.deepEqual(result, { ok: true, code: 'searched', count: 0 });
  assert.match(receipt, /^[\w-]{1,1024}$/);
  assert.deepEqual(state.rpc.at(-1), { name: 'gmail_stage_check', args: {
    p_user: userId, p_task: 'search', p_request: firstRequest,
  } });
  const calls = state.requests.length;
  const decision = { ...headers, [receiptHeader]: receipt };
  for (const request of [
    post('share', { ...decision, [requestHeader]: anotherRequest }),
    post('share', { ...decision, [receiptHeader]: 'x' + receipt }),
  ]) await check(await POST(request), 404, { code: 'unavailable' });
  assert.equal(state.rpc.filter(r => r.name === 'gmail_stage_decide').length, 0);
  await check(await POST(post('share', decision)), 200, { ok: true, code: 'shared' });
  assert.deepEqual(state.rpc.at(-1), { name: 'gmail_stage_decide', args: {
    p_user: userId, p_request: firstRequest, p_count: 0,
  } });
  await check(await POST(post('share', decision)), 404, { code: 'unavailable' });
  assert.equal(state.requests.length, calls);
});

test('declining shares no count, stale and cross-project requests cannot call Gmail', async () => {
  const headers = { [requestHeader]: firstRequest };
  await check(await POST(post('decline', headers)), 200, { ok: true, code: 'declined' });
  assert.deepEqual(state.rpc[0], { name: 'gmail_stage_decide', args: {
    p_user: userId, p_request: firstRequest, p_count: null,
  } });
  await check(await POST(post('labels', headers)), 404, { code: 'unavailable' });
  state.pending = true;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://different.example.test';
  await check(await POST(post('threads', headers)), 503, { code: 'unavailable' });
  await check(await POST(post('decline', headers)), 404, { code: 'unavailable' });
  assert.equal(state.requests.length, 0);
});

test('no assistant writes, client-supplied counts or mixed confirmation types', async () => {
  const h = { [requestHeader]: firstRequest };
  for (const r of [
    post('share', h), post('create', h), post('decline', { ...h, [receiptHeader]: 'fake' }),
    post('share', { ...h, [receiptHeader]: 'x' }, '{"count":4}'),
    post('search', { [requestHeader]: 'malformed' }), post('search', { [receiptHeader]: 'x' }),
    post('decline', { ...h, 'x-gmail-agent-choice': 'DENY_ONCE' }),
  ]) await check(await POST(r), 400, { code: 'invalid' });
  assert.deepEqual([state.requests, state.rpc], [[], []]);
});

test('a Google approval cannot be moved to another assistant request or downgraded to a local call', async () => {
  state.challenge = true;
  const { ticket } = await (await POST(post('labels', { [requestHeader]: firstRequest }))).json();
  assert(ticket);
  const decision = { 'x-gmail-agent-ticket': ticket, 'x-gmail-agent-choice': 'ALLOW_ONCE' };
  await check(await POST(post('labels', decision)), 400, { code: 'invalid' });
  await check(await POST(post('labels', { ...decision, [requestHeader]: anotherRequest })), 400, { code: 'invalid' });
  const result = await (await POST(post('labels', { ...decision, [requestHeader]: firstRequest }))).json();
  assert.equal(result.code, 'labels');
  assert.equal(result.count, 1);
  assert(result.receipt);
  assert.equal(state.rpc.some(r => r.name === 'gmail_stage_decide'), false);
});

test('old broad grants and partial granular grants cannot authorize any staging operation', async () => {
  const grants = [
    'openid email https://www.googleapis.com/auth/gmail.modify',
    scope + ' https://www.googleapis.com/auth/gmail.send',
    ...scope.split(' ').map((_, i, all) => all.filter((_, j) => j !== i).join(' ')),
  ];
  for (const grant of grants) {
    const cookie = seal(Date.now() + 60_000, grant);
    for (const action of ['search', 'create', 'threads', 'labels', 'unread']) {
      await check(await POST(post(action, { cookie })), 403, { code: 'expired' });
    }
  }
  assert.deepEqual([state.rpc, state.requests], [[], []]);
});

test('unread inbox counts stay local and require an active session through delivery', async () => {
  await check(await POST(post('unread', { [requestHeader]: firstRequest })), 400, { code: 'invalid' });
  await check(await POST(post('unread', {}, '{"query":"in:anywhere"}')), 400, { code: 'invalid' });
  assert.deepEqual([state.requests, state.rpc], [[], []]);
  state.staleAfterRead = true;
  await check(await POST(post('unread')), 404, { code: 'unavailable' });
  assert.equal(state.requests.filter(r => r.url === gmail).length, 1);
});

test('unread and synthetic searches cannot exchange approvals despite sharing a Google tool', async () => {
  state.challenge = true;
  const { ticket } = await (await POST(post('unread'))).json();
  assert(ticket);
  const choice = { 'x-gmail-agent-ticket': ticket, 'x-gmail-agent-choice': 'ALLOW_ONCE' };
  await check(await POST(post('threads', choice)), 400, { code: 'invalid' });
  await check(await POST(post('unread', choice)), 200, { ok: true, code: 'unread', count: 1 });
  const calls = state.requests.filter(r => r.url === gmail);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    const params = JSON.parse(String(call.init.body)).params;
    assert.equal(params.name, 'search_threads');
    assert.deepEqual(params.arguments, { query: 'in:inbox is:unread', view: 'THREAD_VIEW_IDS_ONLY', pageSize: 50 });
  }
});
