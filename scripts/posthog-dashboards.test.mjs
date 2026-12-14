import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, client, provision } from './posthog-dashboards.mjs';

const env = { POSTHOG_PROJECT_ID: '399519', POSTHOG_PERSONAL_API_KEY: 'phx_TEST',
  POSTHOG_ALERT_USER_ID: '123', POSTHOG_REPORT_EMAIL: 'operator@example.test' };
const all = { apply: true, notify: true, report: true };
const insights = plan.dashboards.flatMap(board => board.insights);
function mock() {
  const store = { dashboards: [], insights: [], alerts: [], subscriptions: [] };
  let counter = 0;
  const api = async (path, body) => {
    if (path === 'query/') return { results: [] };
    const [key] = path.split('/');
    if (!body) return { results: store[key], next: null };
    const row = { ...body, id: ++counter };
    store[key].push(row);
    return row;
  };
  return { store, api };
}

test('the offline plan uses existing events and fixed categories', () => {
  assert.equal(plan.dashboards.length, 5);
  assert.equal(insights.length, 34);
  assert.equal(new Set(insights.map(i => i.name)).size, insights.length);
  for (const { query: { source } } of insights) {
    if (source.kind === 'HogQLQuery') {
      assert.doesNotMatch(source.query, /GROUP BY (?:properties\.\$(?:pathname|current_url)|elements_chain)|\$exception_message/i);
      assert.match(source.query, /INTERVAL/);
    } else {
      assert.ok(source.filterTestAccounts);
      for (const event of source.series) assert.ok(['$autocapture', '$exception', '$pageview'].includes(event.event));
      if (source.breakdownFilter) assert.ok(['$browser', '$device_type', '$geoip_country_code'].includes(source.breakdownFilter.breakdown));
    }
  }
  for (const alert of plan.alerts) assert.ok(insights.some(i => i.name === alert.insightName));
});

test('query validation is read-only and fails closed before any provisioning', async () => {
  const { api, store } = mock();
  assert.deepEqual(await provision(api), { checked: insights.length });
  let calls = 0;
  await assert.rejects(provision((path, body) => ++calls === insights.length ? { error: 'bad' } : api(path, body), all, env), /No objects/);
  assert.equal(store.dashboards.length, 0);
});

test('dashboard creation does not subscribe anyone and is repeatable', async () => {
  const { api, store } = mock();
  const first = await provision(api, { apply: true });
  assert.equal(first.created.length, 39);
  assert.equal(store.alerts.length + store.subscriptions.length, 0);
  assert.equal((await provision(api, { apply: true })).created.length, 0);
  for (const insight of store.insights) assert.ok(store.dashboards.some(b => b.id === insight.dashboards[0]));
});

test('notifications require explicit targets, no test email or AI summary, no duplicate schedules', async () => {
  const { api, store } = mock();
  await assert.rejects(provision(api, all, {}), /member ID/);
  await assert.rejects(provision(api, all, { ...env, POSTHOG_REPORT_EMAIL: 'a@x.test,b@x.test' }), /one weekly/);
  assert.equal(store.dashboards.length, 0);
  await provision(api, all, env);
  assert.equal(store.alerts.length, 4);
  assert.equal(store.subscriptions.length, 2);
  for (const alert of store.alerts) {
    assert.deepEqual(alert.subscribed_users, [123]);
    assert.ok(store.insights.some(i => i.id === alert.insight));
  }
  for (const sub of store.subscriptions) {
    assert.equal(sub.target_value, env.POSTHOG_REPORT_EMAIL);
    assert.equal(sub.summary_enabled, false);
    assert.equal(sub.send_test_now, false);
    assert.deepEqual(sub.dashboard_export_insights, store.insights.filter(i => i.dashboards[0] === sub.dashboard).map(i => i.id));
  }
  assert.equal((await provision(api, all, env)).created.length, 0);
});

test('resume after partial failure and preserve existing dashboards returned on subsequent pages', async () => {
  const { api, store } = mock();
  await assert.rejects(provision(async (path, body) => {
    if (path === 'insights/' && store.insights.length === 2) throw Error('connection closed');
    return api(path, body);
  }, all, env), /connection closed/);
  const paginated = (path, body) => path.startsWith('dashboards/?')
    ? { results: [], next: 'dashboards/' } : api(path, body);
  assert.equal((await provision(paginated, all, env)).created.length, 42);
  assert.equal(store.dashboards.length, 5);
});

test('refuse cross-origin and cross-project pagination and never report response bodies', async () => {
  assert.throws(() => client({ ...env, POSTHOG_PROJECT_ID: '99' }), /scoped/);
  let count = 0;
  const api = client(env, async (url, init) => {
    count++;
    assert.equal(init.redirect, 'error');
    return { status: 403, ok: false, json() { throw Error('do not call'); } };
  });
  await assert.rejects(api('https://example.test/'), /Unexpected/);
  await assert.rejects(api('../41/'), /Unexpected/);
  assert.equal(count, 0);
  await assert.rejects(api('insights/'), /PostHog 403/);
  assert.equal(count, 1);
});

test('privacy inspection exposes only numeric counts and never saves objects', async () => {
  const { privacyCheck } = await import('./posthog-privacy-check.mjs');
  const counts = await privacyCheck(async (path, body) => {
    assert.equal(path, 'query/');
    assert.match(body.query.query, /^SELECT count\(\)/);
    return { results: [[80, 1, 0, 2, 3]] };
  });
  assert.equal(counts.possiblePrivatePaths, 1);
  await assert.rejects(privacyCheck(async () => ({ results: [[1, 0, 'private', 0, 0]] })), /aggregate counts/);
});
