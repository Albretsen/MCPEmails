import { createHash } from 'node:crypto';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

const origin = 'https://staging.mcpemails.com';
const endpoint = origin + '/api/mobile/handoff';
const project = 'wwsstwvvkjfqmuuasecu';
const cookieName = 'sb-' + project + '-auth-token';
const token = 'header.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url') + '.signature';
const user = { id: 'test-owner', email: 'owner@example.invalid', email_confirmed_at: '2026-01-01', app_metadata: {} };
let workspace = 'test-workspace';
const session = 'test-session';
const mailboxId = '10000000-0000-4000-b000-000000000000';
let owner;
const db = {
  from() { return this; }, select() { return this; }, eq() { return this; }, is() { return this; },
  async maybeSingle() { return { data: { owner_user_id:owner, visibility:'private' } }; },
};
let browserSession;
const grants = new Map();
Object.assign(process.env, {
  APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: origin,
  NEXT_PUBLIC_SUPABASE_URL: 'https://' + project + '.supabase.co', ENCRYPTION_KEY: '10'.repeat(32),
  EMAIL_RECIPIENT_ALLOWLIST: user.email, VERCEL_REGION: 'arn1', EU_SELF_HOSTED: '0', EU_DIRECT_STAGING: '0',
});
let browser, revoked, active, fixture, role, bearerUser;
const server = {
  auth: {
    async getUser() { return { data: { user: browser } }; },
    async getClaims() { return { data: { claims: { sub: browser.id, session_id: browserSession, role: 'authenticated' } } }; },
  },
  async rpc() { return { data: revoked ? [] : [{ id: session }, { id: browserSession }] }; },
};
mock.module('@/lib/mobile/auth', { namedExports: {
  MobileError: class extends Error { constructor(status) { super(); this.status = status; } },
  admit: () => false,
  reviewerContext: async (_user, named) => assert.equal(named, active) ?? ({ userId: user.id, db, workspaceId: active, role, fixture, inboxIds: [mailboxId] }),
  mobileContext: async request => {
    assert.equal(request.headers.get('authorization'), 'Bearer ' + token);
    // Redeeming a pairing asks for the workspace it was made for, never the default one.
    if (new URL(request.url).pathname === '/') assert.equal(request.headers.get('x-mcpemails-workspace'), workspace);
    if (revoked) throw Error();
    return { sessionId: session, userId: user.id, db, workspaceId: active, role, fixture, inboxIds: [mailboxId] };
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
  auth: { getUser: async () => ({ data: { user: bearerUser } }) },
  rpc: server.rpc,
  from(table) {
    let wanted;
    return {
      select() { return this; }, eq(column, value) { if (column === 'id') wanted = value; return this; }, is() { return this; },
      async maybeSingle() {
        // Only a read of the granted workspace itself answers, whichever is the oldest.
        if (table === 'workspaces') return { data: wanted === active ? { id: active } : null };
        return { data: { id: user.id, workspace_id: active } };
      },
    };
  },
}) } });
const { GET, POST } = await import('./route.ts');
const challengeRoute = await import('./challenge/[challenge]/route.ts');
const { applyBrowserGrant, browserCookie, pairCookie } = await import('@/lib/mobile/browser');
const { taskCookie, watchTask } = await import('@/lib/mobile/task-tab.mjs');

test.beforeEach(() => {
  browser = null;
  browserSession = session;
  owner = user.id;
  role = 'owner';
  bearerUser = user;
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
  assert.equal(granted.headers.get('location'), origin + '/dashboard/inboxes?view=task');
  assert.equal(granted.headers.get('x-frame-options'), 'DENY');
  assert.match(granted.headers.get('set-cookie'), /Secure.*HttpOnly|HttpOnly.*Secure/i);
  assert.ok(!granted.headers.get('set-cookie').includes(token));
});

test('the automations page opens with its own API routes and nothing else', async () => {
  const { redeem } = await pair('automations');
  const grant = await redeem();
  assert.equal(grant.headers.get('location'), origin + '/dashboard/automations?view=task');
  for (const [path, accepted, method] of [
    ['/dashboard/automations?view=task', true], ['/api/automations', true], ['/api/no-approval-rules', true],
    // Counting waiting forwards before a delete. Deciding on one stays out.
    ['/api/approvals', true], ['/api/approvals', false, 'POST'], ['/api/approvals', false, 'PATCH'], ['/api/approvals/some-id', false],
    ['/api/approvals/some-id', false, 'POST'],
    ['/api/no-approval-rules/some-id', false, 'PATCH'],
    ['/dashboard/keys', false], ['/api/api-keys', false], ['/api/inboxes', false], ['/api/automations-other', false],
  ]) assert.equal(await authenticates(grant, path, method), accepted, path);
});

test('a switch in the app replaces the paired sign-in of the same person, never of another', async () => {
  const cookies = {};
  const redeem = async () => {
    const { url } = await pair();
    const start = await GET(new NextRequest(endpoint + '?pair=' + 'N'.repeat(43)));
    const secret = start.cookies.get(pairCookie).value;
    const proof = new URL(start.headers.get('location')).searchParams.get('proof');
    assert.ok(url);
    const { context } = await (await issue({ target: 'mailbox', workspaceId: workspace, proof })).json();
    const reply = await GET(new NextRequest(endpoint + '?context=' + context, { headers: {
      Cookie: Object.entries({ ...cookies, [pairCookie]: secret }).map(pair => pair.join('=')).join('; ') } }));
    return reply;
  };
  const keep = reply => {
    assert.equal(reply.headers.get('location'), origin + '/dashboard/inboxes?view=task');
    for (const name of [browserCookie, taskCookie]) cookies[name] = reply.cookies.get(name).value;
    return { ...cookies };
  };
  const landing = async values => {
    const request = new NextRequest(origin + '/dashboard/inboxes?view=task', { headers: { Cookie: browserCookie + '=' + values[browserCookie] } });
    await applyBrowserGrant(request);
    return request.cookies.get('mcpe_active_ws')?.value;
  };
  const home = workspace;
  try {
    const first = keep(await redeem());
    const again = keep(await redeem());
    assert.equal(again[taskCookie], first[taskCookie], 'the same workspace keeps its open tabs');
    workspace = active = 'second-workspace';
    const moved = keep(await redeem());
    assert.equal(await landing(moved), 'second-workspace');
    assert.notEqual(moved[taskCookie], first[taskCookie], 'an open tab can tell');
    assert.ok(![user.id, home, workspace].some(value => moved[taskCookie].includes(value)));
    // A paired sign-in of someone else is still never replaced.
    const { seal } = await import('@/lib/mobile/browser');
    cookies[browserCookie] = seal({ target: 'mailbox', user: 'someone-else', workspace, session, token, expires: Date.now() + 200000 }, 'browser');
    const refused = await redeem();
    assert.equal(refused.status, 403);
    assert.equal(refused.cookies.has(browserCookie), false);
    // Nor is a membership that ended before the browser came back.
    cookies[browserCookie] = first[browserCookie];
    const { redeem: late } = await pair();
    revoked = true;
    assert.equal((await late()).cookies.has(browserCookie), false);
  } finally { workspace = home; }
});

test('a tab from before a switch reloads instead of saving into the other workspace', async () => {
  let reloads = 0, sent = 0;
  const win = Object.assign(new EventTarget(), { document: { cookie: 'a=1; ' + taskCookie + '=one' },
    location: { reload() { reloads++; } }, fetch: async () => { sent++; } });
  const stop = watchTask(win);
  let handled = 0;
  win.addEventListener('submit', () => { handled++; });
  const submit = () => {
    const event = new Event('submit', { cancelable: true });
    win.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(submit(), false);
  await win.fetch('/api/inboxes/imap');
  win.document.cookie = 'a=1';
  assert.equal(submit(), false, 'an ended sign-in is the server’s to refuse');
  assert.deepEqual([handled, sent, reloads], [2, 1, 0]);
  win.document.cookie = taskCookie + '=two; a=1';
  assert.equal(submit(), true);
  await assert.rejects(win.fetch('/api/inboxes/imap'));
  assert.deepEqual([handled, sent, reloads], [2, 1, 2]);
  stop();
  assert.equal(submit(), false);
});

test('existing browser sessions must match both account and workspace', async () => {
  const { context } = await (await issue({ target: 'security', workspaceId: workspace })).json();
  const check = async value => {
    const response = await GET(new NextRequest(endpoint + '?context=' + value));
    return response.headers.get('location') ?? response.status;
  };
  const refused = 403;
  browser = user;
  assert.equal(await check(context), origin + '/dashboard/security?view=task');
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

async function safari(target = 'mailbox', extra = {}) {
  const body = { target, workspaceId: workspace, ...extra };
  const { launch, context } = await (await issue({ ...body, safari: true })).json();
  const link = endpoint + '?launch=' + launch;
  const start = await GET(new NextRequest(link));
  const secret = start.cookies.get(pairCookie).value;
  const headers = { Cookie: pairCookie + '=' + secret };
  const challenge = start.headers.get('location');
  const prefix = endpoint + '/challenge/' + launch + '.';
  assert.ok(challenge.startsWith(prefix));
  const proof = challenge.slice(prefix.length);
  assert.match(proof, /^[\w-]{43}$/);
  assert.equal(new URL(challenge).search, '');
  assert.equal(challengeRoute.POST, undefined);
  const page = await challengeRoute.GET(new NextRequest(challenge, { headers }));
  assert.equal(page.status, 200);
  const html = await page.text();
  const wait = endpoint + '?wait=' + launch;
  assert.ok(html.includes('content="0;url=/api/mobile/handoff?wait=' + launch + '"'));
  assert.doesNotMatch(html, /<(script|link|img|iframe)|\s(src|href|style)=/i);
  assert.match(html, /<svg[^>]*aria-hidden="true"/);
  assert.match(html, /role="status"/);
  const css = html.match(/<style>([\s\S]+?)<\/style>/)[1];
  assert.match(css, /prefers-color-scheme:dark/);
  assert.match(css, /system-ui/);
  assert.match(html, /<title>MCPEmails<\/title>/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /animation:reveal .18s .45s/);
  assert.match(css, /clip-path:inset\(50%\)/);
  assert.doesNotMatch(css, /url\(|@import/i);
  const digest = createHash('sha256').update(css).digest('base64');
  const policy = page.headers.get('content-security-policy');
  assert.ok(policy.includes("style-src 'sha256-" + digest + "'"));
  assert.match(policy, /default-src 'none'/);
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/);
  for (const response of [page, start]) {
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
  }
  for (const value of [secret, user.id, workspace, token, session]) assert.ok(!(html + challenge + link).includes(value));
  const redeem = (extra = {}) => GET(new NextRequest(wait, { headers, ...extra }));
  return { link, challenge, wait, launch, headers, context, redeem, approve: (more = {}) => issue({ ...body, launch, proof, ...more }) };
}

test('Safari waits for app approval and consumes the scoped grant exactly once in that same browser', async () => {
  const { redeem, approve, challenge, wait, headers, context } = await safari();
  for (const invalid of [
    challenge + '?wait=other', challenge + '/more', challenge.replace('/challenge/', '?challenge='),
    challenge.replace('/challenge/', '/other/'), challenge.slice(0, -1),
  ]) {
    const denied = await challengeRoute.GET(new NextRequest(invalid, { headers }));
    assert.match(denied.headers.get('location'), /auth\/error/);
  }
  const pending = redeem();
  const response = await (await approve()).json();
  assert.equal(response.paired, true);
  assert.equal(response.context, context);
  for (const url of [challenge, wait]) {
    const missing = await GET(new NextRequest(url));
    if (url === wait) assert.equal(missing.status, 403);
    else assert.match(missing.headers.get('location'), /auth\/error/);
  }
  const legacy = await GET(new NextRequest(endpoint + '?context=' + context, { headers }));
  assert.equal(legacy.cookies.has(browserCookie), false);
  const result = await pending;
  assert.equal(result.headers.get('location'), origin + '/dashboard/inboxes?view=task');
  assert.ok(result.cookies.has(browserCookie));
  assert.equal(result.cookies.get(pairCookie).maxAge, 0);
  assert.equal(grants.size, 0);
  assert.equal((await redeem({ signal: AbortSignal.abort() })).cookies.has(browserCookie), false);
});

test('Safari refuses cross-account, revoked, stale-cookie and changed-workspace sessions', async () => {
  for (const mode of ['user', 'revoked', 'workspace', 'stale', 'existing']) {
    browser = null;
    revoked = false;
    active = workspace;
    const { approve, redeem, headers } = await safari();
    assert.ok((await approve()).ok);
    if (mode === 'user') browser = { ...user, id: 'another' };
    if (mode === 'revoked') revoked = true;
    if (mode === 'workspace') { browser = user; active = 'another'; }
    if (mode === 'stale') headers.Cookie += '; ' + cookieName + '=stale';
    if (mode === 'existing') browser = user;
    const result = await redeem();
    assert.equal(result.cookies.has(browserCookie), false);
    if (mode === 'existing') assert.equal(result.headers.get('location'), origin + '/dashboard/inboxes?view=task');
    else {
      assert.equal(result.status, 403);
      assert.equal(result.headers.get('location'), null);
    }
  }
});

test('Safari rejects tampered, framed, expired and retargeted launches before authorizing', async t => {
  const { approve, link, launch } = await safari();
  assert.ok(!(await approve({ target: 'keys' })).ok);
  assert.ok(!(await approve({ workspaceId: 'other' })).ok);
  assert.ok(!(await approve({ launch: launch.replace('mailbox', 'keys') })).ok);
  const framed = await GET(new NextRequest(link, { headers: { 'Sec-Fetch-Dest': 'iframe' } }));
  assert.equal(framed.cookies.has(pairCookie), false);
  assert.equal((await GET(new NextRequest(link.replace('mailbox', 'keys')))).cookies.has(pairCookie), false);
  const future = Date.now() + 61000;
  t.mock.method(Date, 'now', () => future);
  assert.equal((await GET(new NextRequest(link))).cookies.has(pairCookie), false);
  assert.ok(!(await approve()).ok);
  assert.equal(grants.size, 0);
});

test('Microsoft requires a paired browser and limits the grant to the ordinary Outlook consent flow', async () => {
  assert.equal((await issue({ target: 'microsoft', workspaceId: workspace })).status, 403);
  assert.equal((await issue({ target: 'microsoft', workspaceId: null, proof: 'A'.repeat(43) })).status, 403);
  const { redeem } = await pair('microsoft');
  const grant = await redeem();
  assert.equal(grant.headers.get('location'), origin + '/auth/outlook?from=mobile');
  const cookie = browserCookie + '=' + grant.cookies.get(browserCookie).value;
  for (const [path, accepted] of [
    ['/auth/outlook?from=mobile', true],
    ['/auth/outlook/callback?state=' + 's'.repeat(43), true],
    ['/auth/outlook/callback?state=' + 's'.repeat(43) + '&admin_consent=True', false],
    ['/auth/outlook?from=mobile&shared=other', false],
    ['/dashboard/inboxes', false],
    ['/api/inboxes/imap', false],
  ]) {
    const request = new NextRequest(origin + path, { headers: { Cookie: cookie } });
    await applyBrowserGrant(request);
    assert.equal(request.cookies.has(cookieName), accepted, path);
  }
  assert.equal((await redeem()).cookies.has(browserCookie), false);
});

async function authenticates(grant, path, method = 'GET', source = origin) {
  const request = new NextRequest(origin + path, { method, headers: {
    Cookie: browserCookie + '=' + grant.cookies.get(browserCookie).value, Origin: source,
  } });
  await applyBrowserGrant(request);
  return request.cookies.has(cookieName);
}

test('assistant setup is bound to the initiating browser and never logs it into general OAuth or inbox routes', async () => {
  const { redeem, url } = await pair('assistant');
  const missing = await GET(new NextRequest(url));
  assert.equal(missing.status, 403);
  assert.match(await missing.text(), /Connect an AI assistant/);
  const grant = await redeem();
  assert.equal(grant.headers.get('location'), origin + '/onboarding/mobile/assistant');
  assert.equal(grant.cookies.get('__Host-mcpe-consent').maxAge, 0);
  assert.equal(await authenticates(grant, '/onboarding/mobile/assistant'), true);
  for (const path of ['/onboarding/mobile/inbox','/api/onboarding/status','/dashboard','/authorize','/api/oauth/authorize','/api/inboxes/imap']) {
    assert.equal(await authenticates(grant, path), false);
    assert.equal(await authenticates(grant, path, 'POST'), false);
  }
  assert.equal((await redeem()).status, 403);
});

test('Safari inbox setup allows only discovery, the web save handlers and a scoped Outlook return', async () => {
  const { approve, redeem } = await safari('inbox');
  assert.equal((await approve()).status, 200);
  const grant = await redeem();
  assert.equal(grant.headers.get('location'), origin + '/onboarding/mobile/inbox');
  for (const path of ['/onboarding/mobile/inbox', '/api/onboarding/detect?domain=example.com',
    '/auth/outlook?from=onboarding&return_to=%2Fonboarding%2Fmobile%2Finbox', '/auth/outlook/callback?state=' + 'S'.repeat(43)])
    assert.equal(await authenticates(grant, path), true, path);
  for (const endpoint of ['imap','app-password','fastmail-app-password']) {
    const path = '/api/inboxes/' + endpoint;
    assert.equal(await authenticates(grant, path, 'POST'), true);
    assert.equal(await authenticates(grant, path, 'GET'), false);
    assert.equal(await authenticates(grant, path, 'POST', 'https://other.invalid'), false);
  }
  for (const path of ['/auth/outlook?from=mobile','/auth/outlook?from=onboarding&return_to=%2Fauthorize',
    '/api/inboxes','/dashboard/inboxes','/api/onboarding/inbox-proof','/api/api-keys','/onboarding/mobile/assistant']) {
    assert.equal(await authenticates(grant, path), false);
    assert.equal(await authenticates(grant, path, 'POST'), false);
  }
});

test('the automations page opens with automation access only, and cannot change which sends skip approval', async () => {
  const { approve, redeem } = await safari('automations');
  assert.equal((await approve()).status, 200);
  const grant = await redeem();
  assert.equal(grant.headers.get('location'), origin + '/dashboard/automations?view=task');
  for (const path of ['/dashboard/automations', '/api/automations', '/api/automations/x/runs', '/api/no-approval-rules', '/api/approvals'])
    assert.equal(await authenticates(grant, path), true, path);
  assert.equal(await authenticates(grant, '/api/automations/x', 'PATCH'), true);
  for (const path of ['/api/approvals', '/api/approvals/x', '/api/no-approval-rules', '/api/no-approval-rules/pause', '/api/api-keys', '/api/inboxes/imap'])
    assert.equal(await authenticates(grant, path, 'POST'), false, path);
});

test('mailbox tasks outlast the launch link, other tasks do not, and the app token still caps both', async t => {
  const maxAge = async target => {
    const { approve, redeem } = await safari(target);
    await approve();
    return (await redeem()).cookies.get(browserCookie).maxAge;
  };
  // The test token lives 15 minutes, so it is the limit for a mailbox task.
  const inbox = await maxAge('inbox');
  assert.ok(inbox > 14 * 60 && inbox <= 15 * 60, String(inbox));
  for (const target of ['security', 'deleteAccount', 'assistant', 'mailbox', 'imap']) {
    const seconds = await maxAge(target);
    assert.ok(seconds > 4 * 60 && seconds <= 5 * 60, target + ' ' + seconds);
  }
  const { approve, redeem } = await safari('inbox');
  await approve();
  const grant = await redeem();
  const start = Date.now();
  t.mock.method(Date, 'now', () => start + 10 * 60_000);
  assert.equal(await authenticates(grant, '/onboarding/mobile/inbox'), true);
  assert.equal(await authenticates(grant, '/api/inboxes/imap', 'POST'), true);
  t.mock.method(Date, 'now', () => start + 15 * 60_000);
  assert.equal(await authenticates(grant, '/onboarding/mobile/inbox'), false);
});

test('an ended task explains how to reopen it from the app and grants nothing', async () => {
  for (const task of ['inbox', 'assistant']) {
    const reply = await GET(new NextRequest(endpoint + '?ended=' + task));
    assert.equal(reply.status, 403);
    assert.equal(reply.cookies.getAll().length, 0);
    assert.match(await reply.text(), /mcpemails-dev:\/\/browser\/complete"/);
  }
  const other = await GET(new NextRequest(endpoint + '?ended=keys'));
  assert.equal(other.headers.get('location'), origin + '/auth/error?reason=mobile_context');
});

test('setup requires exact workspace, fresh browser proof and current mailbox rights', async () => {
  for (const target of ['inbox', 'assistant']) {
    assert.equal((await issue({ target, workspaceId: workspace })).status, 403);
    assert.equal((await issue({ target, workspaceId: null, safari: true })).status, 403);
    const paired = await pair(target);
    browser = user;
    assert.equal((await GET(new NextRequest(paired.url))).status, 403);
    const existing = await paired.redeem();
    assert.equal(existing.headers.get('location'), origin + '/onboarding/mobile/' + target);
    assert.equal(existing.cookies.has(browserCookie), false);
    browser = null;
    const mismatch = await pair(target);
    browser = { ...user, id: 'other' };
    assert.equal((await mismatch.redeem()).status, 403);
    browser = null;
  }
  const waiting = await pair('inbox');
  role = 'viewer';
  assert.equal((await waiting.redeem()).status, 403);
  assert.equal((await issue({ target: 'inbox', workspaceId: workspace, safari: true })).status, 403);
});

test('the verified Apple staging pin works without a site password and never broadens the grant', async t => {
  const email = 'example@privaterelay.appleid.com';
  const key = 'STAGING_APPLE_RELAY_SHA256';
  const previous = process.env[key];
  t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  process.env[key] = createHash('sha256').update(email).digest('hex');
  bearerUser = { ...user, email, app_metadata: { provider: 'apple' }, identities: [{
    provider: 'apple', user_id: user.id, identity_data: { email, sub: 'subject', email_verified: true },
  }] };
  const grant = await (await pair('inbox')).redeem();
  assert.equal(await authenticates(grant, '/api/inboxes/imap', 'POST'), true);
  assert.equal(await authenticates(grant, '/api/settings'), false);
  bearerUser.identities = [];
  assert.equal(await authenticates(grant, '/api/inboxes/imap', 'POST'), false);
});

test('Outlook may return to the fixed mobile inbox only', async () => {
  const { onboardingReturnCookieValue: value, onboardingReturnTarget: target } = await import('@/lib/onboarding/outlook-return');
  assert.equal(target(value('/onboarding/mobile/inbox')), '/onboarding/mobile/inbox');
  for (const path of ['//example.org','/onboarding/mobile/assistant','/onboarding/mobile/inbox?redirect=other'])
    assert.equal(target(value(path)), '/onboarding');
});

test('ticketless same-tab Claude prefill replaces the browser document and clears any old launch hint', async () => {
  const { runInNewContext } = await import('node:vm');
  const { GET: launch } = await import('../consent/launch/route.ts');
  const pathname = '/api/mobile/consent/launch';
  const response = launch(new Request(origin + pathname));
  assert.equal(response.status, 200);
  const { JSDOM } = await import('jsdom');
  const script = JSDOM.fragment(await response.text()).querySelector('script').textContent;
  const writes = [];
  const destinations = [];
  runInNewContext(script, {
    history: { replaceState() {} },
    location: { pathname, hash: '#Claude', replace: url => destinations.push(url) },
    sessionStorage: { removeItem: name => writes.push(name), setItem: () => writes.push('unexpected ticket') },
  }, { timeout: 1000 });
  assert.deepEqual(writes, ['mcpe.assistantLaunch']);
  assert.equal(destinations.length, 1);
  const next = new URL(destinations[0]);
  assert.equal(next.origin + next.pathname, 'https://claude.ai/customize/connectors');
  assert.equal(next.searchParams.get('connectorUrl'), origin + '/api/mcp');
  assert.equal(next.searchParams.get('modal'), 'add-custom-connector');
});

test('assistant Safari receipt and sealed marker match only the initiating user and paired browser', async () => {
  const { markerCookie, readMarker } = await import('@/lib/mobile/assistant-attempt');
  for (const signedIn of [false, true]) {
    browser = signedIn ? user : null;
    browserSession = 'independent-session';
    const { approve, redeem } = await safari('assistant');
    const approved = await (await approve()).json();
    assert.match(approved.attempt, /^[\w-]{43}$/);
    const result = await redeem();
    assert.equal(result.headers.get('location'), origin + '/onboarding/mobile/assistant');
    assert.ok(!result.headers.get('location').includes(approved.attempt));
    const cookie = result.cookies.get(markerCookie);
    assert.ok(cookie.httpOnly && cookie.secure);
    const marker = readMarker(cookie.value);
    assert.equal(marker.safari, true);
    assert.equal(marker.web, signedIn);
    if (signedIn) {
      assert.equal(marker.source, browserSession);
      const { approvedAttempt, redeemedAttempt, connectionAttempt } = await import('@/lib/mobile/assistant-attempt');
      const redirect = 'https://claude.ai/api/mcp/auth_callback';
      await approvedAttempt(cookie.value, user.id, workspace, 'a', redirect, false, async () => session);
      await redeemedAttempt(user.id, workspace, 'a', 'wrong');
      assert.equal(await connectionAttempt(user.id, workspace, 'wrong', session), undefined);
      await approvedAttempt(cookie.value, user.id, workspace, 'b', redirect, false, async () => browserSession);
      await redeemedAttempt(user.id, workspace, 'b', 'verified');
      assert.equal(await connectionAttempt(user.id, workspace, 'verified', browserSession), undefined);
      assert.equal((await connectionAttempt(user.id, workspace, 'verified', session)).attempt, approved.attempt);
    }
    assert.equal(marker.session, session);
    assert.equal(marker.attempt, approved.attempt);
    assert.equal(result.cookies.has(browserCookie), !signedIn);
  }
});

test('repair hints survive web sign-in and are limited to the current workspace and visible mailbox', async () => {
  const detail = { target: 'mailbox', workspaceId: workspace, mailboxId };
  const url = origin + '/dashboard/inboxes?view=task&repair=' + mailboxId;
  assert.equal((await issue({ ...detail, mailboxId: 'unknown' })).status, 403);
  assert.equal((await issue({ ...detail, target: 'keys' })).status, 403);
  const flow = await safari('mailbox', { mailboxId });
  assert.ok(!flow.link.includes(mailboxId));
  assert.equal((await flow.approve({ mailboxId: undefined })).status, 403);
  assert.ok((await flow.approve()).ok);
  assert.equal((await flow.redeem()).headers.get('location'), url);
  const { context } = await (await issue(detail)).json();
  const request = () => GET(new NextRequest(endpoint + '?context=' + context));
  assert.match((await request()).headers.get('location'), /login/);
  browser = user;
  assert.equal((await request()).headers.get('location'), url);
  owner = 'another-member';
  assert.equal((await request()).status, 403);
  assert.equal((await issue(detail)).status, 403);
  owner = user.id;
  role = 'viewer';
  assert.equal((await request()).status, 403);
});

test('assistant selection is signed and inbox receipts are scoped to the launch', async () => {
  const { readMarker } = await import('@/lib/mobile/assistant-attempt');
  for (const assistantClient of ['claude','chatgpt','chatgpt_existing','muse']) {
    const flow = await safari('assistant', { assistantClient });
    assert.equal((await flow.approve({ assistantClient: undefined })).status, 403);
    assert.ok((await flow.approve()).ok);
    const response = await flow.redeem();
    assert.equal(response.headers.get('location'), origin + '/onboarding/mobile/assistant?client=' + assistantClient);
  }
  assert.equal((await issue({ target:'assistant', workspaceId:workspace, safari:true, assistantClient:'../keys' })).status, 400);
  const inbox = await safari('inbox');
  const { attempt } = await (await inbox.approve()).json();
  const result = await inbox.redeem();
  assert.match(attempt, /^[\w-]{43}$/);
  assert.equal(readMarker(result.cookies.get('__Host-mcpe-inbox').value).attempt, attempt);
  assert.equal(result.cookies.has('__Host-mcpe-assistant'), false);
});

test('recovery never falls through to a mismatched dashboard, clears only this browser on explicit same-origin POST', async () => {
  const { url } = await pair('inbox');
  const cookie = cookieName + '.0=old; sb-other-auth-token=another';
  const page = await GET(new NextRequest(url, { headers: { cookie } }));
  assert.equal(page.status, 403);
  const html = await page.text();
  assert.match(html, /Connect an inbox/);
  assert.doesNotMatch(html, /assistant|dashboard|<script|old;|another/);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.cookies.has(cookieName + '.0'), false);
  const nonce = page.cookies.get('__Host-mcpe-recover');
  assert.ok(nonce.httpOnly && nonce.secure);
  const form = new URLSearchParams([...html.matchAll(/name="(proof|state)" value="([\w-]+)"/g)].map(m => [m[1],m[2]]));
  assert.equal(form.size, 2);
  const body = form.toString();
  const post = (extra = {}) => POST(new NextRequest(endpoint + '?recover=1', {
    method: 'POST', body, headers: { origin, 'content-length':String(body.length),
      'content-type':'application/x-www-form-urlencoded', cookie:cookie + '; ' + nonce.name + '=' + nonce.value, ...extra },
  }));
  for (const extra of [{origin:'https://example.invalid'}, {cookie}, {'sec-fetch-site':'cross-site'},
    {cookie:cookie.replace('old','new') + '; ' + nonce.name + '=' + nonce.value}]) {
    const denied = await post(extra);
    assert.equal(denied.status,403);
    assert.equal(denied.headers.get('set-cookie'), null);
    assert.match(denied.headers.get('content-type'), /^text\/html/);
    const message = await denied.text();
    assert.match(message, /Couldn’t confirm browser sign-out/);
    assert.match(message, /Return to MCPEmails/);
    assert.doesNotMatch(message, /<form|sign-in cleared|\?retry=/);
  }
  const success = await post();
  assert.equal(success.status, 200);
  assert.equal(success.cookies.get(cookieName + '.0').maxAge,0);
  assert.equal(success.cookies.has('sb-other-auth-token'),false);
  assert.match(await success.text(), /Browser sign-in cleared/);
});

test('browser recovery tolerates Web Request adapters and streamed Safari posts without trusting length or origin', async () => {
  const { url } = await pair('inbox');
  const auth = cookieName + '.0=first; ' + cookieName + '.1=second';
  const page = await GET(new NextRequest(url, { headers: { cookie: auth + '; ' + browserCookie + '=old' } }));
  const nonce = page.cookies.get('__Host-mcpe-recover');
  const form = new URLSearchParams([...(await page.text()).matchAll(/name="(proof|state)" value="([\w-]+)"/g)].map(m => [m[1], m[2]]));
  const cookie = nonce.name + '=' + nonce.value + '; ' + auth;
  const post = (headers, body = form.toString()) => POST(new Request(endpoint + '?recover=1', {
    method: 'POST', body, headers: { cookie, 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', ...headers },
  }));
  for (const headers of [{ origin }, { referer: origin + '/', 'sec-fetch-site': 'same-origin' }]) {
    const response = await post(headers);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    assert.match(await response.text(), /Browser sign-in cleared/);
    for (const name of [cookieName + '.0', cookieName + '.1', nonce.name]) assert.equal(response.cookies.get(name).maxAge, 0);
  }
  for (const [headers, body] of [
    [{}, undefined],
    [{ referer: origin + '.invalid/' }, undefined],
    [{ origin: 'null', referer: origin }, undefined],
    [{ origin, 'content-type': 'application/json' }, undefined],
    [{ origin, 'content-length': '1' }, form.toString() + 'a'.repeat(300)],
    [{ origin }, form.toString() + '&state=extra'],
    [{ origin }, 'state=' + form.get('state') + '&proof=' + '0'.repeat(64)],
  ]) {
    const denied = await post(headers, body);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('set-cookie'), null);
    assert.match(await denied.text(), /Couldn’t confirm browser sign-out/);
  }
});

test('shared inbox onboarding accepts only an exact delegated request and a well-formed state', async () => {
  const { outlookState } = await import('@/lib/email-providers/outlook-shared');
  const { redeem } = await pair('inbox');
  const response = await redeem();
  const start = '/auth/outlook?from=onboarding&return_to=%2Fonboarding%2Fmobile%2Finbox&shared=';
  const admin = '/auth/outlook/admin-consent/link';
  assert.ok(await authenticates(response, admin));
  assert.ok(await authenticates(response, admin + '?shared=1'));
  for (const suffix of ['?shared=0', '?shared=1&shared=1', '?shared=1&other=x'])
    assert.equal(await authenticates(response, admin + suffix), false);
  assert.equal(await authenticates(response, admin + '?shared=1', 'POST'), false);
  const address = 'team@example.invalid';
  assert.ok(await authenticates(response, start + address));
  for (const value of ['', 'not-an-email', address + '&shared=' + address, address + '&admin_consent=true'])
    assert.equal(await authenticates(response, start + value), false);
  const callback = '/auth/outlook/callback?state=';
  const state = outlookState('S'.repeat(43), address);
  assert.ok(await authenticates(response, callback + state));
  for (const suffix of ['.extra', '&admin_consent=1', '&state=' + state])
    assert.equal(await authenticates(response, callback + state + suffix), false);
  const mailbox = await (await pair('mailbox')).redeem();
  for (const path of ['/api/onboarding/detect?domain=example.invalid', '/onboarding/mobile/inbox']) {
    assert.equal(await authenticates(mailbox, path), true);
    assert.equal(await authenticates(mailbox, path, 'POST'), false);
  }
});

test('production pairing challenge redirects only to the production app', async () => {
  Object.assign(process.env, {
    MOBILE_PRODUCTION_API: 'enabled', APP_ENV: 'production', NEXT_PUBLIC_APP_ENV: 'production',
    NEXT_PUBLIC_APP_URL: 'https://mcpemails.com', NEXT_PUBLIC_SUPABASE_URL: 'https://swvaxorwumispmjaaszb.supabase.co',
    SUPABASE_URL: '', VERCEL: '1', VERCEL_ENV: 'production', VERCEL_REGION: 'arn1',
  });
  const query = '?pair=' + 'N'.repeat(43);
  assert.equal((await GET(new NextRequest(endpoint + query))).status, 404);
  const result = await GET(new NextRequest('https://mcpemails.com/api/mobile/handoff' + query));
  assert.match(result.headers.get('location'), /^mcpemails:\/\/browser\/paired\?/);
});

test('mailbox handoffs preserve task scope after provider success, cancellation, and errors', async t => {
  const origin = 'https://mcpemails.com';
  const previous = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = origin;
  t.after(() => { process.env.NEXT_PUBLIC_APP_URL = previous; });
  const { NextResponse } = await import('next/server');
  const { mailboxStart, mailboxReturn, mailboxNonce } = await import('@/lib/mobile/mailbox-task');
  for (const provider of ['gmail', 'outlook', 'fastmail', 'zoho']) {
    const route = origin + '/auth/' + provider;
    const start = new Request(route + '?view=task');
    const nonce = mailboxNonce(start);
    assert.match(nonce, /^task_[\w-]{43}$/);
    const state = provider === 'outlook' ? 'shared.' + nonce + '.opaque' : nonce;
    const authorize = 'https://provider.example/authorize?state=' + state;
    const launch = mailboxStart(start, NextResponse.redirect(authorize));
    assert.equal(launch.headers.get('location'), authorize);
    assert.equal(launch.cookies.get('mailbox-task-return').path, '/auth/' + provider + '/callback');
    const request = new NextRequest(route + '/callback?state=' + state);
    for (const result of ['connected=' + provider, 'error=cancelled', 'error=invalid_state', 'error=inbox_limit_reached']) {
      const redirect = NextResponse.redirect(origin + '/dashboard?onboarding_client=claude&' + result);
      const url = new URL(mailboxReturn(request, redirect).headers.get('location'));
      assert.equal(url.pathname, '/dashboard/inboxes');
      assert.equal(url.searchParams.get('view'), 'task');
      assert.equal(url.searchParams.has('onboarding_client'), false);
      assert.ok(url.search.includes(result));
    }
    const cancelled = new NextRequest(route + '/callback?error=access_denied', { headers: { cookie: 'mailbox-task-return=1' } });
    const redirect = () => NextResponse.redirect(origin + '/dashboard?error=cancelled');
    assert.match(mailboxReturn(cancelled, redirect()).headers.get('location'), /view=task/);
    const ordinary = new NextRequest(route + '/callback?state=' + mailboxNonce(new Request(route)), { headers: cancelled.headers });
    assert.equal(mailboxReturn(ordinary, redirect()).headers.get('location'), origin + '/dashboard?error=cancelled');
    assert.match(mailboxStart(start, redirect()).headers.get('location'), /view=task/);
    const login = mailboxStart(start, NextResponse.redirect(origin + '/login?next=/dashboard'));
    assert.equal(new URL(login.headers.get('location')).searchParams.get('redirect'), '/dashboard/inboxes?view=task');
  }
});

test('a task start cannot present or accept a paid mailbox quote', async t => {
  const consent = mock.module('@/lib/stripe/mailbox-consent', { namedExports: {
    mailboxConsent: async ({ token }) => {
      assert.equal(token, '');
      return { quote: { token: 'unused', due: '$3' } };
    },
  } });
  t.after(() => consent.restore());
  const { beginMailboxOAuth } = await import('@/lib/stripe/mailbox-oauth');
  const url = process.env.NEXT_PUBLIC_APP_URL + '/auth/gmail?view=task';
  for (const options of [{}, { method: 'POST', body: new URLSearchParams({ quote: 'other-tab' }) }]) {
    const { response } = await beginMailboxOAuth(new Request(url, options), {}, workspace, user.id, 'gmail');
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), process.env.NEXT_PUBLIC_APP_URL + '/dashboard/inboxes?view=task&error=inbox_limit_reached');
    assert.equal(await response.text(), '');
  }
});

test('Gmail task reconnect verifies the entire scoped nonce and inbox binding', async () => {
  const { gmailState, matchesGmailReconnect } = await import('@/lib/oauth/gmail-grant');
  const { isMailboxTaskReturn } = await import('@/lib/mobile/mailbox-task');
  const state = gmailState('inbox-a', true);
  assert.ok(isMailboxTaskReturn(new NextRequest(origin + '/auth/gmail/callback?state=' + state)));
  assert.ok(matchesGmailReconnect(state, 'inbox-a'));
  assert.equal(matchesGmailReconnect(state, 'inbox-b'), false);
  assert.equal(matchesGmailReconnect(state.slice(5), 'inbox-a'), false);
});
