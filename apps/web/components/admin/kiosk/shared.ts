/**
 * Constants, arithmetic and the view registry shared by every kiosk board.
 *
 * Split out of board.tsx on 2026-09-01, when the board stopped being one
 * screen and became five. Everything here is pure and framework-free apart
 * from the type imports, so a helper can be reasoned about without loading a
 * board, and so the boards cannot each grow their own subtly different idea of
 * what "this week" or "a trend" means. That is not hypothetical: the seam
 * between a rolling window and a calendar week is exactly where a wall display
 * starts telling two stories about the same number.
 */

import type { CheckoutFunnel } from '@/lib/analytics/kiosk-revenue';
import type { GrowthDailyRow, GrowthUserSignupDayRow } from '@/lib/analytics/growth-types';
import type { RevenueSummary } from '@/lib/analytics/revenue-math';

/** The board's default reporting window. */
export const KIOSK_WINDOW_DAYS = 28;

/** Weeks of history in the trend charts. Eight fits a tile and two months. */
export const CHART_WEEKS = 8;

/**
 * Days of daily history to pull from `activity_log`-derived series.
 *
 * Ninety is the ceiling: a pg_cron job deletes `activity_log` rows past 90
 * days, so asking for more would return real workspace counts beside zeroed
 * activity and every delta computed against that stretch would be an
 * invention.
 */
export const DAILY_DAYS = 90;

/**
 * Window for the milestone funnel. It reads `workspaces.created_at` and the
 * durable `onboarding_*_at` columns rather than `activity_log`, so the 90 day
 * purge does not apply and a wide window really does mean all-time.
 */
export const FUNNEL_DAYS = 400;

/* ------------------------------------------------------------ the five views */

/**
 * WHY A WALL BOARD HAS A CONTROL AT ALL, having shipped with none.
 *
 * The original argument for zero controls still holds for the panel's resting
 * state: nobody presses anything, and a board that needs configuring before it
 * says something true is a board that eventually says something stale. What
 * changed is that the one screen was being asked to answer five different
 * questions at once, and the tile that had to give way was always the same
 * one: whichever answered the question nobody had asked that morning.
 *
 * So the default view still shows everything at a glance and is what the panel
 * returns to on its own (see KioskLive: ten idle minutes and the board goes
 * home). The other four are for the two minutes somebody is standing in front
 * of it with a specific question. A view is a URL, not client state, so a
 * refresh, a deploy reload and a walk-past all land somewhere defined.
 *
 * NAMES ARE ONE WORD AND ARE NOT CATEGORIES. "Acquisition and growth" and
 * "service health" are the names of dashboards; on a strip of five buttons
 * read from across a room, a label has about four characters of attention.
 * Each of these names a QUESTION rather than a department, and the blurb below
 * it is the sentence the view is trying to answer.
 */
export type KioskViewId = 'pulse' | 'money' | 'growth' | 'stickiness' | 'uptime';

export type KioskView = {
  id: KioskViewId;
  /** What the button says. One word, because that is all a glance affords. */
  label: string;
  /** The question the view answers, shown in the header beside the wordmark. */
  question: string;
};

export const KIOSK_VIEWS: KioskView[] = [
  { id: 'pulse', label: 'Pulse', question: 'how are we doing' },
  { id: 'money', label: 'Money', question: 'what have we earned' },
  { id: 'growth', label: 'Growth', question: 'who is arriving' },
  { id: 'stickiness', label: 'Stickiness', question: 'who stays' },
  { id: 'uptime', label: 'Uptime', question: 'is it working' },
];

export const DEFAULT_KIOSK_VIEW: KioskViewId = 'pulse';

/**
 * An unknown `?view=` falls back to the default rather than 404ing.
 *
 * The panel's URL is typed by hand once, into a Chromium autostart line on a
 * Pi with no keyboard attached. A typo there must leave a working board on the
 * wall, not an error page nobody is present to dismiss.
 */
export function resolveKioskView(raw: string | undefined): KioskViewId {
  const match = KIOSK_VIEWS.find((view) => view.id === raw);
  return match ? match.id : DEFAULT_KIOSK_VIEW;
}

/* ------------------------------------------------------------------ numbers */

// Re-exported rather than redefined: `BigNumber` owns the shape, and two
// structurally identical `Trend` types in one component tree is how a rename
// silently stops type-checking one half of it.
export type { Trend } from './primitives';
import type { Trend } from './primitives';

/**
 * Percentage change, or nothing.
 *
 * A null previous period and a previous period of zero both mean "no honest
 * comparison exists": dividing by zero would render every first-ever signup as
 * an infinite improvement.
 */
export function trend(
  current: number,
  previous: number | null | undefined,
  goodDirection: 'up' | 'down',
): Trend {
  if (previous === null || previous === undefined || previous === 0) return null;
  return { percent: ((current - previous) / previous) * 100, goodDirection };
}

export function sum<T>(rows: T[], key: keyof T): number {
  return rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
}

export function sumBy<T>(rows: T[], pick: (row: T) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

/**
 * Success rate over ATTEMPTED calls, or null when there is nothing to divide.
 *
 * `calls` includes rate-limited/capped requests, which never reached a tool:
 * the client was told no and nothing was tried. Dividing by raw `calls`
 * anyway is what made a board tile read 56.7% on an hour where every real
 * call succeeded and one workspace was looping against its own usage cap
 * (2026-09-03). Mirrors `successRate` in health-math.ts so every tile on the
 * board that shows a reliability percentage agrees on what it means.
 */
export function attemptRate(successes: number, calls: number, throttled: number): number | null {
  const attempted = calls - throttled;
  return attempted > 0 ? successes / attempted : null;
}

/* ------------------------------------------------------------ calendar weeks */

export type WeekBucket = {
  label: string;
  values: number[];
  /**
   * The week is still being lived. The chart draws these differently, because
   * the whole reason calendar weeks were avoided here until 2026-09-01 is that
   * the current one is always a short bar and always looks like a collapse.
   */
  partial?: boolean;
};

const DAY_MS = 86_400_000;
const WEEK_START_LABEL = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The UTC Monday on or before a `YYYY-MM-DD` day key. */
export function mondayOf(dayKey: string): string {
  const date = new Date(`${dayKey}T00:00:00Z`);
  // getUTCDay is 0 for Sunday. Shift so Monday is 0 and Sunday is 6, which is
  // the whole difference between an ISO week and a US one and the single most
  // common way this function is written wrong.
  const offset = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Trailing CALENDAR weeks, Monday to Sunday, oldest first, ending with the
 * week we are currently in.
 *
 * THIS REPLACED ROLLING 7-DAY BUCKETS on 2026-09-01, at the operator's
 * request, and the trade is worth stating because the old comment here argued
 * the opposite. Rolling buckets anchored on the latest day never end in a
 * partial bar, which is tidy; what they cost is that "last week" on the board
 * and "last week" in somebody's head are different stretches of time, so the
 * chart could never be checked against anything else or talked about out loud.
 * Calendar weeks match how the week is actually discussed, and the partial bar
 * the old comment feared is handled by SAYING it is partial rather than by
 * hiding it: the current week is flagged and drawn differently.
 *
 * A week with no underlying rows at all is DROPPED rather than rendered as
 * zero. A gap in the data and a week where nothing happened are different
 * facts, and on a wall the second one is a finding while the first is a bug.
 */
export function calendarWeekBuckets<T extends { day: string }>(
  rows: T[],
  weeks: number,
  pick: (row: T) => number[],
  todayKey?: string,
): WeekBucket[] {
  if (rows.length === 0) return [];
  const anchor = todayKey ?? rows[rows.length - 1].day.slice(0, 10);
  const thisMonday = new Date(`${mondayOf(anchor)}T00:00:00Z`).getTime();

  // Bucket every row once by its own Monday, so the scan is linear rather than
  // one pass per week.
  const byWeek = new Map<string, number[]>();
  for (const row of rows) {
    const key = mondayOf(row.day.slice(0, 10));
    const values = pick(row);
    const bucket = byWeek.get(key);
    if (!bucket) {
      byWeek.set(key, [...values]);
      continue;
    }
    for (let index = 0; index < values.length; index += 1) {
      bucket[index] = (bucket[index] ?? 0) + values[index];
    }
  }

  const buckets: WeekBucket[] = [];
  for (let index = weeks - 1; index >= 0; index -= 1) {
    const start = new Date(thisMonday - index * 7 * DAY_MS);
    const key = start.toISOString().slice(0, 10);
    const values = byWeek.get(key);
    if (!values) continue;
    buckets.push({
      label:
        index === 0 ? 'This week'
        : index === 1 ? 'Last week'
        : WEEK_START_LABEL.format(start),
      values,
      partial: index === 0,
    });
  }
  return buckets;
}

/* ------------------------------------------------------ today's projection */

/** Complete days the intraday shape is learned from. */
export const PACE_HISTORY_DAYS = 28;

/** Complete days the expected size of today is taken from. */
export const PACE_BASELINE_DAYS = 7;

/**
 * Fewer signups than this in the history and the board shows today's count
 * with no projection. At ~35 a day the window holds ~1,000, so this only bites
 * on a fresh database or a broken query, never on an ordinary quiet week.
 */
export const PACE_MIN_HISTORY = 100;

export type TodayProjection = {
  soFar: number;
  /** null when the history is too thin to say anything honest. */
  projected: number | null;
  /** Roughly an 80% interval on the whole day, same nullability. */
  low: number | null;
  high: number | null;
  /** What a typical recent day had reached by this time of day. */
  usualByNow: number | null;
  /** Mean of the last PACE_BASELINE_DAYS complete days. */
  baseline: number | null;
  /** Share of a typical day's signups that has arrived by now, 0..1. */
  shareByNow: number | null;
};

/**
 * Projects today's UTC signup total from the part of the day already lived.
 *
 * THE FORMULA IS A BLEND, and the blend weight is the clock. Two estimates of
 * today exist: today's own pace (`soFar / share`) and an ordinary recent day
 * (`baseline`). Weighting them by `share`, the fraction of a typical day's
 * signups already in, gives
 *
 *   share * (soFar / share) + (1 - share) * baseline  =  soFar + (1 - share) * baseline
 *
 * so the projection is what has happened plus what normally still happens.
 * At 00:30 it is the baseline, by 23:30 it is today's own count, and it never
 * divides by a small share, which is where a naive `soFar / share` produces a
 * 400 off one early signup.
 *
 * `share` is MEASURED, not hours/24: from PACE_HISTORY_DAYS of real signup
 * times, because arrivals bunch in the European and US afternoons. The interval
 * treats what is left of the day as Poisson around its expectation.
 *
 * `rows` is growth_signup_pace output: gapless days, oldest first, today last.
 */
export function projectToday(
  rows: { new_users: number; by_now: number }[],
  {
    historyDays = PACE_HISTORY_DAYS,
    baselineDays = PACE_BASELINE_DAYS,
    minHistory = PACE_MIN_HISTORY,
  }: { historyDays?: number; baselineDays?: number; minHistory?: number } = {},
): TodayProjection {
  const today = rows.at(-1);
  const soFar = today?.new_users ?? 0;
  const empty = { soFar, projected: null, low: null, high: null, usualByNow: null, baseline: null, shareByNow: null };

  const complete = rows.slice(0, -1);
  const history = complete.slice(-historyDays);
  const recent = complete.slice(-baselineDays);
  const total = history.reduce((acc, row) => acc + row.new_users, 0);
  if (!today || recent.length === 0 || total < minHistory) return empty;

  const share = history.reduce((acc, row) => acc + row.by_now, 0) / total;
  const baseline = recent.reduce((acc, row) => acc + row.new_users, 0) / recent.length;
  const remaining = (1 - share) * baseline;
  // z = 1.28, the two-sided 80% normal quantile; adequate once the remaining
  // expectation is above a handful, and the floor keeps it sane below that.
  const spread = 1.28 * Math.sqrt(remaining);

  return {
    soFar,
    projected: Math.round(soFar + remaining),
    low: soFar + Math.max(0, Math.floor(remaining - spread)),
    high: soFar + Math.ceil(remaining + spread),
    usualByNow: Math.round(share * baseline),
    baseline,
    shareByNow: share,
  };
}

/**
 * Projects the current calendar week (Monday to Sunday, UTC).
 *
 * The days already finished this week count as they are, today counts at its
 * own projection, and every day still to come counts at the same baseline
 * today's projection uses. null whenever today's projection is.
 */
export function projectWeek(
  rows: { day: string; new_users: number }[],
  today: TodayProjection,
): number | null {
  const last = rows.at(-1);
  if (!last || today.projected === null || today.baseline === null) return null;
  const todayKey = last.day.slice(0, 10);
  const monday = mondayOf(todayKey);
  const earlier = rows
    .slice(0, -1)
    .filter((row) => row.day.slice(0, 10) >= monday)
    .reduce((acc, row) => acc + row.new_users, 0);
  const offset = (new Date(`${todayKey}T00:00:00Z`).getUTCDay() + 6) % 7;
  return Math.round(earlier + today.projected + (6 - offset) * today.baseline);
}

const WEEKDAY_INITIAL =new Intl.DateTimeFormat('en-GB', { weekday: 'narrow', timeZone: 'UTC' });

/** The last `count` days as chart columns, today carrying its projection. */
export function signupDayColumns(
  rows: { day: string; new_users: number }[],
  projected: number | null,
  count = 14,
): { label: string; value: number; projected?: number }[] {
  const tail = rows.slice(-count);
  return tail.map((row, index) => ({
    label: WEEKDAY_INITIAL.format(new Date(`${row.day.slice(0, 10)}T00:00:00Z`)),
    value: row.new_users,
    ...(index === tail.length - 1 && projected !== null ? { projected: Math.max(projected, row.new_users) } : {}),
  }));
}

/** Convenience for the two series the signups chart draws, in one place. */
export function signupWeeks(rows: GrowthUserSignupDayRow[], weeks = CHART_WEEKS): WeekBucket[] {
  return calendarWeekBuckets(rows, weeks, (row) => [row.new_users, row.activated_users]);
}

/** The same shape from the workspace-level daily series, for the views that use it. */
export function workspaceWeeks(rows: GrowthDailyRow[], weeks = CHART_WEEKS): WeekBucket[] {
  return calendarWeekBuckets(rows, weeks, (row) => [row.new_workspaces, row.value_activations]);
}


/* ------------------------------------------------- funnels shared by boards */

/*
 * The two ladders and their arithmetic, moved here from board.tsx on
 * 2026-09-07 when /admin/growth started drawing the same two funnels.
 *
 * They live in this module for the reason the module exists: a funnel whose
 * rungs are defined twice is a funnel that reports two different conversion
 * rates for the same week, and the seam is invisible because both copies look
 * right on their own page. Everything below is pure and reads only its
 * arguments.
 */

export function stageOf(funnel: { stage: string; workspaces: number }[], name: string): number {
  return funnel.find((row) => row.stage === name)?.workspaces ?? 0;
}

export function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Workspaces that came back at least once.
 *
 * The engagement RPC buckets by active days as '1', '2–3', '4–7', '8+', so
 * everything except the first band is a workspace that returned on a different
 * day. Matching on "not 1" rather than listing the other three keeps this
 * correct if a band is ever added.
 */
export function returningWorkspaces(rows: { metric: string; band: string; workspaces: number }[]): number {
  return rows
    .filter((row) => row.metric === 'active_days' && row.band !== '1')
    .reduce((total, row) => total + row.workspaces, 0);
}

/**
 * The milestone ladder, ending at the step that is actually in play.
 *
 * The last three rungs come from outside the activation funnel on purpose: the
 * funnel stops at first value, and the interesting question now is what happens
 * after it.
 *
 * WHY "HIT A PLAN LIMIT" IS GONE. It was the right rung when actions were the
 * value metric. Since the 2026-08-19 repricing the paywall is the inbox count
 * and the action ceiling is a silent abuse guard nobody is meant to reach, so
 * the rung was a permanent zero measuring a paywall that no longer exists. The
 * two rungs that replace it measure the paywall that does.
 *
 * THE ABANDONMENT NOTE IS THE POINT OF THE PANEL. Everything above it is about
 * getting people to want the product. The gap between "started a checkout" and
 * "paid" is the only step where someone had already decided to pay and we lost
 * them anyway, and it is the only number here that can be fixed in an
 * afternoon.
 *
 * ONE SEAM, marked in the notes rather than hidden: the window. The pricing
 * and checkout rungs are all-time, "came back" is the rolling 28 days.
 *
 * The other seam is gone. Every rung now excludes the accounts we operate
 * ourselves: the first three because `growth_activation_funnel` learned the
 * exclusion once the address list moved into `public.internal_accounts` (see
 * the 20260907 canonical-signup-count migration), the rest because they were
 * already filtered in Node. The ladder and the headline tile no longer differ
 * by a mystery ten.
 */
export function milestoneSteps(
  funnel: { stage: string; workspaces: number }[],
  retention: { returning: number; oneAndDone: number | null },
  checkout: CheckoutFunnel | null,
  mrr: RevenueSummary | null,
  /**
   * The window `returning` was counted over. A parameter rather than the kiosk
   * constant since /admin/growth reads the same ladder under a switchable 7,
   * 28 or 90 day window, and a note that said "last 28d" beside a 7 day count
   * would be the one line on the panel that is simply false.
   */
  windowDays: number = KIOSK_WINDOW_DAYS,
) {
  const { returning, oneAndDone } = retention;
  const paid = checkout?.checkoutCompleted ?? 0;
  const stillPaying = mrr?.payingCustomers ?? 0;
  return [
    // "Created a workspace", not "Signed up", and the aside says "workspaces,
    // not people". Both now exclude our own accounts, so the only thing left
    // between this rung and the headline tile is the unit, and the unit is
    // load-bearing: someone who deleted their workspace still signed up, and
    // someone with two has not signed up twice. The headline is the number to
    // celebrate, this is the number to act on. Two numbers under the same word
    // four tiles apart is how a wall board lies without saying anything false,
    // which is why the difference is named on the tile rather than reconciled
    // away.
    { label: 'Created a workspace', value: stageOf(funnel, 'signup') },
    { label: 'Connected an inbox', value: stageOf(funnel, 'inbox_connected') },
    { label: 'Used their mailbox', value: stageOf(funnel, 'value_activation') },
    {
      label: 'Came back',
      value: returning,
      note: returning === 0
        ? 'nobody yet'
        : oneAndDone === null
          ? `2+ days, last ${windowDays}d`
          : `2+ days; ${oneAndDone} tried once and left`,
    },
    {
      label: 'Looked at the plans',
      value: checkout?.pricingViewed ?? 0,
      note: checkout ? 'signed in, ever' : 'unavailable',
    },
    {
      label: 'Started a checkout',
      value: checkout?.checkoutStarted ?? 0,
      note: !checkout
        ? 'unavailable'
        : checkout.abandoned > 0
          ? `${checkout.abandoned} left without paying`
          : 'none abandoned',
    },
    {
      label: 'Paid',
      value: paid,
      note: paid === 0
        ? 'the first one is still out there'
        // Ever-paid against still-paying: with the counts this small, one
        // cancellation is the whole retention story and hiding it behind a
        // single number would be the flattering choice.
        : stillPaying === paid ? 'all still paying' : `${stillPaying} still paying`,
    },
  ];
}

/**
 * The checkout ladder on its own, for the Money view.
 *
 * Shares no code with `milestoneSteps` because it deliberately starts later:
 * everything before "looked at the plans" is a product question and this panel
 * is about the four steps after somebody has started thinking about paying.
 */
export function checkoutSteps(funnel: CheckoutFunnel, mrr: RevenueSummary | null) {
  const stillPaying = mrr?.payingCustomers ?? 0;
  return [
    { label: 'Looked at the plans', value: funnel.pricingViewed, note: 'signed in, ever' },
    {
      label: 'Started a checkout',
      value: funnel.checkoutStarted,
      note: funnel.checkoutFailed > 0 ? `${funnel.checkoutFailed} could not start` : 'ever',
    },
    {
      label: 'Abandoned on Stripe',
      value: funnel.abandoned,
      // Reached is forced false: this rung is the LOSS, and the funnel paints a
      // reached rung in the accent colour, which would make the board's worst
      // number its most confident-looking one.
      reached: false,
      note: funnel.abandoned > 0 ? 'had already decided to pay' : 'nobody',
    },
    {
      label: 'Paid',
      value: funnel.checkoutCompleted,
      note: funnel.checkoutCompleted === 0
        ? 'the first one is still out there'
        : stillPaying === funnel.checkoutCompleted ? 'all still paying' : `${stillPaying} still paying`,
    },
    {
      label: 'Opened the billing portal',
      value: funnel.portalOpened,
      note: 'existing subscribers',
    },
  ];
}

/* ---------------------------------------------------------------- providers */

/** Provider ids as a person would say them. */
const PROVIDER_LABELS: Record<string, string> = {
  gmail: 'Gmail',
  google: 'Gmail',
  outlook: 'Outlook',
  microsoft: 'Outlook',
  imap: 'IMAP',
  fastmail: 'Fastmail',
  icloud: 'iCloud',
  yandex: 'Yandex',
};

export function prettyProvider(provider: string): string {
  const key = provider.toLowerCase();
  return PROVIDER_LABELS[key] ?? provider.charAt(0).toUpperCase() + provider.slice(1);
}

/**
 * Acquisition channel ids as a person would say them.
 *
 * The table covers the ids worth renaming; everything else falls through to
 * `humanise`, which is what turns a raw `organic_google` into "Organic google"
 * rather than printing the underscore on a wall. Attribution ids are written by
 * whatever set the first-touch cookie, so the fallback matters more here than
 * it does for providers: the list of sources is open-ended by design.
 *
 * `unattributed` is renamed rather than dropped. It is a gap in our own
 * measurement, not a channel, and it has to stay visible because the rows must
 * sum to the signup count or they will eventually be read as if they did.
 */
const CHANNEL_LABELS: Record<string, string> = {
  unattributed: 'Unknown',
  direct: 'Direct',
  other: 'Other',
  organic: 'Search',
  organic_google: 'Google',
  organic_bing: 'Bing',
  organic_duckduckgo: 'DuckDuckGo',
  google_ads: 'Google Ads',
  reddit: 'Reddit',
  // A friend's /r/<code> link (the referral program, 2026-10-25).
  referral: 'Friend referral',
  hn: 'Hacker News',
  hackernews: 'Hacker News',
  hacker_news: 'Hacker News',
  github: 'GitHub',
  x: 'X',
  twitter: 'X',
  x_twitter: 'X',
  linkedin: 'LinkedIn',
  producthunt: 'Product Hunt',
  // The AI clients and MCP directories the allowlist gained on 2026-09-15.
  // Every one of these would otherwise be humanised into something a person
  // would not recognise on a wall: `Lobehub`, `Pulsemcp`, `Mcp so`, `Mcpservers`.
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
  // Listings told apart by their utm_source since 2026-10-19.
  npm: 'npm',
  mcp_registry: 'MCP Registry',
  docker: 'Docker MCP Catalog',
  github_punkpeye: 'awesome-mcp-servers (punkpeye)',
  github_tensorblock: 'awesome-mcp-servers (TensorBlock)',
  github_bestof: 'best-of-mcp-servers',
  claude_directory: 'Claude Directory',
  chatgpt_directory: 'ChatGPT app directory',
  cursor_directory: 'Cursor Directory',
  // Since 2026-10-22: two assistants that used to hide under Google and Other,
  // and connector installs that used to be Direct.
  gemini: 'Gemini',
  copilot: 'Copilot',
  connector_claude: 'Claude connector',
  connector_chatgpt: 'ChatGPT connector',
  connector_cursor: 'Cursor connector',
  connector_vscode: 'VS Code connector',
  connector_other: 'Other MCP client',
  // Since 2026-12-26: Chinese search engines, communities and AI apps, and the
  // last assistants without a name of their own. All of these used to be Other.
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
};

export function prettyChannel(source: string): string {
  const key = source.toLowerCase();
  return CHANNEL_LABELS[key] ?? humanise(source);
}

/** `organic_google` becomes `Organic google`. Nothing cleverer: title-casing
 *  every word turns `mcp` into `Mcp`, which reads worse than leaving it. */
function humanise(value: string): string {
  const spaced = value.replace(/[_-]+/g, ' ').trim();
  if (!spaced) return 'Unknown';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * The tone of the Recurring revenue tile: THE DIRECTION, not the worst
 * subscriber.
 *
 * It used to go red on any failing card and amber on any scheduled cancel. At
 * eighty-odd subscribers one of each is nearly always in flight (Stripe retries
 * a card for weeks), so the headline money tile sat red in weeks MRR grew. It
 * now answers "is MRR up or down in this window": green when net new MRR is
 * zero or positive, amber when it fell. Failing and leaving still surface, by
 * count in the tile's aside and by amount in the Money at risk tile, which
 * owns that question. Never red: a fall is a reason to look, not an outage.
 */
export function revenueTone(mrr: Pick<RevenueSummary, 'mrrMinor' | 'netNewMrrMinor'>): 'good' | 'warn' | 'goal' {
  if (mrr.mrrMinor <= 0) return 'goal';
  return mrr.netNewMrrMinor < 0 ? 'warn' : 'good';
}
