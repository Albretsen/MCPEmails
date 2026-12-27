/**
 * Tests for the kiosk's calendar-week bucketing.
 *
 * WHY THIS FILE EXISTS AND THE REST OF THE BOARD HAS NO TESTS. Nearly
 * everything on the kiosk is a number fetched from SQL and printed; a test of
 * that is a test of a mock. The functions here are real arithmetic with
 * classic ways to be silently wrong, and it is arithmetic a wall display shows
 * as a chart or a headline somebody will make a decision from.
 *
 * Three ways, so far:
 *
 *   1. `getUTCDay()` is 0 for SUNDAY. Every implementation of "the Monday of
 *      this week" that subtracts `getUTCDay() - 1` is correct for six days a
 *      week and puts Sunday in the wrong week on the seventh. The bug is
 *      invisible unless somebody looks at the board on a Sunday, which for a
 *      panel in an office is close to never.
 *
 *   2. Local time. `new Date('2026-09-01')` is midnight UTC but
 *      `new Date(2026, 8, 1)` is midnight wherever the server happens to be,
 *      and Vercel is UTC while this Mac is Europe/Oslo. A week boundary that
 *      moves by an hour is a signup that hops between two bars depending on
 *      where the page rendered.
 *
 *   3. `attemptRate` dividing by the wrong denominator. `calls` includes
 *      requests that were rate-limited or plan-capped and never reached a
 *      tool; dividing successes by raw `calls` anyway is what made the live
 *      reliability tile read 56.7% on 2026-09-03 while every attempted call
 *      succeeded. See health-math.ts's successRate, which this mirrors.
 *
 * Run with: npm run --prefix apps/web test:kiosk
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOURCES } from '../../../src/lib/acquisition-context.mjs';
import { attemptRate, calendarWeekBuckets, mondayOf, prettyChannel, projectToday, projectWeek, revenueTone, signupDayColumns } from './shared.ts';

/** `days` complete days of `perDay` signups, `byNow` of each in before the cutoff, then today. */
function paceRows(days: number, perDay: number, byNow: number, today: number) {
  return [
    ...Array.from({ length: days }, () => ({ new_users: perDay, by_now: byNow })),
    { new_users: today, by_now: today },
  ];
}

test('projectToday adds what a normal day still has to come to what already came', () => {
  // A quarter of a 40 a day day has usually arrived; 10 have. Expect 10 + 30.
  const result = projectToday(paceRows(28, 40, 10, 10));
  assert.equal(result.shareByNow, 0.25);
  assert.equal(result.usualByNow, 10);
  assert.equal(result.projected, 40);
  assert.ok(result.low !== null && result.high !== null);
  assert.ok(result.low < 40 && result.high > 40);
});

test('projectToday credits a hot day without dividing by a tiny share', () => {
  // Five minutes in, nothing usually arrived, but 3 have. A naive soFar/share
  // would explode; the blend says baseline plus the 3 already in.
  const result = projectToday(paceRows(28, 40, 0, 3));
  assert.equal(result.projected, 43);
});

test('projectToday never projects below what already happened', () => {
  const result = projectToday(paceRows(28, 40, 40, 55));
  assert.equal(result.projected, 55);
  assert.equal(result.low, 55);
});

test('projectToday takes the baseline from the last week, not the whole history', () => {
  const rows = [
    ...Array.from({ length: 21 }, () => ({ new_users: 10, by_now: 5 })),
    ...Array.from({ length: 7 }, () => ({ new_users: 50, by_now: 25 })),
    { new_users: 0, by_now: 0 },
  ];
  assert.equal(projectToday(rows).baseline, 50);
});

test('projectToday refuses to project from too little history', () => {
  const result = projectToday(paceRows(28, 2, 1, 4));
  assert.equal(result.soFar, 4);
  assert.equal(result.projected, null);
  assert.equal(projectToday([]).projected, null);
});

test('projectWeek counts finished days as they are and the rest at the baseline', () => {
  // 2026-10-16 is a Friday: Mon-Thu are finished, Sat and Sun are to come.
  const rows = [
    { day: '2026-10-11', new_users: 999 }, // the Sunday before: not this week
    { day: '2026-10-12', new_users: 30 },
    { day: '2026-10-13', new_users: 30 },
    { day: '2026-10-14', new_users: 30 },
    { day: '2026-10-15', new_users: 30 },
    { day: '2026-10-16', new_users: 10 },
  ];
  const today = { soFar: 10, projected: 35, low: 30, high: 40, usualByNow: 8, baseline: 32, shareByNow: 0.25 };
  assert.equal(projectWeek(rows, today), 120 + 35 + 2 * 32);
  // Sunday: nothing left after today, and the week starts on the Monday six days back.
  const sunday = [...rows.slice(1), { day: '2026-10-17', new_users: 0 }, { day: '2026-10-18', new_users: 5 }];
  assert.equal(projectWeek(sunday, { ...today, projected: 20 }), 130 + 20);
  assert.equal(projectWeek(rows, { ...today, projected: null }), null);
});

test('signupDayColumns hangs the projection on today only, never below the real count', () => {
  const rows = [
    { day: '2026-10-14', new_users: 38 },
    { day: '2026-10-15', new_users: 55 },
    { day: '2026-10-16', new_users: 14 },
  ];
  const columns = signupDayColumns(rows, 41, 2);
  assert.equal(columns.length, 2);
  assert.equal(columns[0].projected, undefined);
  assert.equal(columns[1].label, 'F');
  assert.equal(columns[1].projected, 41);
  assert.equal(signupDayColumns(rows, 9, 1)[0].projected, 14);
});

test('mondayOf returns the Monday on or before a day, Sunday included', () => {
  // 2026-08-31 is a Monday. Walk the whole week and assert every day maps back
  // to it, which is the only form of this test that catches the Sunday bug.
  const week = [
    ['2026-08-31', 'Mon'],
    ['2026-09-01', 'Tue'],
    ['2026-09-02', 'Wed'],
    ['2026-09-03', 'Thu'],
    ['2026-09-04', 'Fri'],
    ['2026-09-05', 'Sat'],
    ['2026-09-06', 'Sun'],
  ] as const;
  for (const [day, name] of week) {
    assert.equal(mondayOf(day), '2026-08-31', `${name} ${day} belongs to the week of 31 Aug`);
  }
  // And the day after that Sunday starts a new week rather than extending it.
  assert.equal(mondayOf('2026-09-07'), '2026-09-07');
  // A Monday is its own Monday: no off-by-seven from an unconditional subtract.
  assert.equal(mondayOf('2026-08-24'), '2026-08-24');
});

test('buckets are Monday to Sunday and the current week is flagged partial', () => {
  // One row per day for three full weeks plus two days of a fourth, each
  // carrying a value of 1 so a correct bucket sums to the number of days in it.
  const rows: { day: string; n: number }[] = [];
  for (const day of daysBetween('2026-08-10', '2026-09-01')) rows.push({ day, n: 1 });

  const buckets = calendarWeekBuckets(rows, 8, (row) => [row.n], '2026-09-01');

  assert.deepEqual(
    buckets.map((bucket) => bucket.label),
    ['10 Aug', '17 Aug', 'Last week', 'This week'],
  );
  // Three complete weeks of seven, then Monday and Tuesday of the current one.
  assert.deepEqual(buckets.map((bucket) => bucket.values[0]), [7, 7, 7, 2]);
  assert.deepEqual(
    buckets.map((bucket) => bucket.partial === true),
    [false, false, false, true],
  );
});

test('a week with no rows at all is dropped, not rendered as zero', () => {
  // Asking for eight weeks against three weeks of data must not invent five
  // empty bars: on a wall, "nothing happened" and "we have no data" are
  // different facts and the second one is a bug report.
  const rows = daysBetween('2026-08-17', '2026-09-01').map((day) => ({ day, n: 2 }));
  const buckets = calendarWeekBuckets(rows, 8, (row) => [row.n], '2026-09-01');
  assert.equal(buckets.length, 3);
  assert.equal(buckets[0].label, '17 Aug');
});

test('a genuinely empty week INSIDE the range is kept at zero', () => {
  // The complement of the test above, and the reason the rule is "no rows"
  // rather than "no value": a week where nobody signed up is a finding and must
  // stay on the chart as a gap in the bars.
  const rows = [
    ...daysBetween('2026-08-17', '2026-08-23').map((day) => ({ day, n: 3 })),
    ...daysBetween('2026-08-24', '2026-08-30').map((day) => ({ day, n: 0 })),
    ...daysBetween('2026-08-31', '2026-09-01').map((day) => ({ day, n: 1 })),
  ];
  const buckets = calendarWeekBuckets(rows, 8, (row) => [row.n], '2026-09-01');
  assert.deepEqual(buckets.map((bucket) => bucket.values[0]), [21, 0, 2]);
});

test('every series in a row is summed independently', () => {
  const rows = daysBetween('2026-08-31', '2026-09-01').map((day, index) => ({
    day,
    a: index + 1,
    b: (index + 1) * 10,
  }));
  const buckets = calendarWeekBuckets(rows, 2, (row) => [row.a, row.b], '2026-09-01');
  assert.deepEqual(buckets, [{ label: 'This week', values: [3, 30], partial: true }]);
});

test('an ISO timestamp is accepted where a day key is expected', () => {
  // The RPC returns `day` as a date, but PostgREST has handed back full
  // timestamps before on other columns and the board must not silently bucket
  // every one of them into the epoch week if it ever does again.
  const buckets = calendarWeekBuckets(
    [{ day: '2026-08-31T00:00:00+00:00', n: 5 }],
    2,
    (row) => [row.n],
    '2026-09-01',
  );
  assert.deepEqual(buckets, [{ label: 'This week', values: [5], partial: true }]);
});

test('no rows produces no buckets rather than eight empty ones', () => {
  assert.deepEqual(calendarWeekBuckets([] as { day: string }[], 8, () => [0]), []);
});

/* ---------------------------------------------------------- attemptRate */

test('attemptRate excludes rate-limited calls from the denominator', () => {
  // The 2026-09-03 production window: 654 calls, 371 successes, 23 errors,
  // 260 rate-limited. Dividing by raw calls reads 56.7%; dividing by attempted
  // calls (654 - 260 = 394) reads the true 94.2%.
  assert.equal(attemptRate(371, 654, 260), 371 / 394);
});

test('attemptRate is null with no attempted calls, even if raw calls is nonzero', () => {
  assert.equal(attemptRate(0, 100, 100), null);
});

test('attemptRate with no rate limiting matches a plain success rate', () => {
  assert.equal(attemptRate(97, 100, 0), 0.97);
});

/** Inclusive UTC day keys from one date to another. */
function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (
    let time = Date.parse(`${from}T00:00:00Z`);
    time <= Date.parse(`${to}T00:00:00Z`);
    time += 86_400_000
  ) {
    days.push(new Date(time).toISOString().slice(0, 10));
  }
  return days;
}

/* -------------------------------------------------------- channel labels */

/**
 * A fourth way for the board to be wrong, and the reason this section exists
 * in a file that otherwise only tests arithmetic: a source with no label falls
 * through to `humanise`, which prints `Mcp so`, `Pulsemcp` and `Lobehub` on a
 * wall. Those are not names anybody recognises, and a channel nobody
 * recognises is a channel nobody acts on.
 *
 * The map below is the expectation for every member of the persisted
 * allowlist, so adding a source in acquisition-context.mjs without deciding
 * how it should read fails here rather than on the panel.
 */
const EXPECTED_LABELS: Record<string, string> = {
  direct: 'Direct',
  organic_google: 'Google',
  organic_bing: 'Bing',
  organic_duckduckgo: 'DuckDuckGo',
  google_ads: 'Google Ads',
  reddit: 'Reddit',
  referral: 'Friend referral',
  hacker_news: 'Hacker News',
  x_twitter: 'X',
  linkedin: 'LinkedIn',
  github: 'GitHub',
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  smithery: 'Smithery',
  glama: 'Glama',
  cursor: 'Cursor',
  lobehub: 'LobeHub',
  pulsemcp: 'PulseMCP',
  mcpservers: 'mcpservers.org',
  mcp_so: 'mcp.so',
  freemcp: 'freemcp',
  npm: 'npm',
  mcp_registry: 'MCP Registry',
  docker: 'Docker MCP Catalog',
  github_punkpeye: 'awesome-mcp-servers (punkpeye)',
  github_tensorblock: 'awesome-mcp-servers (TensorBlock)',
  github_bestof: 'best-of-mcp-servers',
  claude_directory: 'Claude Directory',
  chatgpt_directory: 'ChatGPT app directory',
  cursor_directory: 'Cursor Directory',
  gemini: 'Gemini',
  copilot: 'Copilot',
  connector_claude: 'Claude connector',
  connector_chatgpt: 'ChatGPT connector',
  connector_cursor: 'Cursor connector',
  connector_vscode: 'VS Code connector',
  connector_other: 'Other MCP client',
  baidu: 'Baidu',
  sogou: 'Sogou',
  so360: '360 Search',
  shenma: 'Shenma / Quark',
  toutiao: 'Toutiao',
  zhihu: 'Zhihu',
  csdn: 'CSDN',
  juejin: 'Juejin',
  xiaohongshu: 'Xiaohongshu (RedNote)',
  wechat: 'WeChat',
  bilibili: 'Bilibili',
  v2ex: 'V2EX',
  doubao: 'Doubao',
  kimi: 'Kimi',
  deepseek: 'DeepSeek',
  qwen: 'Qwen',
  yuanbao: 'Yuanbao',
  wenxin: 'Wenxin (Baidu AI)',
  meta_ai: 'Meta AI',
  muse: 'Muse',
  grok: 'Grok',
  modelscope: 'ModelScope',
  clawhub: 'ClawHub',
  cn_directory: 'Chinese directories',
  other: 'Other',
};

test('every persisted acquisition source has a label a person would recognise', () => {
  assert.deepEqual([...SOURCES].sort(), Object.keys(EXPECTED_LABELS).sort());
  for (const [source, label] of Object.entries(EXPECTED_LABELS)) {
    assert.equal(prettyChannel(source), label, source);
    assert.equal(label.includes('_'), false, source);
  }
  // Two sources that read the same on the wall could not be told apart.
  assert.equal(new Set(Object.values(EXPECTED_LABELS)).size, SOURCES.size);
});

test('an id the map has never seen is still printed, not dropped', () => {
  // The fallback has to keep working: attribution ids come from whatever wrote
  // the first-touch cookie, and a row that vanishes stops the totals adding up.
  assert.equal(prettyChannel('producthunt'), 'Product Hunt');
  assert.equal(prettyChannel('some_new_directory'), 'Some new directory');
  assert.equal(prettyChannel('unattributed'), 'Unknown');
});

test('revenueTone follows the window, not a single failing card or cancel', () => {
  // Grew in the window: green, whatever else is going on with individual subs.
  assert.equal(revenueTone({ mrrMinor: 80_000, netNewMrrMinor: 2_400 }), 'good');
  // Flat window is not a fall.
  assert.equal(revenueTone({ mrrMinor: 80_000, netNewMrrMinor: 0 }), 'good');
  // Fell in the window: amber.
  assert.equal(revenueTone({ mrrMinor: 80_000, netNewMrrMinor: -900 }), 'warn');
  // Nothing yet is a milestone, not a fall.
  assert.equal(revenueTone({ mrrMinor: 0, netNewMrrMinor: -900 }), 'goal');
});
