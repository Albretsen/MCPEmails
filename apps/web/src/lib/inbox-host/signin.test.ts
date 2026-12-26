// Signing in on the inbox host, against a small stand-in for Supabase Auth
// that keeps the rules the code relies on: that a `magiclink` opens an account
// for an address nobody has, that a code is single use, and that a sign-up on
// the main site is confirmed without its address being checked.
//
// Run: npm run test:inbox-host-signin (from apps/web).
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { FakeSupabase } from '@/lib/billing/fake-supabase';
import * as realResend from '@/lib/email/resend';

process.env.NEXT_PUBLIC_APP_URL = 'https://mcpemails.com';
process.env.RESEND_API_KEY = 'test-key';
process.env.ENCRYPTION_KEY = '7'.repeat(64);
delete process.env.APP_ENV;

const ORIGIN = 'https://inbox.mcpemails.com';
const CONSENT = '/authorize?client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fmcp-oauth-client-metadata&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&state=s';
const ME = 'person@example.com';

interface Account {
  id: string; email: string; created_at: string; confirmed: boolean; banned?: boolean; password: string | null;
  app_metadata: { provider: string; providers: string[] };
  identities: Array<{ provider: string; identity_data: Record<string, unknown> }>;
  code?: string;
}
interface Sent { to: string; from: string; subject: string; text: string; html: string }

let db: FakeSupabase;
let accounts: Account[];
let session: Account | null;
let signedOut: unknown[];
let sent: Sent[];
let hits: Map<string, number>;
let later: Array<Promise<unknown>>;
let jar: Map<string, { value: string; options: Record<string, unknown> }>;
let ssoDomain: string | null;
let google: { account?: Account; error?: string } | null;
let oauthStart: Record<string, unknown> | null;
let notices: string[];
let codes = 0;

const now = () => new Date().toISOString();
const YEAR_AGO = '2026-01-01T00:00:00Z';

function account(over: Partial<Account> = {}): Account {
  const made: Account = {
    id: `user-${accounts.length + 1}`, email: ME, created_at: YEAR_AGO, confirmed: true, password: 'known-to-someone',
    app_metadata: { provider: 'email', providers: ['email'] },
    identities: [{ provider: 'email', identity_data: { email: ME } }], ...over,
  };
  accounts.push(made);
  db.seed('users', [{ id: made.id, email: made.email, unsubscribed_categories: [] }]);
  db.seed('workspaces', [{ id: `ws-${made.id}`, owner_id: made.id, acquisition_source: null, acquisition_device: null, acquisition_country: null }]);
  return made;
}
const find = (email: string) => accounts.find((one) => one.email === email);
const problem = (message: string, code?: string) => ({ data: { user: null, properties: null, url: null }, error: { message, code } });

const signUp = (email: string, confirmed: boolean) =>
  account({ email, created_at: now(), confirmed, password: 'random', identities: [{ provider: 'email', identity_data: { email } }] });

const admin = {
  createUser: async ({ email, email_confirm }: { email: string; email_confirm?: boolean }) => {
    const taken = accounts.some((one) => one.email === email || one.identities.some(({ identity_data }) => identity_data.email === email));
    if (taken) return problem('already registered', 'email_exists');
    return { data: { user: signUp(email, email_confirm === true) }, error: null };
  },
  generateLink: async ({ type, email }: { type: string; email: string }) => {
    assert.equal(type, 'magiclink');
    const user = find(email) ?? signUp(email, false);
    user.code = String(12345678 + codes++);
    return { data: { user, properties: { email_otp: user.code } }, error: null };
  },
  deleteUser: async (id: string) => { accounts = accounts.filter((one) => one.id !== id); return { error: null }; },
};
const auth = {
  getUser: async () => ({ data: { user: session } }),
  verifyOtp: async ({ email, token }: { email: string; token: string }) => {
    const user = find(email);
    if (!user || user.code !== token) return problem('Token has expired or is invalid', 'otp_expired');
    if (user.banned) return problem('User is banned', 'user_banned');
    user.code = undefined;
    user.confirmed = true;
    session = user;
    return { data: { user }, error: null };
  },
  signOut: async (options: unknown) => { signedOut.push(options); session = null; return { error: null }; },
  signInWithOAuth: async (options: Record<string, unknown>) => { oauthStart = options; return { data: { url: 'https://auth.example/google' }, error: null }; },
  exchangeCodeForSession: async () => {
    if (!google?.account) return problem(google?.error ?? 'bad code');
    session = google.account;
    return { data: { user: session }, error: null };
  },
};

const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Record<string, unknown> }) => void };
nodeMock.module('next/server', { namedExports: { NextRequest: Request, after: (work: () => unknown) => { later.push(new Promise(setImmediate).then(work)); } } });
nodeMock.module('next/headers', {
  namedExports: {
    cookies: async () => ({
      get: (name: string) => jar.get(name),
      set: (name: string, value: string, options: Record<string, unknown>) => { jar.set(name, { value, options }); },
      delete: (name: string) => { jar.delete(name); },
    }),
  },
});
nodeMock.module('@/lib/supabase/server', {
  namedExports: { createClient: async () => ({ auth, rpc: async () => ({ data: session?.password !== null, error: null }) }) },
});
nodeMock.module('@/lib/supabase/service', {
  namedExports: { createServiceRoleClient: () => Object.assign(Object.create(db), { auth: { admin } }) },
});
nodeMock.module('@/lib/rate-limit', {
  namedExports: {
    checkRateLimit: async (key: string, max: number) => { hits.set(key, (hits.get(key) ?? 0) + 1); return hits.get(key)! > max; },
  },
});
nodeMock.module('@/lib/email/resend', {
  namedExports: { ...realResend, createResend: () => ({ emails: { send: async (mail: Sent) => { sent.push(mail); return { error: null }; } } }) },
});
const realNotice = await import('@/lib/email/account-link-reset');
nodeMock.module('@/lib/email/account-link-reset', {
  namedExports: { ...realNotice, sendAccountLinkResetNotice: async (_: unknown, id: string) => { notices.push(id); } },
});

const signin = await import('./signin.ts') as unknown as Record<string, (request: Request) => Promise<Response>>
  & Pick<typeof import('./signin.ts'), 'codeEmail' | 'signInUrl' | 'ATTEMPTS' | 'CODES'>;

beforeEach(() => {
  db = new FakeSupabase();
  db.onRpc('sso_sign_in_required', ({ p_email }) => ({ data: ssoDomain !== null && String(p_email).endsWith(`@${ssoDomain}`), error: null }));
  accounts = []; session = null; signedOut = []; sent = []; hits = new Map(); later = []; jar = new Map();
  ssoDomain = null; google = null; oauthStart = null; notices = [];
});

const settle = async () => { while (later.length) await later.shift(); };
const get = (path: string) => new Request(ORIGIN + path);
const post = (path: string, fields: Record<string, string>, ip = '203.0.113.7') =>
  new Request(ORIGIN + path, { method: 'POST', body: new URLSearchParams(fields), headers: { 'x-forwarded-for': ip, 'x-vercel-ip-country': 'NO' } });
async function ask(email = ME, next = CONSENT, ip?: string) {
  const response = await signin.sendCode(post('/signin', { email, next }, ip));
  await settle();
  return response;
}
async function enter(code: string, email = ME, next = CONSENT, ip?: string) {
  const response = await signin.verifyCode(post('/signin/code', { email, code, next }, ip));
  await settle();
  return response;
}
const lastCode = () => /\d{8}/.exec(sent.at(-1)!.text)![0];
/** The page as text. No page here may use the words the surface bans. */
async function text(response: Response): Promise<string> {
  const words = (await response.text()).replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
  assert.doesNotMatch(words, /password|app.specific|imap|smtp|dashboard|\u2014|soc ?2/i);
  return words;
}

test('the sign-in page offers a code and Google, and nothing to type but an address', async () => {
  const page = await (await signin.signInPage(get(signin.signInUrl(CONSENT)))).text();
  assert.deepEqual([...page.matchAll(/<input[^>]*name="(\w+)"/g)].map((m) => m[1]), ['next', 'email']);
  assert.doesNotMatch(page, /type="password"|<script/);
  assert.match(page, new RegExp(`/signin/google\\?next=${encodeURIComponent(CONSENT)}`.replace(/[.?*+()]/g, '\\$&').replace(/\\\\/g, '\\')));
  account();
  session = accounts[0];
  assert.equal((await signin.signInPage(get(signin.signInUrl(CONSENT)))).headers.get('location'), ORIGIN + CONSENT);
  assert.equal((await signin.signInPage(get('/signin?next=https://evil.example/'))).headers.get('location'), `${ORIGIN}/connect`);
});

test('what a visitor sends is escaped', async () => {
  const page = await (await signin.sendCode(post('/signin', { email: '"><script>alert(1)</script>', next: '/authorize?"><script>x</script>' }))).text();
  assert.doesNotMatch(page, /<script/);
  const shown = await (await signin.sendCode(post('/signin', { email: `o'brien&co@example.com`, next: '' }))).text();
  assert.doesNotMatch(shown, /o'brien/);
  await settle();
});

test('asking for a code gives the same answer whatever the address, looks nothing up and creates nothing', async () => {
  account();
  account({ email: 'waiting@example.com', confirmed: false });
  const pages = [];
  for (const email of [ME, 'waiting@example.com', 'nobody@example.com']) {
    const response = await signin.sendCode(post('/signin', { email, next: CONSENT }));
    assert.equal(sent.length, 0, 'nothing is sent before the answer');
    await settle();
    assert.equal(response.status, 200);
    pages.push((await response.text()).replaceAll(email, 'X'));
    assert.equal(sent.length, 1);
    assert.ok(jar.has('inbox_signin_code'), 'the cookie does not tell addresses apart either');
    sent = [];
    jar.clear();
  }
  assert.equal(new Set(pages).size, 1);
  assert.deepEqual(accounts.map(({ email, code }) => [email, code]), [[ME, undefined], ['waiting@example.com', undefined]]);
  assert.equal(db.table('users').length + db.table('workspaces').length, 4);
});

test('the code waits in an encrypted cookie for this host only, and the page does not hold it', async () => {
  const page = await (await ask()).text();
  const { value, options } = jar.get('inbox_signin_code')!;
  const code = lastCode();
  assert.deepEqual(options, { path: '/', httpOnly: true, sameSite: 'lax', secure: true, maxAge: 3600 });
  for (const visible of [page, value, Buffer.from(value, 'base64').toString('latin1')]) {
    assert.ok(!visible.includes(code));
  }
  assert.ok(!Buffer.from(value, 'base64').toString('latin1').includes(ME));
});

test('a name around the address is refused: it would be in the email, and get round the limit for the address', async () => {
  for (const email of [`Your account is locked <${ME}>`, `<${ME}>`, `x ${ME}`]) {
    assert.equal((await ask(email)).status, 400, email);
  }
  assert.equal(sent.length + jar.size, 0);
});

test('the email holds the code and no link', async () => {
  await ask();
  const [mail] = sent;
  assert.equal(mail.to, ME);
  assert.match(mail.subject, /sign-in code for MCPEmails Mailboxes/);
  assert.match(mail.text, /works for one hour, and only once/);
  assert.doesNotMatch(mail.text + mail.html, /https?:|href|password|\u2014/i);
  assert.ok(mail.html.includes(lastCode()) && !mail.subject.includes(lastCode()));
});

test('codes are limited by address and by network, and the limit reads the same for any address', async () => {
  account();
  for (const email of [ME, 'nobody@example.com']) {
    for (let i = 0; i < signin.CODES.address; i++) assert.equal((await ask(email, '', `198.51.100.${i}`)).status, 200);
    const refused = await ask(email, '', '198.51.100.99');
    assert.equal(refused.status, 429);
    assert.match(await text(refused), /Too many tries/);
  }
  for (let i = 0; i < signin.CODES.ip; i++) await ask(`p${i}@example.com`);
  assert.equal((await ask('one-more@example.com')).status, 429);
});

test('guesses are limited to ten an hour for an address, right code or not', async () => {
  await ask();
  const code = lastCode();
  for (let i = 0; i < signin.ATTEMPTS.address; i++) {
    const wrong = await enter('00000000', ME, CONSENT, `198.51.100.${i}`);
    assert.equal(wrong.status, 400);
    assert.match(await text(wrong), /did not work/);
  }
  assert.equal((await enter(code, ME, CONSENT, '198.51.100.99')).status, 429);
  assert.equal(session, null);
  for (let i = 0; i < signin.ATTEMPTS.ip; i++) await enter('00000000', `p${i}@example.com`);
  assert.equal((await enter('00000000', 'one-more@example.com')).status, 429);
  assert.ok([...hits.keys()].every((key) => !key.includes('@')), 'no address in a limiter key');
});

test('a wrong, late, foreign or missing code opens nothing and creates nothing', async (t) => {
  const refused = async (why: string, response: Response) => {
    assert.equal(response.status, 400, why);
    assert.match(await text(response), /did not work/, why);
    assert.equal(accounts.length + db.table('workspaces').length, 0, why);
    assert.equal(session, null, why);
  };
  await ask();
  const code = lastCode();
  const kept = jar.get('inbox_signin_code')!;
  await refused('wrong', await enter(code === '00000000' ? '00000001' : '00000000'));
  await refused('another address', await enter(code, 'nobody@example.com'));
  jar.clear();
  await refused('another browser', await enter(code));
  const { encryptToken } = await import('@/lib/crypto');
  const forged = { id: 'x', email: ME, code, expires: Date.now() + 1000 };
  jar.set('inbox_signin_code', { value: encryptToken(JSON.stringify(forged)), options: {} });
  await refused('encrypted for something else', await enter(code));
  jar.set('inbox_signin_code', { value: kept.value.slice(0, -8) + 'AAAAAAA=', options: {} });
  await refused('changed', await enter(code));
  jar.set('inbox_signin_code', kept);
  t.mock.method(Date, 'now', () => new Date().getTime() + 3_600_001);
  await refused('an hour later', await enter(code));
  t.mock.restoreAll();
  assert.equal((await enter(code)).status, 303, 'and it still works for the person it was sent to');
});

test('a newer code replaces the one before', async () => {
  await ask();
  const first = lastCode();
  await ask();
  if (first !== lastCode()) assert.equal((await enter(first)).status, 400);
  assert.equal((await enter(lastCode())).status, 303);
});

test('a new person signs in with the code, once, and goes back to the app that asked', async () => {
  await ask();
  const code = lastCode();
  const copy = jar.get('inbox_signin_code')!;
  const response = await enter(`${code.slice(0, 4)} ${code.slice(4)}`);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), ORIGIN + CONSENT);
  assert.equal(session!.email, ME);
  assert.deepEqual(db.table('users')[0].unsubscribed_categories, ['lifecycle', 'activity_summary']);
  const [workspace] = db.table('workspaces');
  assert.equal(workspace.acquisition_source, 'connector_claude');
  assert.equal(workspace.acquisition_country, 'NO');
  assert.equal(db.table('account_link_resets').length, 1);
  assert.equal(jar.has('inbox_signin_code'), false);
  session = null;
  for (const cookie of [null, copy]) {
    if (cookie) jar.set('inbox_signin_code', cookie);
    assert.equal((await enter(code)).status, 400, cookie ? 'a kept copy of the cookie' : 'no cookie');
    assert.equal(session, null);
  }
  // And again later: the address is proven, so an ordinary code is enough.
  accounts[0].created_at = YEAR_AGO;
  await ask();
  assert.equal((await enter(lastCode(), ME, '/connect')).headers.get('location'), `${ORIGIN}/connect`);
  assert.equal(db.table('account_link_resets').length, 1);
});

test('an account someone may have opened with another person\'s address is not opened by a code', async () => {
  // A main-site sign-up: confirmed without a check, and someone knows a way in.
  account();
  await ask();
  const response = await enter(lastCode());
  assert.equal(response.status, 403);
  const said = await text(response);
  assert.match(said, /already an MCPEmails account for person@example.com/);
  assert.match(said, /Continue with Google/);
  assert.equal(session, null);
  assert.deepEqual(signedOut, [{ scope: 'local' }]);
  assert.equal(db.table('account_link_resets').length, 0);
  assert.deepEqual(db.table('users')[0].unsubscribed_categories, [], 'an existing account keeps its settings');
});

test('a sign-up on the main site while the code was waiting is an existing account', async () => {
  await ask();
  account({ created_at: now() });
  assert.equal((await enter(lastCode())).status, 403);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].password, 'known-to-someone');
  assert.equal(db.table('account_link_resets').length, 0);
  assert.equal(session, null);
});

test('an address that only a Google sign-in of another account has does not get a second account', async () => {
  account({ email: 'new@example.com', identities: [{ provider: 'google', identity_data: { email: ME, email_verified: true } }] });
  await ask();
  const response = await enter(lastCode());
  assert.equal(response.status, 403);
  assert.match(await text(response), /Continue with Google/);
  assert.equal(accounts.length, 1);
});

test('a deleted account stays closed', async () => {
  account({ banned: true, password: null });
  await ask();
  const response = await enter(lastCode());
  assert.equal(response.status, 403);
  assert.match(await text(response), /was closed/);
  assert.equal(session, null);
  assert.equal(accounts.length, 1);
});

test('a new account without the proof of its address is removed, so the next code can try again', async () => {
  await ask();
  db.failOnce('account_link_resets', { message: 'timeout' });
  const response = await enter(lastCode());
  assert.equal(response.status, 400);
  assert.match(await text(response), /did not finish/);
  assert.equal(accounts.length, 0);
  assert.equal(session, null);
});

test('a code opens an existing account whose address is proven', async () => {
  const proven: Array<[string, Partial<Account>, boolean]> = [
    ['Google vouches for it', { identities: [{ provider: 'email', identity_data: { email: ME } }, { provider: 'google', identity_data: { email: ME, email_verified: true } }] }, true],
    ['nothing but codes has ever opened it', { password: null }, true],
    ['Google vouches for another address', { identities: [{ provider: 'google', identity_data: { email: 'other@example.com', email_verified: true } }] }, false],
    ['Google has not verified it', { identities: [{ provider: 'google', identity_data: { email: ME, email_verified: false } }] }, false],
    ['Microsoft does not vouch for addresses', { password: null, identities: [{ provider: 'azure', identity_data: { email: ME, email_verified: true } }] }, false],
  ];
  for (const [why, over, opens] of proven) {
    accounts = []; hits.clear();
    account(over);
    await ask();
    assert.equal((await enter(lastCode())).status, opens ? 303 : 403, why);
    session = null;
  }
});

test('a company address is told to use its own sign-in, before and after', async () => {
  ssoDomain = 'company.example';
  const early = await ask('worker@company.example');
  assert.equal(early.status, 403);
  assert.match(await text(early), /organisation's sign-in, which this page does not support/);
  assert.equal(sent.length, 0);
  ssoDomain = null;
  await ask('worker@company.example');
  ssoDomain = 'company.example';
  assert.match(await text(await enter(lastCode(), 'worker@company.example')), /organisation's sign-in/);
  assert.equal(accounts.length, 0, 'the company turned it on after the code was sent');
  google = { account: account({ email: 'worker@company.example' }) };
  assert.match(await text(await signin.googleCallback(get('/auth/callback?inbox=1&code=c'))), /organisation's sign-in/);
  assert.equal(session, null);
  google = { error: 'sso_required' };
  assert.match(await text(await signin.googleCallback(get('/auth/callback?inbox=1&code=c'))), /organisation's sign-in/);
});

test('staging admits only its own list, and leaves no account behind', async () => {
  Object.assign(process.env, { APP_ENV: 'staging', EMAIL_RECIPIENT_ALLOWLIST: 'tester@example.com' });
  try {
    assert.equal((await ask()).status, 200);
    assert.equal(sent.length + accounts.length, 0);
    delete process.env.APP_ENV;
    await ask();
    process.env.APP_ENV = 'staging';
    assert.equal((await enter(lastCode())).status, 403);
    assert.equal(accounts.length, 0);
    google = { account: account({ created_at: now() }) };
    assert.equal((await signin.googleCallback(get('/auth/callback?inbox=1&code=c'))).status, 403);
    assert.equal(accounts.length, 0);
    assert.equal(session, null);
  } finally {
    delete process.env.APP_ENV;
    delete process.env.EMAIL_RECIPIENT_ALLOWLIST;
  }
});

test('Google returns through mcpemails.com with only a marker; where to go next stays in a cookie here', async () => {
  const response = await signin.startGoogle(get(`/signin/google?next=${encodeURIComponent(CONSENT)}`));
  assert.equal(response.headers.get('location'), 'https://auth.example/google');
  assert.equal((oauthStart as { provider: string }).provider, 'google');
  assert.equal((oauthStart as { options: { redirectTo: string } }).options.redirectTo, 'https://mcpemails.com/auth/callback?inbox=1');
  const cookie = jar.get('inbox_signin_return')!;
  assert.equal(cookie.value, CONSENT);
  assert.deepEqual({ ...cookie.options, maxAge: 0 }, { path: '/', httpOnly: true, sameSite: 'lax', secure: true, maxAge: 0 });
  assert.equal('domain' in cookie.options, false, 'host-only');

  google = { account: account({ created_at: now(), app_metadata: { provider: 'google', providers: ['google'] } }) };
  const back = await signin.googleCallback(get('/auth/callback?inbox=1&code=c'));
  await settle();
  assert.equal(back.headers.get('location'), ORIGIN + CONSENT);
  assert.equal(jar.has('inbox_signin_return'), false);
  assert.deepEqual(db.table('users')[0].unsubscribed_categories, ['lifecycle', 'activity_summary']);
  assert.deepEqual(notices, []);
});

test('Google on an older account sends the same notice as the main site and changes no setting', async () => {
  google = { account: account({ app_metadata: { provider: 'email', providers: ['email', 'google'] } }) };
  assert.equal((await signin.googleCallback(get('/auth/callback?inbox=1&code=c'))).headers.get('location'), `${ORIGIN}/connect`);
  await settle();
  assert.deepEqual(notices, ['user-1']);
  assert.deepEqual(db.table('users')[0].unsubscribed_categories, []);
});

test('a Google sign-in that fails ends on a page here', async () => {
  for (const query of ['?inbox=1&error=access_denied&error_description=cancelled', '?inbox=1', '?inbox=1&code=bad']) {
    const response = await signin.googleCallback(get(`/auth/callback${query}`));
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get('location'), null);
    assert.match(await text(response), /The sign-in did not finish/);
  }
});

test('signing out ends this session only', async () => {
  const signOut = (fields: Record<string, string>) => signin.signOut(post('/signout', fields));
  assert.equal((await signOut({})).headers.get('location'), `${ORIGIN}/`);
  assert.equal((await signOut({ next: CONSENT })).headers.get('location'), ORIGIN + signin.signInUrl(CONSENT));
  assert.equal((await signOut({ next: 'https://evil.example/' })).headers.get('location'), `${ORIGIN}/signin?next=%2Fconnect`);
  assert.deepEqual(signedOut, [{ scope: 'local' }, { scope: 'local' }, { scope: 'local' }]);
});
