import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { copy, navLabels } from './copy.mjs';
import { appList, gate, lookChange, refused, results, sortRows, statusMessage, usedBy } from './access.mjs';

const url = (path) => new URL(path, import.meta.url).href;
const core = '../../../../../supabase/functions/mcp-server/newsletters';

// `server-only` exists only inside Next's bundler.
register('data:text/javascript,export const resolve = (s, c, next) => s === "server-only" ? { url: "data:text/javascript,", shortCircuit: true } : next(s, c);');

// What the fakes saw, and what they answer.
let context;
let cookieJar = new Map();
const calls = [];
const record = (name, answer) => async (...args) => {
  calls.push([name, args]);
  return answer(...args);
};
const connection = { id: 'c1', platform: { key: 'brevo' }, newApps: true, access: { k2: false }, look: {} };
// What the core answers instead of the usual, for one test.
const answers = {};

function db(rollout = null) {
  return {
    from(table) {
      const query = {
        select: () => query, eq: () => query, is: () => query, gt: () => query, in: () => query,
        update: (values) => { calls.push(['update', [table, values]]); return query; },
        abortSignal: () => Promise.resolve({ error: null }),
        maybeSingle: async () => ({ data: table === 'newsletter_rollout' ? rollout : { id: 'k1' }, error: null }),
        then: (done) => done({ data: [{ id: 'k1' }, { id: 'k2' }], count: 3, error: null }),
      };
      return query;
    },
  };
}

function person({ role = 'owner', planAllows = true, workspaceId = 'w1', userId = 'u1', rollout } = {}) {
  return {
    deps: { db: db(rollout), env: (name) => (name.includes('BREVO') ? undefined : 'set-' + name), appUrl: 'https://app.example', fetch, now: () => new Date() },
    policy: { enabled: true, platforms: ['mailchimp', 'brevo'], scheduling: true },
    person: { workspaceId, userId, role },
    user: { id: userId, email: '' },
    canManage: role === 'owner' || role === 'admin',
    planAllows,
  };
}

let rolloutRow = null;
mock.module(url('../../../src/lib/newsletters/context.ts'), { namedExports: {
  newsletterContext: async () => context,
  newsletterDeps: () => ({ db: db(rolloutRow), appUrl: 'https://app.example', now: () => new Date(), env: () => undefined }),
} });
mock.module(url('../../../src/lib/crypto.ts'), { namedExports: { encryptToken: (s) => 'enc:' + s, decryptToken: (s) => { if (!s.startsWith('enc:')) throw new Error('bad'); return s.slice(4); } } });
mock.module(url(core + '/core.ts'), { namedExports: {
  connectAccount: record('connectAccount', () => answers.connect ?? ({ ok: true, id: 'c1', reconnected: false })),
  disconnectAccount: record('disconnectAccount', () => ({ ok: true })),
  saveSettings: record('saveSettings', () => ({ ok: true })),
  setAppAccess: record('setAppAccess', () => ({ ok: true })),
  cancelNewsletter: record('cancelNewsletter', () => { if (answers.cancelThrows) throw new Error('boom'); return answers.cancel ?? { ok: true }; }),
  listConnections: async () => [connection],
  listNewsletters: async () => [],
  refreshAccount: async () => ({ ok: false }),
  waitingRemovals: async () => [],
} });
mock.module(url(core + '/platforms/oauth.ts'), { namedExports: {
  signInUrl: (platform, input) => `https://signin.example/${platform}?state=${input.state}`,
  exchangeCode: record('exchangeCode', () => ({ kind: 'oauth', accessToken: 't' })),
} });
mock.module('next/headers', { namedExports: { cookies: async () => ({ set: (name, value) => cookieJar.set(name, value) }) } });
mock.module('next/navigation', { namedExports: { redirect: (to) => { throw new Error('redirect ' + to); } } });

const actions = await import('./actions.js');
const { newsletterMenu } = await import('./data.js');
const { GET } = await import('../../auth/newsletters/[platform]/route.ts');
const { newSignIn, readSignIn, SIGNIN_COOKIE } = await import('../../../src/lib/newsletters/connect.ts');
const { NextRequest } = await import('next/server');

const everyAction = [
  () => actions.connectWithKey('w1', 'brevo', { key: 'abc', canSchedule: true }),
  () => actions.startSignIn('w1', 'mailchimp', { canSchedule: true }),
  () => actions.saveAccount('w1', 'c1', { canSchedule: false }),
  () => actions.setAccess('w1', 'c1', 'k1', true),
  () => actions.setNewApps('w1', 'c1', false),
  () => actions.disconnect('w1', 'c1'),
  () => actions.cancelScheduled('w1', 'n1'),
];

test('off for the workspace: no menu entry, and the count is only for someone who can approve', async () => {
  rolloutRow = { enabled: false, workspace_ids: null };
  assert.equal(await newsletterMenu('w1', 'owner'), null);
  rolloutRow = null;
  assert.equal(await newsletterMenu('w1', 'owner'), null);
  rolloutRow = { enabled: true, workspace_ids: null, platforms: ['brevo'] };
  assert.deepEqual(await newsletterMenu('w1', 'owner'), { waiting: 3 });
  assert.deepEqual(await newsletterMenu('w1', Promise.resolve('member')), { waiting: 0 });
  assert.match(readFileSync(new URL('../[[...section]]/page.js', import.meta.url), 'utf8'),
    /initialRoute === 'newsletters' && !\(await newslettersRead\)\) notFound\(\)/);
});

test('nothing changes for someone without access: no context, or a member', async () => {
  for (const [who, status] of [[null, 'gone'], [person({ role: 'member' }), 'notAllowed']]) {
    context = who;
    calls.length = 0;
    cookieJar = new Map();
    for (const action of everyAction) assert.deepEqual(await action(), { status });
    assert.deepEqual(calls, []);
    assert.equal(cookieJar.size, 0);
  }
});

test('a smaller plan cannot connect or give access, but can cancel, disconnect and take access away', async () => {
  for (const [planAllows, status] of [[false, 'plan'], [null, 'planUnknown']]) {
    context = person({ planAllows });
    calls.length = 0;
    for (const action of [everyAction[0], everyAction[1], everyAction[3]]) assert.deepEqual(await action(), { status });
    assert.deepEqual(calls, []);
  }
  context = person({ planAllows: false });
  assert.deepEqual(await actions.cancelScheduled('w1', 'n1'), { status: 'msgCancelled' });
  assert.deepEqual(await actions.disconnect('w1', 'c1'), { status: 'msgDisconnected' });
  assert.deepEqual(await actions.setAccess('w1', 'c1', 'k1', false), { status: 'saved' });
  assert.deepEqual(await actions.saveAccount('w1', 'c1', { canSchedule: false }), { status: 'plan' });
});

test('a key is connected with the browser zone, and the workspace tool lists go stale', async () => {
  context = person();
  calls.length = 0;
  assert.deepEqual(await actions.connectWithKey('w1', 'brevo', { key: ' abc ', canSchedule: true, browserZone: 'Europe/Oslo' }), { status: 'connected' });
  assert.deepEqual(calls.find(([n]) => n === 'connectAccount')[1][3], {
    platform: 'brevo', secret: { kind: 'key', key: 'abc' }, canSchedule: true, browserZone: 'Europe/Oslo',
  });
  assert.ok(calls.some(([n, [table]]) => n === 'update' && table === 'api_keys'));
  assert.deepEqual(await actions.connectWithKey('w1', 'brevo', { key: '  ' }), { status: 'errKey' });
  assert.deepEqual(await actions.connectWithKey('w1', 'mailjet', { key: 'a', secret: 'b' }), { status: 'gone' });
});

test('turning off "apps you connect later" first gives each app what it had', async () => {
  context = person();
  calls.length = 0;
  assert.deepEqual(await actions.setNewApps('w1', 'c1', false), { status: 'saved' });
  assert.deepEqual(calls.filter(([n]) => n === 'setAppAccess').map(([, a]) => a.slice(2)), [['c1', 'k1', true]]);
  assert.deepEqual(calls.find(([n]) => n === 'saveSettings')[1][4], { newApps: false });
});

async function signInReturn({ who = person(), query, cookie } = {}) {
  context = person();
  cookieJar = new Map();
  const { url: to } = await actions.startSignIn('w1', 'mailchimp', { canSchedule: true, browserZone: 'Europe/Oslo' });
  const state = new URL(to).searchParams.get('state');
  context = who;
  calls.length = 0;
  const sent = cookie === undefined ? cookieJar.get(SIGNIN_COOKIE) : cookie;
  const request = new NextRequest('https://app.example/auth/newsletters/mailchimp?' + (query ?? `code=c&state=${state}`), {
    headers: sent ? { cookie: `${SIGNIN_COOKIE}=${encodeURIComponent(sent)}` } : {},
  });
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.example';
  const response = await GET(request, { params: Promise.resolve({ platform: 'mailchimp' }) });
  assert.match(response.headers.get('set-cookie'), /__Host-newsletter-signin=;/);
  return new URL(response.headers.get('location')).searchParams.get('status');
}

test('the sign-in return connects only the person, workspace and state it started with', async () => {
  assert.equal(await signInReturn(), 'connected');
  assert.equal(calls.find(([n]) => n === 'connectAccount')[1][3].browserZone, 'Europe/Oslo');
  const refusedReturns = {
    'no cookie': { cookie: '' },
    'broken cookie': { cookie: 'nonsense' },
    'no state': { query: 'code=c' },
    'wrong state': { query: 'code=c&state=wrong' },
    'signed out': { who: null },
    'other user': { who: person({ userId: 'u2' }) },
    'other workspace': { who: person({ workspaceId: 'w2' }) },
  };
  for (const [name, input] of Object.entries(refusedReturns)) {
    assert.equal(await signInReturn(input), 'expired', name);
    assert.deepEqual(calls, [], name);
  }
  assert.equal(await signInReturn({ who: person({ role: 'member' }) }), 'notAllowed');
  assert.equal(await signInReturn({ who: person({ planAllows: false }) }), 'plan');
  assert.deepEqual(calls, []);
});

test('a pending sign-in expires after ten minutes and belongs to one platform', () => {
  const same = (s) => s;
  const made = newSignIn({ platform: 'mailchimp', user: 'u', workspace: 'w', canSchedule: true }, same, 0);
  const read = (over) => readSignIn(made.cookie, { platform: 'mailchimp', state: made.state, decrypt: same, now: 1000, ...over });
  assert.equal(read().user, 'u');
  assert.equal(read({ now: 600_001 }), null);
  assert.equal(read({ platform: 'brevo' }), null);
});

test('helpers', () => {
  assert.equal(gate(person()), null);
  assert.deepEqual(appList([{ id: 1, name: 'OAuth: Claude' }, { id: 2, name: 'Claude' }]).map((a) => a.label), ['Claude', 'Claude (2)']);
  assert.equal(usedBy(copy.en, 'en', { newApps: false, access: { a: true, b: true } }, [{ id: 'a', name: 'Claude' }, { id: 'b', name: 'ChatGPT' }]), 'Used by Claude and ChatGPT');
  assert.equal(results(copy.en, 'en', { delivered: 1797, clicked: 148, asOf: '' }), '1,797 delivered, 148 clicked');
  assert.equal(results(copy.en, 'en', { delivered: 5, asOf: '' }), '5 delivered');
  assert.deepEqual(sortRows([{ status: 'sent' }, { status: 'waiting_for_approval' }])[0], { status: 'waiting_for_approval' });
  assert.deepEqual(lookChange({ logoUrl: 'http://a.example/x.png' }), { field: 'logoUrl' });
  assert.deepEqual(lookChange({ color: '#B4532A', businessName: ' A ' }, { businessName: 'A' }), { change: { color: '#b4532a' } });
  assert.equal(statusMessage(copy.en, 'toString'), '');
  assert.equal(statusMessage(copy.en, 'title'), '');
});

test('every language has the same keys, and no em dash or banned word', () => {
  const locales = ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko', 'zh'];
  assert.deepEqual(Object.keys(copy), locales);
  assert.deepEqual(Object.keys(navLabels), locales);
  const shape = (value) => (typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => shape(v).map((s) => `${k}.${s}`)) : ['']);
  for (const locale of locales) assert.deepEqual(shape(copy[locale]), shape(copy.en), locale);
  const text = JSON.stringify(copy);
  assert.doesNotMatch(text, /—|\b(mass|bulk|blast|cold|outreach)\b|MCP Emails/i);
});

const only = (name) => calls.filter(([n]) => n === name).at(-1)?.[1];

test('reconnect passes the account through the key and the sign-in, and refuses one that is not there', async (t) => {
  t.after(() => { delete answers.connect; });
  context = person();
  calls.length = 0;
  await actions.connectWithKey('w1', 'brevo', { key: 'abc', renew: 'c1' });
  assert.equal(only('connectAccount')[3].renew, 'c1');
  calls.length = 0;
  for (const renew of ['nope', 7]) assert.deepEqual(await actions.connectWithKey('w1', 'brevo', { key: 'abc', renew }), { status: 'errGone' });
  assert.equal(only('connectAccount'), undefined);
  answers.connect = { ok: false, code: 'other_account', detail: 'Harbour' };
  assert.deepEqual(await actions.connectWithKey('w1', 'brevo', { key: 'abc', renew: 'c1' }), { status: 'errOtherAccount', detail: 'Harbour' });

  connection.platform.key = 'mailchimp';
  t.after(() => { connection.platform.key = 'brevo'; });
  await actions.startSignIn('w1', 'mailchimp', { canSchedule: true, renew: 'c1' });
  const pending = JSON.parse(cookieJar.get(SIGNIN_COOKIE).slice(4));
  assert.equal(pending.renew, 'c1');
  calls.length = 0;
  const request = new NextRequest(`https://app.example/auth/newsletters/mailchimp?code=c&state=${pending.state}`, {
    headers: { cookie: `${SIGNIN_COOKIE}=${cookieJar.get(SIGNIN_COOKIE)}` },
  });
  const response = await GET(request, { params: Promise.resolve({ platform: 'mailchimp' }) });
  assert.equal(only('connectAccount')[3].renew, 'c1');
  assert.equal(new URL(response.headers.get('location')).searchParams.get('status'), 'otherAccount');
  assert.match(statusMessage(copy.en, 'otherAccount'), /belongs to another account/);
});

test('a cancel that nobody could check never says that nothing will be sent', async (t) => {
  t.after(() => { delete answers.cancel; delete answers.cancelThrows; });
  context = person();
  answers.cancel = { ok: true, was: 'waiting_for_approval', checked: false };
  assert.deepEqual(await actions.cancelScheduled('w1', 'n1'), { status: 'msgWithdrawn' });
  assert.match(statusMessage(copy.en, 'msgWithdrawn'), /not certain/);
  answers.cancelThrows = true;
  assert.deepEqual(await actions.cancelScheduled('w1', 'n1'), { status: 'errUnknownOutcome' });
});

test('the new refusals have their own words', () => {
  for (const code of ['being_changed', 'half_saved', 'stopped', 'other_account']) {
    const text = statusMessage(copy.en, refused({ code }).status);
    assert.ok(text && text !== copy.en.errFailed, code);
  }
  assert.doesNotMatch(statusMessage(copy.en, 'errHalfSaved'), /nothing was changed/i);
});
