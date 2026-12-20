// node --test --experimental-test-module-mocks --import ./scripts/register-ts-alias.mjs src/lib/experiments/air-journey.test.ts
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const requestHeaders = new Headers();
const jar = new Map<string, { value: string }>();
const modules = mock as unknown as {
  module(specifier: string, options: { namedExports: Record<string, unknown> }): { restore(): void };
};
let nextId = 0;
modules.module('./cookies.ts', { namedExports: { generateSubjectId: () => (++nextId).toString(16).padStart(32, '0') } });
const { AIR_COOKIE, automaticAirCookie, preferenceCookie, airSubject, MAX_AGE } = await import('./air-preference.ts');
function accept() {
  const raw = preferenceCookie(true).split(';')[0].split('=')[1];
  jar.set(AIR_COOKIE, { value: raw });
  return raw;
}
let pilot = false;
let subject: string | null = null;
let running = false;
const assign = mock.fn();
modules.module('next/headers', { namedExports: { headers: async () => requestHeaders, cookies: async () => ({ get: jar.get.bind(jar), getAll: () => Array.from(jar.keys(), name => ({name})) }) } });
modules.module('./request.ts', { namedExports: {
  getExperimentSubjectId: async () => subject,
  getOwnerOverrides: async () => ({}),
} });
modules.module('./store.ts', { namedExports: {
  recordAirVisit: assign,
  createExperimentStore: () => ({
    getExperiment: async () => running ? {
      name: pilot ? 'Homepage · Air' : 'Air · Site journey', status: 'running', variants: [{ id: 'control', weight: 50 }, { id: 'air', weight: 50 }],
    } : null,
    assign,
  }),
} });
const { airJourney, dashboardDecision, journeyDecision, consentChoice, PREVIEW_KEY, JOURNEY_KEY, DASHBOARD_KEY } = await import('./air-journey.ts');
const airDashboard = async (id: string | null) => (await dashboardDecision(id)).air;
const { GET } = await import('../../../app/api/air-preview/route.ts');
const { POST } = await import('../../../app/api/air-exposure/route.ts');
const origin = 'https://stage.example';
const preview = (query: string) => GET(new Request(origin + '/api/air-preview?' + query));
const expose = (arm: string, from = origin) => POST(new Request(origin + '/api/air-exposure?revision=2&arm=' + arm, {
  method: 'POST', headers: { origin: from },
}));

test.beforeEach(() => {
  process.env.APP_ENV = 'staging';
  process.env.EXPERIMENT_SUBJECT_SECRET = 'unit-test-secret';
  delete process.env.AIR_JOURNEY_RELEASE;
  delete process.env.AIR_DASHBOARD_RELEASE;
  pilot = false;
  requestHeaders.delete('x-vercel-ip-country');
  jar.clear();
  subject = null;
  running = false;
  assign.mock.resetCalls();
});

test('production ignores both pins and closes both endpoints', async () => {
  process.env.APP_ENV = 'production';
  jar.set(PREVIEW_KEY, { value: 'air' });
  jar.set(DASHBOARD_KEY, { value: 'air' });
  assert.equal(await airJourney(), false);
  assert.equal(await airDashboard('workspace'), false);
  assert.equal(preview('journey=air').status, 404);
  assert.equal((await expose('air')).status, 404);
});

test('no subject defaults to control, dashboard is stable across daily subjects', async () => {
  assert.equal(await airJourney(), false);
  assert.equal(await airDashboard(null), false);
  running = true;
  const dashboard = await airDashboard('workspace');
  let count = 0;
  for (let i = 0; i < 1000; i++) {
    subject = i.toString(16).padStart(32, '0');
    accept();
    count += Number(await airJourney());
    assert.equal(await airDashboard('workspace'), dashboard);
  }
  assert.ok(count > 450 && count < 550);
});

test('preview only accepts local paths and valid session preferences', () => {
  for (const next of ['//outside.example', '/\\outside.example', 'https://outside.example', '/..//outside.example']) {
    assert.equal(preview('journey=air&next=' + encodeURIComponent(next)).status, 400);
  }
  assert.equal(preview('journey=typo').status, 400);
  const res = preview('journey=air&dashboard=control&next=/connect');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), origin + '/connect');
  assert.deepEqual(res.headers.getSetCookie(), [
    PREVIEW_KEY + '=air; Path=/; HttpOnly; SameSite=Lax; Secure',
    DASHBOARD_KEY + '=control; Path=/; HttpOnly; SameSite=Lax; Secure',
  ]);
  assert.match(preview('dashboard=reset').headers.get('set-cookie')!, /Max-Age=0/);
});

test('independent overrides exclude the reviewer from exposure', async () => {
  running = true;
  accept();
  jar.set(DASHBOARD_KEY, { value: 'control' });
  assert.equal((await journeyDecision()).subject, null);
  jar.set(PREVIEW_KEY, { value: 'air' });
  assert.equal(await airJourney(), true);
  assert.equal(await airDashboard('workspace'), false);
  await expose('air');
  assert.equal(assign.mock.callCount(), 0);
});

test('only matching same-origin exposures with a configured experiment reach Growth', async () => {
  const id = airSubject(accept());
  await expose('control');
  assert.equal(assign.mock.callCount(), 0);
  running = true;
  const arm = await airJourney() ? 'air' : 'control';
  await expose(arm === 'air' ? 'control' : 'air');
  assert.equal((await expose(arm, 'https://outside.example')).status, 403);
  assert.equal(assign.mock.callCount(), 0);
  await POST(new Request(origin + '/api/air-exposure?arm=' + arm, {
    method: 'POST', headers: { origin },
  }));
  assert.equal(assign.mock.callCount(), 0);
  await expose(arm);
  assert.deepEqual(assign.mock.calls[0].arguments, [id, arm, 'unknown', '/other', 'unknown']);
});

test('paused experiments return Original for both surfaces without exposure', async () => {
  subject = 'd'.repeat(32);
  assert.deepEqual(await journeyDecision(), { air: false, subject: null });
  assert.deepEqual(await dashboardDecision('workspace'), { air: false, measure: false });
  running = true;
  assert.equal((await dashboardDecision('workspace')).measure, true);
  jar.set(PREVIEW_KEY, { value: 'air' });
  assert.equal((await dashboardDecision('workspace')).measure, false);
});

test('production reuses the pilot key but cannot contaminate the old measurement window', async () => {
  process.env.APP_ENV = 'production';
  process.env.AIR_JOURNEY_RELEASE = 'enabled';
  assert.equal(JOURNEY_KEY, 'homepage_air_night_v1');
  running = true;
  pilot = true;
  accept();
  assert.equal((await journeyDecision()).subject, null);
  assert.equal(await consentChoice(), 'accepted');
  pilot = false;
  assert.ok((await journeyDecision()).subject);
  assert.equal((await dashboardDecision('workspace')).measure, false);
  delete process.env.AIR_JOURNEY_RELEASE;
  process.env.AIR_DASHBOARD_RELEASE = 'enabled';
  assert.equal((await dashboardDecision('workspace')).measure, true);
  assert.equal((await journeyDecision()).subject, null);
});

test('temporary 30-day preference survives daily rotation and is never minted on an exposure', async () => {
  process.env.APP_ENV = 'production';
  process.env.AIR_JOURNEY_RELEASE = 'enabled';
  running = true;
  subject = 'e'.repeat(32);
  assert.equal(await consentChoice(), 'ask');
  assert.deepEqual(await journeyDecision(), { air: false, subject: null });
  assert.equal((await expose('control')).headers.has('set-cookie'), false);
  assert.equal(assign.mock.callCount(), 0);
  const choose = (choice: string, from = origin) => POST(new Request(origin + '/api/air-exposure?choice=' + choice, {
    method: 'POST', headers: { origin: from },
  }));
  assert.equal((await choose('accept', 'https://other.example')).status, 403);
  assert.equal((await choose('oops')).status, 400);
  const cookie = (await choose('accept')).headers.get('set-cookie')!;
  assert.match(cookie, /Max-Age=2592000; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  const raw = cookie.split(';')[0].split('=')[1];
  jar.set(AIR_COOKIE, { value: raw });
  const first = await journeyDecision();
  assert.ok(first.subject);
  assert.equal((await choose('accept')).headers.has('set-cookie'), false);
  subject = 'b'.repeat(32);
  assert.deepEqual(await journeyDecision(), first);
  assert.equal(airSubject(raw, Date.now() + MAX_AGE * 1000), null);
  assert.equal(airSubject(raw.slice(0, -1) + (raw.endsWith('a') ? 'b' : 'a')), null);
  jar.set('sb-test-auth-token.0', { value: 'session' });
  assert.deepEqual(await journeyDecision(), { air: first.air, subject: null });
  assert.match((await choose('decline')).headers.get('set-cookie')!, /=declined;/);
  jar.set(AIR_COOKIE, { value: 'declined' });
  assert.equal(await consentChoice(), null);
  jar.delete('sb-test-auth-token.0');
  assert.equal(await consentChoice(), 'declined');
  assert.deepEqual(await journeyDecision(), { air: false, subject: null });
});

test('automatic Air starts once on document visits and respects opt-outs', async () => {
  const html = new Headers({ accept: 'text/html' });
  assert.equal(automaticAirCookie('GET', html), null);
  process.env.AIR_JOURNEY_RELEASE = 'enabled';
  assert.equal(automaticAirCookie('POST', html), null);
  assert.equal(automaticAirCookie('GET', new Headers()), null);
  for (const key of ['rsc', 'purpose', 'sec-purpose', 'next-router-prefetch']) {
    assert.equal(automaticAirCookie('GET', new Headers({ accept: 'text/html', [key]: 'prefetch' })), null);
  }
  assert.equal(automaticAirCookie('GET', html, 'declined'), null);
  running = true;
  const value = automaticAirCookie('GET', html)!.split(';')[0].split('=')[1];
  jar.set(AIR_COOKIE, { value });
  assert.ok((await journeyDecision()).subject);
  assert.equal(automaticAirCookie('GET', html, value), null);
  delete process.env.EXPERIMENT_SUBJECT_SECRET;
  assert.equal(automaticAirCookie('GET', html), null);
});

test('Norwegian connections see Air on both surfaces without enrolling or changing the normal split', async () => {
  process.env.APP_ENV = 'production';
  process.env.AIR_JOURNEY_RELEASE = 'enabled';
  process.env.AIR_DASHBOARD_RELEASE = 'enabled';
  running = true;
  const html = new Headers({ accept: 'text/html', 'x-vercel-ip-country': 'NO' });
  assert.equal(automaticAirCookie('GET', html), null);
  accept();
  const prior = await journeyDecision();
  const workspace = await dashboardDecision('test-workspace');
  requestHeaders.set('x-vercel-ip-country', 'NO');
  assert.deepEqual(await journeyDecision(), { air: true, subject: null });
  assert.deepEqual(await dashboardDecision('test-workspace'), { air: true, measure: false });
  await expose('air');
  assert.equal(assign.mock.callCount(), 0);
  assert.equal(await consentChoice(), null);
  requestHeaders.set('x-vercel-ip-country', 'SE');
  assert.deepEqual(await journeyDecision(), prior);
  assert.deepEqual(await dashboardDecision('test-workspace'), workspace);
  requestHeaders.set('x-vercel-ip-country', 'NO');
  running = false;
  assert.equal(await airJourney(), false);
  assert.equal(await airDashboard('test-workspace'), false);
});

test('exposure groups retain safe categories without arbitrary URLs or query values', async () => {
  running = true;
  const id = airSubject(accept());
  const arm = await airJourney() ? 'air' : 'control';
  for (const [landing, source, path, category] of [
    ['/signup', 'connector_claude', '/signup', 'connector_claude'],
    ['/nb/pricing', 'organic_google', '/pricing', 'organic_google'],
    ['/authorize?token=private', 'anything@example.invalid', '/other', 'unknown'],
  ]) {
    await POST(new Request(origin + '/api/air-exposure?revision=2&arm=' + arm, {
      method: 'POST', headers: { origin, 'user-agent': 'Mozilla/5.0 (iPhone) Mobile', 'sec-ch-ua-mobile': '?1' },
      body: new URLSearchParams({ landing, source }),
    }));
    assert.deepEqual(assign.mock.calls.at(-1)?.arguments, [id, arm, 'mobile', path, category]);
  }
});

test('email signup before connector redirect links the verified new owner without the legacy pilot', async () => {
  process.env.APP_ENV = 'production';
  process.env.AIR_JOURNEY_RELEASE = 'enabled';
  const signed = airSubject(accept());
  const owner = { id: 'new-account', created_at: new Date().toISOString() };
  const rpc = mock.fn(async () => ({ error: null }));
  const lookup = {
    select: () => lookup, eq: () => lookup, is: () => lookup, order: () => lookup, limit: () => lookup,
    maybeSingle: async () => ({ data: { id: 'owned-workspace' } }),
  };
  const serviceMock = modules.module('../supabase/service.ts', { namedExports: {
    createServiceRoleClient: () => ({ rpc, from: () => lookup }),
  } });
  modules.module('../supabase/server.ts', { namedExports: {
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: owner } }) } }),
  } });
  modules.module('./home-pilot.ts', { namedExports: { HOME_KEY: JOURNEY_KEY, homePilot: async () => null } });
  const { POST: link } = await import('../../../app/api/home-pilot/[action]/route.ts');
  const signup = (from = origin) => link(new Request(origin + '/api/home-pilot/signup', {
    method: 'POST', headers: { origin: from },
  }), { params: Promise.resolve({ action: 'signup' }) });
  assert.equal((await signup('https://elsewhere.example')).status, 403);
  assert.equal((await signup()).status, 204);
  assert.deepEqual(rpc.mock.calls.map(c => c.arguments), [['experiment_link_subject', {
    p_subject_id: signed, p_workspace_id: 'owned-workspace', p_user_id: 'new-account',
  }]]);
  owner.created_at = new Date(Date.now() - 600000).toISOString();
  await signup();
  assert.equal(rpc.mock.callCount(), 1);
  serviceMock.restore();
});

test('ChatGPT diagnostics use the signed assignment, never enroll or accept server milestones from browsers', async () => {
  const writes = mock.fn(async () => ({ error: null }));
  const pending: Array<Promise<void>> = [];
  modules.module('next/server', { namedExports: { after: (task: () => Promise<void>) => pending.push(task()) } });
  modules.module('../supabase/service.ts', { namedExports: {
    createServiceRoleClient: () => ({ from: (table: string) => {
      assert.equal(table, 'air_chatgpt_steps');
      return { upsert: writes };
    } }),
  } });
  const send = (step: string, from = origin) => POST(new Request(origin + '/api/air-exposure?connector=chatgpt&arm=forged', {
    method: 'POST', headers: { origin: from, 'x-connector-step': step },
  }));
  running = true;
  assert.equal((await send('google', 'https://elsewhere.example')).status, 403);
  assert.equal((await send('return_recent')).status, 400);
  assert.equal((await send('google')).status, 204);
  const id = airSubject(accept());
  const arm = await airJourney() ? 'air' : 'control';
  jar.set('sb-project-auth-token', { value: 'fixture' });
  assert.equal((await send('google')).status, 204);
  requestHeaders.set('x-vercel-ip-country', 'NO');
  await send('github');
  requestHeaders.delete('x-vercel-ip-country');
  jar.set(PREVIEW_KEY, { value: 'air' });
  await send('github');
  jar.delete(PREVIEW_KEY);
  running = false;
  await send('github');
  await Promise.all(pending);
  assert.deepEqual(writes.mock.calls.map(call => call.arguments), [
    [{ subject_id: id, arm, step: 'google' }, { onConflict: 'subject_id,revision,step', ignoreDuplicates: true }],
  ]);
  assert.equal(assign.mock.callCount(), 0);
});
