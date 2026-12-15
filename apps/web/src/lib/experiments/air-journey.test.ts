// node --test --experimental-test-module-mocks --import ./scripts/register-ts-alias.mjs src/lib/experiments/air-journey.test.ts
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const jar = new Map<string, { value: string }>();
let subject: string | null = null;
let running = false;
const assign = mock.fn();
const modules = mock as unknown as {
  module(specifier: string, options: { namedExports: Record<string, unknown> }): void;
};
modules.module('next/headers', { namedExports: { cookies: async () => jar } });
modules.module('./request.ts', { namedExports: {
  getExperimentSubjectId: async () => subject,
  getOwnerOverrides: async () => ({}),
} });
modules.module('./store.ts', { namedExports: {
  createExperimentStore: () => ({
    getExperiment: async () => running ? {
      status: 'running', variants: [{ id: 'control', weight: 50 }, { id: 'air', weight: 50 }],
    } : null,
    assign,
  }),
} });
const { airJourney, dashboardDecision, journeyDecision, JOURNEY_KEY, DASHBOARD_KEY } = await import('./air-journey.ts');
const airDashboard = async (id: string | null) => (await dashboardDecision(id)).air;
const { GET } = await import('../../../app/api/air-preview/route.ts');
const { POST } = await import('../../../app/api/air-exposure/route.ts');
const origin = 'https://stage.example';
const preview = (query: string) => GET(new Request(origin + '/api/air-preview?' + query));
const expose = (arm: string, from = origin) => POST(new Request(origin + '/api/air-exposure?arm=' + arm, {
  method: 'POST', headers: { origin: from },
}));

test.beforeEach(() => {
  process.env.APP_ENV = 'staging';
  jar.clear();
  subject = null;
  running = false;
  assign.mock.resetCalls();
});

test('production ignores both pins and closes both endpoints', async () => {
  process.env.APP_ENV = 'production';
  jar.set(JOURNEY_KEY, { value: 'air' });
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
    JOURNEY_KEY + '=air; Path=/; HttpOnly; SameSite=Lax; Secure',
    DASHBOARD_KEY + '=control; Path=/; HttpOnly; SameSite=Lax; Secure',
  ]);
  assert.match(preview('dashboard=reset').headers.get('set-cookie')!, /Max-Age=0/);
});

test('independent overrides exclude the reviewer from exposure', async () => {
  running = true;
  subject = 'f'.repeat(32);
  jar.set(DASHBOARD_KEY, { value: 'control' });
  assert.equal((await journeyDecision()).subject, null);
  jar.set(JOURNEY_KEY, { value: 'air' });
  assert.equal(await airJourney(), true);
  assert.equal(await airDashboard('workspace'), false);
  await expose('air');
  assert.equal(assign.mock.callCount(), 0);
});

test('only matching same-origin exposures with a configured experiment reach Growth', async () => {
  subject = 'a'.repeat(32);
  await expose('control');
  assert.equal(assign.mock.callCount(), 0);
  running = true;
  const arm = await airJourney() ? 'air' : 'control';
  await expose(arm === 'air' ? 'control' : 'air');
  assert.equal((await expose(arm, 'https://outside.example')).status, 403);
  assert.equal(assign.mock.callCount(), 0);
  await expose(arm);
  assert.deepEqual(assign.mock.calls[0].arguments, [JOURNEY_KEY, subject, arm]);
});

test('paused experiments return Original for both surfaces without exposure', async () => {
  subject = 'd'.repeat(32);
  assert.deepEqual(await journeyDecision(), { air: false, subject: null });
  assert.deepEqual(await dashboardDecision('workspace'), { air: false, measure: false });
  running = true;
  assert.equal((await dashboardDecision('workspace')).measure, true);
  jar.set(JOURNEY_KEY, { value: 'air' });
  assert.equal((await dashboardDecision('workspace')).measure, false);
});
