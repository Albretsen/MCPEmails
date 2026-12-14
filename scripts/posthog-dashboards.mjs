// Operator-only. Never imported by the app, deployed as a job, or invoked on build.
// node scripts/posthog-dashboards.mjs [--apply] [--alerts] [--weekly]
// No arguments means offline JSON. --validate runs queries without saving. For writes set POSTHOG_PERSONAL_API_KEY and
// POSTHOG_PROJECT_ID=399519. Notifications additionally require explicit targets
// POSTHOG_ALERT_USER_ID (PostHog member number) or POSTHOG_REPORT_EMAIL.
// Contract: https://eu.posthog.com/api/schema/ (project endpoints, December 2026).
import { pathToFileURL } from 'node:url';

const project = '399519';
const base = 'https://eu.posthog.com/api/projects/' + project + '/';
const prefix = 'MCPEmails · ';
const property = (key, value, operator = 'exact', type = 'event') => ({ key, value, operator, type });
const node = (custom_name, event, ...properties) => ({ kind: 'EventsNode', custom_name, event, properties });
const click = (name, selector) => node(name, '$autocapture', property('$event_type', 'click'),
  property('selector', selector, 'exact', 'element'));
const control = (name, id) => click(name, '[data-testid="onb-' + id + '"]');
const page = (name, path) => node(name, '$pageview', property('$pathname', path, 'regex'));
const section = (key) => page(key, '^/dashboard/' + key + '/?$');
const connect = control('Connect attempt', 'connect');
const install = control('Install link', 'install-link');
const added = control('Added manually', 'added');
const open = control('Open AI app', 'open-client');
const done = control('Done', 'finish');
const copy = click('Copy instructions', 'button.onb-copy-btn');
const error = node('Exception', '$exception');
const pricing = page('Pricing', '^/([a-z]{2}/)?pricing/?$');
const checkout = node('Checkout link', '$autocapture', property('$event_type', 'click'),
  property('href', '/api/stripe/checkout/start', 'icontains', 'element'));

function chart(name, series, options = {}) {
  const { breakdown, hours, time, minutes, description = '' } = options;
  const source = {
    dateRange: { date_from: '-30d' }, interval: 'day', filterTestAccounts: true,
    ...(breakdown && { breakdownFilter: { breakdown_type: 'event', breakdown, breakdown_limit: 8 } }),
    ...(hours || minutes ? {
      kind: 'FunnelsQuery', series,
      funnelsFilter: {
        funnelWindowInterval: minutes || hours, funnelWindowIntervalUnit: minutes ? 'minute' : 'hour',
        funnelVizType: time ? 'time_to_convert' : 'steps',
      },
    } : {
      kind: 'TrendsQuery', series: series.map(s => ({ ...s, math: 'dau' })),
      trendsFilter: { display: 'ActionsLineGraph' },
    }),
  };
  return { name: prefix + name, description, query: { kind: 'InsightVizNode', source } };
}
const funnel = (name, series, options) => chart(name, series, { hours: 24, ...options });
const table = (name, query, description) => ({
  name: prefix + name, description,
  query: { kind: 'DataVisualizationNode', source: { kind: 'HogQLQuery', query } },
});
const board = (name, description, insights) => ({ name: prefix + name, description, insights });

// Fixed categories only. Never select or group by raw URLs, messages, element
// chains, email addresses, or user IDs in dashboard output or notifications.
const features = ['inboxes', 'keys', 'members', 'usage', 'workflows', 'approvals', 'invoices',
  'automations', 'invite', 'settings', 'security', 'help'];
const featureRows = features.map(k => "properties.$pathname = '/dashboard/" + k + "', '" + k + "'").join(',\n      ');
function adoption(days) {
  return table('First ' + days + ' days of dashboard use', `
WITH activity AS (
  SELECT distinct_id, timestamp, multiIf(
      ${featureRows}, 'other') AS feature
  FROM events
  WHERE event IN ('$pageview', '$autocapture')
    AND properties.$is_identified = true
    AND match(properties.$pathname, '^/dashboard(/|$)')
    AND timestamp >= now() - INTERVAL 120 DAY
), cohort AS (
  SELECT distinct_id, min(timestamp) AS first_seen FROM activity GROUP BY distinct_id
  HAVING first_seen >= now() - INTERVAL ${days + 30} DAY AND first_seen < now() - INTERVAL ${days} DAY
)
SELECT feature, uniqExact(activity.distinct_id) AS people,
  round(100 * uniqExact(activity.distinct_id) / nullIf((SELECT count() FROM cohort), 0), 1) AS percent_reached
FROM activity INNER JOIN cohort ON activity.distinct_id = cohort.distinct_id
WHERE feature != 'other' AND timestamp < first_seen + INTERVAL ${days} DAY
GROUP BY feature ORDER BY people DESC`.trim(),
  'Signed-in accounts first observed in a rolling 120-day lookback. Latest mature 30-day cohort. Section visits or interactions, not MCP tool use. Empty until the observation window matures.');
}
const issue = `properties.$exception_fingerprint`;
const ranked = table('Fingerprints by signed-in people affected', `
SELECT ${issue} AS issue, uniqExact(distinct_id) AS people, count() AS occurrences
FROM events WHERE event = '$exception' AND timestamp >= now() - INTERVAL 7 DAY
  AND properties.$is_identified = true AND match(toString(${issue}), '^[a-fA-F0-9-]{16,128}$')
GROUP BY issue ORDER BY people DESC LIMIT 20`.trim(), 'Last seven days. PostHog groups may contain multiple fingerprints. Only hash-shaped fingerprints appear.');
const newIssues = table('New fingerprints affecting at least three accounts', `
SELECT count() AS issues FROM (
  SELECT ${issue} AS issue FROM events
  WHERE event = '$exception' AND timestamp >= now() - INTERVAL 30 DAY
    AND match(toString(${issue}), '^[a-fA-F0-9-]{16,128}$')
  GROUP BY issue HAVING min(timestamp) >= now() - INTERVAL 1 DAY
    AND uniqExactIf(distinct_id, properties.$is_identified = true) >= 3
)`.trim(), 'New in the last 24 hours versus a rolling 30-day lookback. Only hash-shaped PostHog fingerprints count.');
const browser = table('Browser concentration of errors', `
SELECT properties.$browser AS browser, uniqExact(distinct_id) AS people,
  uniqExactIf(distinct_id, event = '$exception') AS affected,
  round(100 * affected / nullIf(people, 0), 1) AS percent_affected
FROM events WHERE event IN ('$pageview', '$autocapture', '$exception')
  AND properties.$is_identified = true AND timestamp >= now() - INTERVAL 1 DAY
GROUP BY browser HAVING people >= 20 AND affected >= 3 ORDER BY percent_affected DESC`.trim(),
  'Last 24 hours. Only browsers with at least 20 active signed-in accounts and three affected.');
const setupErrors = funnel('Setup click followed by an exception', [connect, error], { minutes: 10, description:
  'Ten-minute window. An exception after a click need not be caused by it.' });
const completion = funnel('Connect attempt to Done', [connect, done], { description:
  'Within 24 hours. Only the flow with both buttons. Use internal activation events for true success.' });
// Only aggregate fixed path buckets. Short windows intentionally ignore
// anonymous reloads and avoid joining a different visit to the same account.
const transitions = table('Next section after a dashboard visit', `
WITH visits AS (
  SELECT distinct_id, timestamp, multiIf(
      ${featureRows}, match(properties.$pathname, '^/([a-z]{2}/)?docs(/|$)'), 'docs',
      match(properties.$pathname, '^/([a-z]{2}/)?pricing/?$'), 'pricing', 'other') AS section
  FROM events WHERE event = '$pageview' AND properties.$is_identified = true
    AND timestamp >= now() - INTERVAL 30 DAY
), steps AS (
  SELECT section, distinct_id, timestamp,
    lagInFrame(section, 1, 'other') OVER (PARTITION BY distinct_id ORDER BY timestamp) AS prior,
    lagInFrame(timestamp, 1, timestamp) OVER (PARTITION BY distinct_id ORDER BY timestamp) AS previous_at
  FROM visits
)
SELECT prior, section, uniqExact(distinct_id) AS people FROM steps
WHERE prior != 'other' AND section != 'other' AND prior != section
  AND dateDiff('minute', previous_at, timestamp) <= 30
GROUP BY prior, section HAVING people >= 3 ORDER BY people DESC LIMIT 25`.trim(),
'Adjacent signed-in page views within 30 minutes. Only fixed sections with three or more people appear.');
const weekdays = table('Setup clicks by weekday', `
SELECT toDayOfWeek(timestamp) AS weekday,
  uniqExactIf(distinct_id, position(elements_chain, 'onb-connect"') > 0) AS attempted,
  uniqExactIf(distinct_id, position(elements_chain, 'onb-finish"') > 0) AS finished
FROM events WHERE event = '$autocapture' AND properties.$event_type = 'click'
  AND properties.$is_identified = true AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY weekday ORDER BY weekday`.trim(),
'Monday is 1. Distinct people per weekday, not a conversion rate. Attempts and finishes can fall on different days.');

export const dashboards = [
  board('Setup', 'Button clicks. Optional and automatic steps make a single strict sequence misleading.', [
    completion,
    funnel('Install link to Done', [install, done]),
    funnel('Manual confirmation to Done', [added, done]),
    funnel('Open AI app to Done', [open, done]),
    funnel('Elapsed time from Connect to Done', [connect, done], { time: true }),
    ...[['device', '$device_type'], ['browser', '$browser'], ['country', '$geoip_country_code']]
      .map(([label, breakdown]) => funnel('Connect to Done by ' + label, [connect, done], { breakdown })),
    chart('Daily setup activity', [connect, install, added, open, done]), weekdays,
  ]),
  board('Friction', 'Repeated actions and help visits are investigation signals, not confirmed failures.', [
    ...[connect, copy, section('keys')].map(step => funnel('Repeat within 10 minutes · ' + step.custom_name, [step, step], { minutes: 10 })),
    chart('Back and copy clicks', [control('Back', 'inbox-back'), copy]), transitions,
    funnel('Setup to documentation', [connect, page('Docs', '^/([a-z]{2}/)?docs(/|$)')], { minutes: 30 }),
    funnel('Exception to help', [error, section('help')], { minutes: 30 }),
  ]),
  board('Upgrade intent', 'Observed visits and link clicks only. Anonymous reloads break identity. Use Stripe for purchases.', [
    funnel('Pricing to signup page', [pricing, page('Signup', '^/signup/?$')]),
    funnel('Pricing to checkout click', [pricing, checkout]),
    funnel('Second inbox to checkout click', [control('Second inbox', 'second-inbox-open'), checkout]),
    funnel('Usage to pricing', [section('usage'), pricing]),
    funnel('Usage to checkout click', [section('usage'), checkout]),
    funnel('Settings to checkout click', [section('settings'), checkout]),
    funnel('Repeat pricing visits within seven days', [pricing, pricing], { hours: 168 }),
  ]),
  board('Reliability', 'Browser exceptions only. Aggregate views omit stack traces and free text.', [
    chart('Daily people with exceptions', [error]), chart('Exceptions by browser', [error], { breakdown: '$browser' }),
    setupErrors, ranked, newIssues, browser,
  ]),
  board('Feature discovery', 'Dashboard engagement only. Mailbox activity and retention belong in the internal reports.', [
    adoption(7), adoption(30),
    chart('Daily feature visits', ['workflows', 'approvals', 'automations', 'invoices'].map(section)),
    chart('Daily administration visits', ['members', 'inboxes', 'keys', 'settings'].map(section)),
  ]),
];

// PostHog funnel alert thresholds are conversion percentages. Leave these
// targets opt-in until the button funnel has enough observations for a baseline.
const rate = { type: 'FunnelsAlertConfig', metric: 'conversion_from_start', funnel_step: null };
const sql = (column) => ({ type: 'HogQLAlertConfig', column, evaluation: 'any_row' });
export const alerts = [
  [newIssues, 'New fingerprint affects three accounts', sql('issues'), { upper: 0 }],
  [browser, 'Browser exception rate exceeds 10%', sql('percent_affected'), { upper: 10 }],
  [setupErrors, 'Exception after Connect exceeds 10%', rate, { upper: 10 }],
  [completion, 'Connect to Done below 20%', rate, { lower: 20 }],
].map(([target, title, config, bounds]) => ({
  insightName: target.name, name: prefix + title, config, enabled: true, calculation_interval: 'daily',
  threshold: { configuration: { type: 'absolute', bounds } }, condition: { type: 'absolute_value' },
}));
const weekly = ['Feature discovery', 'Reliability'].map(label => ({
  dashboardName: prefix + label, title: prefix + label + ' weekly', frequency: 'weekly', interval: 1,
  byweekday: ['monday'], start_date: '2026-12-14T08:00:00Z', target_type: 'email',
  enabled: true, send_test_now: false, summary_enabled: false,
}));
export const plan = { project, dashboards, alerts, weekly };

export function client(env, request = fetch) {
  const token = env.POSTHOG_PERSONAL_API_KEY;
  if (env.POSTHOG_PROJECT_ID !== project || !token?.startsWith('phx_')) {
    throw Error('Set POSTHOG_PROJECT_ID=399519 and a scoped POSTHOG_PERSONAL_API_KEY.');
  }
  return async (path, body) => {
    const url = new URL(path, base);
    if (!url.href.startsWith(base)) throw Error('Unexpected API origin or project.');
    const response = await request(url, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(60000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    // Never print response bodies, query results, account details or credentials.
    if (!response.ok) throw Error('PostHog ' + response.status + ' at ' + url.pathname);
    return response.json();
  };
}

async function list(api, path) {
  const rows = [];
  const seen = new Set();
  while (path) {
    if (seen.has(path) || seen.size >= 1000) throw Error('Invalid PostHog pagination.');
    seen.add(path);
    const batch = await api(path);
    if (Array.isArray(batch)) return rows.concat(batch);
    if (!Array.isArray(batch.results)) throw Error('Unexpected PostHog list response.');
    rows.push(...batch.results);
    path = batch.next;
  }
  return rows.filter(row => !row.deleted);
}

// Create missing objects only. Existing operator customizations are preserved.
// Never blindly retry POST after timeout. Rerun the command to reconcile.
export async function provision(api, { apply, notify, report } = {}, env = process.env) {
  const id = Number(env.POSTHOG_ALERT_USER_ID);
  const email = env.POSTHOG_REPORT_EMAIL;
  if (notify && (!Number.isSafeInteger(id) || id < 1)) throw Error('Missing PostHog member ID.');
  if (report && !/^[^\s,;@]+@[^\s,;@]+\.[^\s,;@]+$/.test(email || '')) throw Error('Expected one weekly report address.');
  let checked = 0;
  for (const { insights } of dashboards) {
    for (const { name, query } of insights) {
      try {
        const result = await api('query/', { query: query.source, refresh: 'blocking' });
        if (result.error || result.query_status?.error || result.results == null) throw Error();
      } catch {
        throw Error('Query validation failed at ' + name + '. No objects were created.');
      }
      checked++;
    }
  }
  if (!apply) return { checked };
  const existing = {};
  for (const resource of ['dashboards', 'insights', ...(notify ? ['alerts'] : []), ...(report ? ['subscriptions'] : [])]) {
    existing[resource] = await list(api, resource + '/?limit=100' + (resource === 'insights' ? '&saved=true' : ''));
  }
  const ids = new Map();
  const created = [];
  async function ensure(resource, body) {
    const prop = resource === 'subscriptions' ? 'title' : 'name';
    const name = body[prop];
    const matches = existing[resource].filter(row => row[prop] === name);
    if (matches.length > 1) throw Error('Ambiguous PostHog object ' + name);
    const row = matches[0] || await api(resource + '/', body);
    if (!row.id) throw Error('Missing ID for ' + name);
    if (!matches.length) created.push(name);
    ids.set(name, row.id);
    return row.id;
  }
  const links = [];
  for (const { insights, ...board } of dashboards) {
    const dashboard = await ensure('dashboards', board);
    links.push('https://eu.posthog.com/project/' + project + '/dashboard/' + dashboard);
    for (const insight of insights) {
      await ensure('insights', { ...insight, dashboards: [dashboard] });
    }
  }
  if (notify) for (const { insightName, ...alert } of alerts) {
    await ensure('alerts', { ...alert, insight: ids.get(insightName), subscribed_users: [id] });
  }
  if (report) for (const { dashboardName, ...subscription } of weekly) {
    const insights = dashboards.find(b => b.name === dashboardName).insights;
    await ensure('subscriptions', { ...subscription, dashboard: ids.get(dashboardName),
      dashboard_export_insights: insights.map(i => ids.get(i.name)), target_value: email });
  }
  return { checked, created, links };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  try {
    if (args.some(arg => !['--apply', '--validate', '--alerts', '--weekly'].includes(arg))) throw Error('Unknown argument.');
    const apply = args.includes('--apply');
    if (apply && args.includes('--validate')) throw Error('Choose either --validate or --apply.');
    const result = apply || args.includes('--validate')
      ? await provision(client(process.env), { apply, notify: args.includes('--alerts'), report: args.includes('--weekly') })
      : plan;
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
