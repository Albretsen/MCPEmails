/**
 * Cached data access for the internal /admin/growth page.
 *
 * The page it replaces pulled roughly 104k raw `activity_log` rows through 104
 * sequential PostgREST pages and aggregated them in Node on every single
 * request, with `force-dynamic` so none of it was ever reused. Two operators
 * opening the page at once did the whole thing twice. This module moves the
 * aggregation into SQL (see `supabase/migrations/*_growth_analytics_rpcs.sql`)
 * and caches the tens of rows that come back, so a page load costs a handful of
 * cheap RPCs and usually zero database work at all.
 *
 * Two rules shape everything here.
 *
 * 1. NOTHING THROWS. The page renders each section in its own Suspense
 *    boundary, and a single broken RPC (a migration not yet applied, a renamed
 *    column) must degrade that one section rather than blank the whole page.
 *    Every fetcher returns a `GrowthResult`, and the error string is the raw
 *    Supabase message because this page is operator-only and a vague "something
 *    went wrong" would just cost someone a debugging session.
 *
 * 2. EVERY READ IS CACHED under a section tag plus the shared `growth` tag, so
 *    the page's Refresh button can drop the lot with one `revalidateTag`.
 *
 * Row shapes live in growth-types.ts, which is the binding contract between the
 * migration, this module and the page. Generated `database.types.ts` DOES cover
 * functions and views (it is regenerated from the live schema, see the root
 * `npm run gen:types`), so the RPC names and the billing view are checked
 * against the schema here; only the RPC argument objects are not, because one
 * helper dispatches every growth function.
 */

import { cache } from 'react';
import { revalidateTag, unstable_cache } from 'next/cache';
import { after } from 'next/server';
import { freshnessWindow, trackGrowthLoad } from '@/lib/analytics/growth-refresh';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { createGate } from '@/lib/analytics/rpc-gate';
import type { Database } from '@/types/database.types';
import type {
  GmailCapSummaryRow,
  GmailGrantMonthRow,
  GrowthActivationFunnelRow,
  GrowthCohortCellRow,
  GrowthDailyRow,
  GrowthEngagementBandRow,
  GrowthErrorRow,
  GrowthLifecycleRow,
  GrowthOAuthAbandonmentRow,
  GrowthProviderFunnelRow,
  GrowthRetentionPointRow,
  GrowthActiveWorkspaceRow,
  GrowthRevenueRow,
  GrowthProviderMixRow,
  GrowthClientMixRow,
  GrowthUtilizationBandRow,
  GrowthUsageVolumeRow,
  GrowthUpgradePressureRow,
  GrowthInboxBandRow,
  GrowthChannelRow,
  GrowthHeardAboutRow,
  GrowthPeopleCountsRow,
  GrowthSignupPaceRow,
  GrowthUserSignupDayRow,
  GrowthUsageCapOverviewRow,
  GrowthUsageCapWorkspaceRow,
  GrowthMailRelayHostRow,
  GrowthMailRelayDayRow,
  GrowthDraftCardStatsRow,
  GrowthDraftCardDayRow,
  GrowthDraftCardReachRow,
  GrowthOnboardingArmRow,
  GrowthOnboardingDayRow,
  GrowthInboxSettingsDayRow,
  GrowthMobileUsage,
  GrowthInboxSettingsBreakdownRow,
  GrowthOnboardingStepRow,
} from '@/lib/analytics/growth-types';
import { PLANS, resolvePlanLimits } from '@/lib/stripe/plans';
import { internalAccountMatchers } from '@/lib/analytics/internal-accounts';
import { MOBILE_RELEASED_AT } from '@/lib/analytics/mobile-usage';
import type { SignupTrendRow } from '@/lib/analytics/signup-trend';
import type { OnboardingExperimentRow } from '@/lib/analytics/onboarding-test';

// The cap projection is implemented next to the other pure helpers so it can be
// unit tested without dragging in the Supabase client, and re-exported here
// because this is where callers look for it.
export { gmailCapProjection, type GmailCapProjection } from './growth-metrics.ts';

/** Invalidating this one tag refreshes every section of the page. */
export const GROWTH_TAG = 'growth';

/** One tag per logical section, so a targeted refresh stays possible. */
export const GROWTH_TAGS = {
  daily: 'growth:daily',
  retention: 'growth:retention',
  funnel: 'growth:funnel',
  gmail: 'growth:gmail',
  errors: 'growth:errors',
  inventory: 'growth:inventory',
  accounts: 'growth:accounts',
  revenue: 'growth:revenue',
  usageCap: 'growth:usage-cap',
  relay: 'growth:relay',
  draftCard: 'growth:draft-card',
  onboarding: 'growth:onboarding',
  inboxSettings: 'growth:inbox-settings',
  mobile: 'growth:mobile',
} as const;

/**
 * Ten minutes. Growth numbers move in days, and the operator has a Refresh
 * button for the rare case where they need to see a change immediately.
 *
 * The events the owner actually watches for do not wait out this timer: a
 * Stripe webhook and a signup both mark the whole tag stale (see
 * expireGrowthCache), so the next kiosk tick or page load starts a background
 * read and the one after shows it.
 */
export const GROWTH_REVALIDATE_SECONDS = 600;

/**
 * Scopes every cache key to the code that builds the payloads.
 *
 * The data cache behind `unstable_cache` persists ACROSS deployments, and the
 * key is only the wrapper's source text plus `keyParts`, neither of which
 * changes when a payload type gains a field. So a deploy that adds, say,
 * churn fields to RevenueSummary kept rendering the previous build's payload
 * (the new fields read "—") until the entry happened to expire (2026-09-23).
 *
 * Until 2026-10-28 this was the deployment id, which fixed that but also
 * emptied the cache on every deploy, dozens a day, and a cold board was when
 * its sections hit the 8 s statement timeout. GROWTH_CACHE_GENERATION is a
 * hash of src/lib/analytics and the plan table, computed in next.config.js,
 * so only a deploy that changes those starts cold.
 */
const CACHE_GENERATION = process.env.GROWTH_CACHE_GENERATION || 'local';

/**
 * Either the rows or the reason there are none, never an exception.
 * `fetchedAt` is captured inside the cache, so it reports when the data was
 * actually read rather than when this render happened to look at it.
 */
export type GrowthResult<T> =
  | { ok: true; data: T; fetchedAt: string }
  | { ok: false; error: string; fetchedAt: string };

/** Longest window any RPC will be asked for. Guards a typo, not an attacker. */
const MAX_DAYS = 400;
const MAX_WEEKS = 104;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

const clampDays = (days: number) => clampInt(days, 1, MAX_DAYS);
const clampWeeks = (weeks: number) => clampInt(weeks, 1, MAX_WEEKS);

/**
 * Run one cached read.
 *
 * `keyParts` must identify the call completely, ARGUMENTS INCLUDED.
 * `unstable_cache` builds its key from the callback's source text plus
 * keyParts, and the wrapper below has identical source text for every caller,
 * so two calls that differ only in a captured `p_days` would otherwise collide
 * on one cache entry and silently serve each other's rows.
 */
export async function cachedSection<T>(
  keyParts: string[],
  tag: string,
  load: () => Promise<T>,
): Promise<GrowthResult<T>> {
  try {
    const cached = unstable_cache(
      async () => ({
        payload: await trackGrowthLoad(keyParts[0], load, after),
        fetchedAt: new Date().toISOString(),
      }),
      ['growth', CACHE_GENERATION, freshnessWindow(Date.now(), GROWTH_REVALIDATE_SECONDS), ...keyParts],
      { revalidate: GROWTH_REVALIDATE_SECONDS, tags: [GROWTH_TAG, tag] },
    );
    const { payload, fetchedAt } = await cached();
    return { ok: true, data: payload, fetchedAt };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error('[growth]', 'cached read failed', { key: keyParts.join(':'), error });
    return { ok: false, error, fetchedAt: new Date().toISOString() };
  }
}

/**
 * RPC arguments: numbers, the plan-cap map passed to the bands function, the
 * internal-account lists passed to the retention curve, and the draft card's
 * release timestamp.
 */
type RpcArgs = Record<string, number | string | string[] | Record<string, number>>;

/** Every RPC the generated schema knows about. A typo is a compile error. */
type RpcName = keyof Database['public']['Functions'];

/**
 * How many growth RPCs may run at once per function instance. A cold board
 * starts ~36 together; all at once they starved the database's 2 cores and hit
 * the 8 s statement timeout (see rpc-gate.ts). Four keeps both cores busy
 * without queueing inside Postgres.
 */
const GROWTH_RPC_CONCURRENCY = 4;
const rpcGate = createGate(GROWTH_RPC_CONCURRENCY);

async function callRpc<T>(fn: RpcName, args: RpcArgs): Promise<T[]> {
  const service = createServiceRoleClient();
  // The NAME is checked against the schema; the ARGUMENTS cannot be, because
  // this helper dispatches ~45 different functions through one signature and
  // PostgrestClient.rpc wants the arg type of one named function.
  const { data, error } = await rpcGate(() => service.rpc(fn, args as never));
  if (error) throw new Error(error.message);
  // A `RETURNS TABLE` function comes back as an array. Tolerate a scalar/record
  // shape too, so a harmless change on the SQL side cannot blank a section.
  if (data === null || data === undefined) return [];
  return (Array.isArray(data) ? data : [data]) as T[];
}

// unstable_cache persists settled results. Coalesce concurrent cold reads as
// well, using primitive arguments so equivalent objects share a React cache key.
const cachedRpc = cache((fn: RpcName, tag: string, serialized: string) =>
  cachedSection([fn, serialized], tag, () => callRpc<unknown>(fn, JSON.parse(serialized))));

function rpcRows<T>(
  fn: RpcName,
  tag: string,
  args: RpcArgs = {},
): Promise<GrowthResult<T[]>> {
  return cachedRpc(fn, tag, JSON.stringify(args)) as Promise<GrowthResult<T[]>>;
}

/** For the RPCs that are defined to return exactly one summary row. */
async function rpcSingleRow<T>(fn: RpcName, tag: string, args: RpcArgs = {}): Promise<GrowthResult<T>> {
  const result = await rpcRows<T>(fn, tag, args);
  if (!result.ok) return result;
  const row = result.data[0];
  if (!row) {
    // These are pure aggregates, so no rows means the function is not behaving
    // as the contract describes. Surfacing that beats rendering zeroes.
    const error = `${fn}() returned no rows.`;
    console.error('[growth]', error);
    return { ok: false, error, fetchedAt: result.fetchedAt };
  }
  return { ok: true, data: row, fetchedAt: result.fetchedAt };
}

/** Per-day product metrics for the last `days` UTC days. */
export async function fetchDailyMetrics(days: number): Promise<GrowthResult<GrowthDailyRow[]>> {
  return rpcRows<GrowthDailyRow>('growth_daily_metrics', GROWTH_TAGS.daily, { p_days: clampDays(days) });
}

/** Engagement distribution (active days, sessions) over a rolling window. */
export async function fetchEngagementBands(days: number): Promise<GrowthResult<GrowthEngagementBandRow[]>> {
  return rpcRows<GrowthEngagementBandRow>('growth_engagement_bands', GROWTH_TAGS.retention, { p_days: clampDays(days) });
}

/**
 * Weeks-since-value-activation retention curve, EXTERNAL accounts only.
 *
 * The internal list has to cross into SQL because this RPC returns aggregates
 * rather than rows, so there is nothing left to filter on the way back. It
 * matters more here than anywhere else on the page: our synthetic monitor calls
 * the product every five minutes, so including it made the curve rise in its
 * tail (23 -> 25 -> 40 -> 50%) when no external workspace has ever returned in
 * week 8 or later.
 */
export async function fetchRetentionCurve(weeks: number): Promise<GrowthResult<GrowthRetentionPointRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthRetentionPointRow>('growth_retention_curve', GROWTH_TAGS.retention, {
    p_weeks: clampWeeks(weeks),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/** Signup-cohort retention heatmap cells. */
export async function fetchCohortRetention(weeks: number): Promise<GrowthResult<GrowthCohortCellRow[]>> {
  return rpcRows<GrowthCohortCellRow>('growth_cohort_retention', GROWTH_TAGS.retention, { p_weeks: clampWeeks(weeks) });
}

/** Blunt lifecycle counts (activated, one-and-done, at risk, active). */
export async function fetchLifecycleCounts(): Promise<GrowthResult<GrowthLifecycleRow>> {
  return rpcSingleRow<GrowthLifecycleRow>('growth_lifecycle_counts', GROWTH_TAGS.retention);
}

/** Signup to value-activation funnel, in stage order. */
export async function fetchActivationFunnel(days: number): Promise<GrowthResult<GrowthActivationFunnelRow[]>> {
  return rpcRows<GrowthActivationFunnelRow>('growth_activation_funnel', GROWTH_TAGS.funnel, { p_days: clampDays(days) });
}

/** Per-provider inbox connection funnel with the top failure category. */
export async function fetchProviderFunnel(days: number): Promise<GrowthResult<GrowthProviderFunnelRow[]>> {
  return rpcRows<GrowthProviderFunnelRow>('growth_provider_funnel', GROWTH_TAGS.funnel, { p_days: clampDays(days) });
}

/**
 * Consent screens that were opened and never came back. Surviving `oauth_states`
 * rows are the only trace this leak leaves, which is why it is measured apart
 * from the provider funnel.
 */
export async function fetchOAuthAbandonment(): Promise<GrowthResult<GrowthOAuthAbandonmentRow[]>> {
  return rpcRows<GrowthOAuthAbandonmentRow>('growth_oauth_abandonment', GROWTH_TAGS.funnel);
}

/** Counters behind Google's 100 user cap on the unverified OAuth client. */
export async function fetchGmailCapSummary(): Promise<GrowthResult<GmailCapSummaryRow>> {
  return rpcSingleRow<GmailCapSummaryRow>('gmail_oauth_cap_summary', GROWTH_TAGS.gmail);
}

/** Monthly Gmail grant series, new and cumulative. */
export async function fetchGmailGrantSeries(): Promise<GrowthResult<GmailGrantMonthRow[]>> {
  return rpcRows<GmailGrantMonthRow>('gmail_oauth_grant_series', GROWTH_TAGS.gmail);
}

/** Top failing tools over the window. */
export async function fetchErrorBreakdown(days: number): Promise<GrowthResult<GrowthErrorRow[]>> {
  return rpcRows<GrowthErrorRow>('growth_error_breakdown', GROWTH_TAGS.errors, { p_days: clampDays(days) });
}

/**
 * The roster of workspaces that actually used the product in the window.
 *
 * Cached under its own tag rather than the shared inventory one: this is the
 * only fetcher on the page that returns account identity, and keeping it
 * separable makes it easy to see, and to revoke, who reads it.
 */
export async function fetchActiveWorkspaces(days: number): Promise<GrowthResult<GrowthActiveWorkspaceRow[]>> {
  return rpcRows<GrowthActiveWorkspaceRow>('growth_active_workspaces', GROWTH_TAGS.accounts, { p_days: clampDays(days) });
}

/**
 * Paying versus comped versus free, with comps and our own accounts kept out
 * of the revenue number.
 *
 * The internal list crosses into SQL for the same reason it does in the
 * retention curve: this RPC returns aggregates, so there is nothing left to
 * filter on the way back. Without it the headline paying figure counted our
 * own 100%-off test account as a customer, which is the one number on this
 * page nobody should have to second-guess.
 */
export async function fetchRevenueCounts(): Promise<GrowthResult<GrowthRevenueRow>> {
  const internal = internalAccountMatchers();
  return rpcSingleRow<GrowthRevenueRow>('growth_revenue_counts', GROWTH_TAGS.funnel, {
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/** Active inboxes by provider, with app-password connections named by service. */
export async function fetchProviderMix(): Promise<GrowthResult<GrowthProviderMixRow[]>> {
  return rpcRows<GrowthProviderMixRow>('growth_provider_mix', GROWTH_TAGS.inventory);
}

/** Workspaces by the MCP client seen on their first successful tool call. */
export async function fetchClientMix(): Promise<GrowthResult<GrowthClientMixRow[]>> {
  return rpcRows<GrowthClientMixRow>('growth_client_mix', GROWTH_TAGS.inventory);
}

/**
 * The ceilings the bands are measured against, taken from the canonical plan
 * table the edge function enforces from, so raising a ceiling moves the chart
 * with it.
 *
 * Since the 2026-08-19 repricing these are abuse ceilings rather than sold
 * allowances, which changes how to READ this panel: a workspace at 60% of its
 * ceiling is not a customer about to convert, it is a workspace worth looking
 * at for a runaway loop. Conversion pressure now lives in the inbox count.
 *
 * Infinity is sent as 0 rather than dropped: JSON has no infinity, an omitted
 * plan means "unknown plan id" to the RPC (which falls back to the free
 * ceiling), and those two cases must not collapse into each other. The RPC
 * reads a non-positive cap as unlimited.
 */
function actionCapsByPlan(): Record<string, number> {
  return Object.fromEntries(
    Object.keys(PLANS).map((planId) => {
      const cap = resolvePlanLimits(planId).maxMonthlyToolCalls;
      return [planId, Number.isFinite(cap) ? cap : 0];
    }),
  );
}

/**
 * Workspaces bucketed by share of their action allowance used.
 *
 * Deliberately takes no `days`: the allowance is granted per billing period, so
 * the RPC measures each workspace over its own current period. Dividing a
 * trailing 7 or 90 day window by a per-period cap, which is what this panel used
 * to do, produces a number that means nothing in either direction.
 */
export async function fetchUtilizationBands(): Promise<GrowthResult<GrowthUtilizationBandRow[]>> {
  return rpcRows<GrowthUtilizationBandRow>('growth_utilization_bands', GROWTH_TAGS.inventory, {
    p_caps: actionCapsByPlan(),
  });
}

/** Billable actions, cap rejections and estate size over the window. */
export async function fetchUsageVolume(days: number): Promise<GrowthResult<GrowthUsageVolumeRow>> {
  return rpcSingleRow<GrowthUsageVolumeRow>('growth_usage_volume', GROWTH_TAGS.inventory, {
    p_days: clampDays(days),
  });
}

/** One row per workspace from the `billing_funnel_by_workspace` view. */
export type BillingFunnelRow = {
  workspace_id: string;
  plan: string | null;
  paywall_hits: number;
  pricing_views: number;
  checkouts_started: number;
  checkouts_failed: number;
  checkouts_completed: number;
  abandoned_checkout: boolean;
  /** Expansion and contraction. Never counted as sales: see the view's header. */
  plan_upgrades: number;
  plan_downgrades: number;
  /** Confirmed plan changes Stripe threw on, or is holding unpaid. */
  plan_changes_unfinished: number;
};

/**
 * Billing funnel, read from the view rather than derived from activity: a
 * paywall hit, a pricing view and an abandoned checkout leave no trace in
 * `activity_log`. Reported all-time, not windowed, because the counts are small
 * enough that a 28 day window would usually show zeros and hide the real shape.
 */
export async function fetchBillingFunnel(): Promise<GrowthResult<BillingFunnelRow[]>> {
  return cachedSection<BillingFunnelRow[]>(['billing_funnel_by_workspace'], GROWTH_TAGS.funnel, async () => {
    const service = createServiceRoleClient();
    // One string literal, not a concatenation: PostgREST types the response by
    // parsing the select list at the type level, and a `+` widens it to
    // `string`, which collapses every row to GenericStringError.
    const { data, error } = await service
      .from('billing_funnel_by_workspace')
      .select(
        'workspace_id, plan, paywall_hits, pricing_views, checkouts_started, checkouts_failed, checkouts_completed, abandoned_checkout, plan_upgrades, plan_downgrades, plan_changes_unfinished',
      );
    if (error) throw new Error(error.message);
    return (data ?? []) as BillingFunnelRow[];
  });
}

/**
 * Called by the Refresh route handler (app/admin/growth/refresh/route.ts).
 *
 * Not a Server Action: it was one originally, bound directly to the page's
 * <form action={...}>, but Next's per-build action-ID lookup failed to
 * recognize it on every submission in production (verified live 2026-08-30 —
 * `UnrecognizedActionError`, reproducing on a freshly loaded page against a
 * stable, unchanged deployment, so it was not a deploy-skew race). This is the
 * only 'use server' function in the app, which points at that pairing rather
 * than anything about the revalidation call itself. A plain route handler
 * sidesteps the action manifest entirely: it is addressed by URL, not a
 * build-generated hash.
 *
 * `{ expire: 0 }` rather than a named profile such as 'max': the operator
 * pressed Refresh because they want to see the new numbers now, and an expiry
 * of zero is what makes Next treat the page as revalidated immediately instead
 * of serving one more stale render while it rebuilds in the background.
 *
 * Checked against the Next 16 docs (revalidateTag.md, updateTag.md) on
 * 2026-09-23: this two-argument form is the documented one for a route
 * handler, and `updateTag` is NOT an option here, it throws outside a Server
 * Action. Tags passed to `unstable_cache({ tags })` are invalidated by it the
 * same way as `fetch` tags.
 *
 * The log line is the only trace a press leaves: the route answers a 303 with
 * no body, and on 2026-09-23 a "Refresh did nothing" report turned out to be
 * seven page reloads and no POST at all, which took the logs to establish.
 */
export async function refreshGrowthData(): Promise<void> {
  expireGrowthCache('refresh', 'now');
}

/**
 * Invalidate every cached growth read, because something the board reports
 * on just happened: a Stripe event, a signup, or the Refresh button. Whole tag
 * rather than one section, because a purchase moves revenue, the funnel and
 * the people counts at once.
 *
 * 'stale' (events) keeps serving the cached rows while a background read
 * replaces them, so a signup never leaves the next visitor waiting on every
 * RPC at once. 'now' (the Refresh button) drops them, because the operator
 * asked to see the new numbers on this load.
 * Never throws: a failed expiry must not fail the webhook that called it.
 */
export function expireGrowthCache(reason: string, mode: 'stale' | 'now' = 'stale'): void {
  try {
    revalidateTag(GROWTH_TAG, mode === 'now' ? { expire: 0 } : 'max');
    console.info('[growth]', 'expired tag', { reason, mode, tag: GROWTH_TAG, generation: CACHE_GENERATION });
  } catch (err) {
    console.error('[growth]', 'expire failed', { reason, error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * The population the INBOX paywall can actually reach.
 *
 * Takes the free cap from the canonical plan table rather than writing it in
 * SQL, the same convention as `fetchUtilizationBands`, so a pricing change
 * moves this panel with it. `Infinity` is sent as 1 rather than dropped: the
 * free plan having an unlimited inbox allowance would mean there is no paywall
 * to measure, and a missing argument would silently fall back to the SQL
 * default instead of saying so.
 */
export async function fetchUpgradePressure(): Promise<GrowthResult<GrowthUpgradePressureRow>> {
  const cap = resolvePlanLimits('free').maxInboxes;
  return rpcSingleRow<GrowthUpgradePressureRow>('growth_upgrade_pressure', GROWTH_TAGS.inventory, {
    p_free_inbox_cap: Number.isFinite(cap) ? cap : 1,
  });
}

/** Live workspaces by inbox count, split by whether the cap can reach them. */
export async function fetchInboxDistribution(): Promise<GrowthResult<GrowthInboxBandRow[]>> {
  return rpcRows<GrowthInboxBandRow>('growth_inbox_distribution', GROWTH_TAGS.inventory);
}

/**
 * Signups by first-touch channel, and what each channel did next.
 *
 * Clamped to 90 days by the caller for the same reason every other windowed
 * read is: `activity_log` is purged at 90, so the `returned` column would be
 * divided into a decaying denominator beyond that.
 */
export async function fetchAcquisitionChannels(days: number): Promise<GrowthResult<GrowthChannelRow[]>> {
  return rpcRows<GrowthChannelRow>('growth_acquisition_channels', GROWTH_TAGS.funnel, {
    p_days: clampDays(days),
  });
}

/**
 * Self-reported "How did you hear about MCPEmails?" answers, all time: one row
 * per answer (and 'dismissed') with workspaces and paid. Internal owners are
 * excluded in SQL, like the people counts below.
 */
export async function fetchHeardAbout(): Promise<GrowthResult<GrowthHeardAboutRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthHeardAboutRow>('growth_heard_about', GROWTH_TAGS.funnel, {
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/**
 * Signed-up, active and activated USER counts, with the previous period beside
 * each so a trend needs no second call.
 *
 * WINDOW CEILING. `prev_active_users` reads `activity_log` across the window
 * BEFORE last, so a 28 day window reaches back 56. A pg_cron job deletes
 * activity_log past 90 days, so the window is clamped at 45 here rather than at
 * the shared 400: past that the previous-period figure would be computed
 * against a purged stretch and every trend on the board would read as a
 * miracle. The clamp is silent because no caller has a reason to ask for more;
 * if one ever does, it should ask for a different metric.
 *
 * The internal list crosses into SQL for the same reason it does in the
 * retention curve: the RPC returns aggregates, so there is nothing left to
 * filter on the way back.
 */
export async function fetchPeopleCounts(days: number): Promise<GrowthResult<GrowthPeopleCountsRow>> {
  const internal = internalAccountMatchers();
  return rpcSingleRow<GrowthPeopleCountsRow>('growth_people_counts', GROWTH_TAGS.daily, {
    p_days: clampInt(days, 1, PEOPLE_MAX_DAYS),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/**
 * Daily external signups, first activations and the all-time running total.
 *
 * Not subject to the 90 day `activity_log` purge (both columns come from
 * `users.created_at` and the durable `onboarding_value_activated_at`), so this
 * one is allowed the full `MAX_DAYS`.
 */
export async function fetchUserSignupDays(days: number): Promise<GrowthResult<GrowthUserSignupDayRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthUserSignupDayRow>('growth_user_signup_days', GROWTH_TAGS.daily, {
    p_days: clampDays(days),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/**
 * Daily external signups with an intraday split, for projecting today.
 *
 * Cached like everything else here, which is safe because each result carries
 * its own `as_of`: the projection reads the time of day from the row, not from
 * the clock at render, so a ten minute old cache entry is still self-consistent.
 */
export async function fetchSignupPace(days: number): Promise<GrowthResult<GrowthSignupPaceRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthSignupPaceRow>('growth_signup_pace', GROWTH_TAGS.daily, {
    p_days: clampInt(days, 1, 120),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/**
 * New workspaces per Mon-Sun UTC week, soft-deleted included, current week
 * last, each with its count at the same offset into the week as now. Feeds
 * the signup trend tile; see signup-trend.ts for the verdict.
 */
export async function fetchSignupTrend(weeks: number): Promise<GrowthResult<SignupTrendRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<SignupTrendRow>('growth_signup_trend', GROWTH_TAGS.daily, {
    p_weeks: clampInt(weeks, 1, 52),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/** See fetchPeopleCounts: half the 90 day purge horizon, because it looks back twice. */
const PEOPLE_MAX_DAYS = 45;

/**
 * The Free action allowance, as one row of counts for the "Usage cap" band.
 *
 * The state counts ignore `days` (they are a snapshot of each workspace's own
 * current period, the same reason `fetchUtilizationBands` takes no window);
 * refusals, emails, the funnel and the pauses are over the window. The
 * retention pair reads `activity_log`, so the window is clamped at 90 like
 * every other read of that table.
 *
 * The internal list crosses into SQL for the same reason it does everywhere
 * else on this page: the RPC returns aggregates, and our own monitor would
 * otherwise be the first workspace to reach the wall.
 */
export async function fetchUsageCapOverview(days: number): Promise<GrowthResult<GrowthUsageCapOverviewRow>> {
  const internal = internalAccountMatchers();
  return rpcSingleRow<GrowthUsageCapOverviewRow>('growth_usage_cap_overview', GROWTH_TAGS.usageCap, {
    p_window_days: clampInt(days, 1, 90),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/**
 * The Free workspaces at or past half their allowance, most used first.
 *
 * NAMES PEOPLE, like `fetchActiveWorkspaces`, and is cached under its own tag
 * for the same reason: so who reads it stays easy to see and to revoke. The
 * board band uses the domain column at most; the wall kiosk must never call
 * this.
 */
export async function fetchUsageCapWorkspaces(): Promise<GrowthResult<GrowthUsageCapWorkspaceRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthUsageCapWorkspaceRow>('growth_usage_cap_workspaces', GROWTH_TAGS.usageCap, {
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/**
 * Every host the mail relay carried connections for over the window, and every
 * host the relay registry has learned. See supabase/migrations/*_mail_relay_registry.sql.
 */
export async function fetchMailRelayHosts(days: number): Promise<GrowthResult<GrowthMailRelayHostRow[]>> {
  return rpcRows<GrowthMailRelayHostRow>('growth_mail_relay_hosts', GROWTH_TAGS.relay, { p_days: clampDays(days) });
}

/** Relayed connections per day over the window, by outcome. */
export async function fetchMailRelayDaily(days: number): Promise<GrowthResult<GrowthMailRelayDayRow[]>> {
  return rpcRows<GrowthMailRelayDayRow>('growth_mail_relay_daily', GROWTH_TAGS.relay, { p_days: clampDays(days) });
}

/**
 * The draft card band: drafts and what became of them, per client family,
 * before and after the release. `releaseAt` null means not released yet, and
 * only the 'before' rows (the last `days` days) come back.
 */
export async function fetchDraftCardStats(
  days: number,
  releaseAt: string | null,
): Promise<GrowthResult<GrowthDraftCardStatsRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthDraftCardStatsRow>('growth_draft_card_stats', GROWTH_TAGS.draftCard, {
    p_days: clampDays(days),
    ...(releaseAt ? { p_release_at: releaseAt } : {}),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

export async function fetchDraftCardDaily(days: number): Promise<GrowthResult<GrowthDraftCardDayRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthDraftCardDayRow>('growth_draft_card_daily', GROWTH_TAGS.draftCard, {
    p_days: clampDays(days),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

export async function fetchDraftCardReach(): Promise<GrowthResult<GrowthDraftCardReachRow>> {
  const internal = internalAccountMatchers();
  return rpcSingleRow<GrowthDraftCardReachRow>('growth_draft_card_reach', GROWTH_TAGS.draftCard, {
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/* The onboarding test (onb_flow x onb_convert): enrolled customer workspaces only. */

export async function fetchOnboardingArms(): Promise<GrowthResult<GrowthOnboardingArmRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthOnboardingArmRow>('growth_onboarding_arms', GROWTH_TAGS.onboarding, {
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

export async function fetchOnboardingSteps(): Promise<GrowthResult<GrowthOnboardingStepRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthOnboardingStepRow>('growth_onboarding_steps', GROWTH_TAGS.onboarding, {
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

export async function fetchOnboardingDaily(days: number): Promise<GrowthResult<GrowthOnboardingDayRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthOnboardingDayRow>('growth_onboarding_daily', GROWTH_TAGS.onboarding, {
    p_days: clampDays(days),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/** The two experiment rows, for the band's release state. */
export async function fetchOnboardingExperiments(): Promise<GrowthResult<OnboardingExperimentRow[]>> {
  return cachedSection<OnboardingExperimentRow[]>(['onboarding-experiments'], GROWTH_TAGS.onboarding, async () => {
    const { data, error } = await createServiceRoleClient()
      .from('experiments')
      .select('key, status, started_at, concluded_at, winner_variant_id')
      .in('key', ['onb_flow', 'onb_convert']);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
}

/** Inbox settings panel release health, one row per UTC day. */
export async function fetchInboxSettingsDaily(days: number): Promise<GrowthResult<GrowthInboxSettingsDayRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthInboxSettingsDayRow>('growth_inbox_settings_daily', GROWTH_TAGS.inboxSettings, {
    p_days: clampDays(days),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/** Inbox settings panel events by (event, setting, outcome) over the window. */
export async function fetchInboxSettingsBreakdown(days: number): Promise<GrowthResult<GrowthInboxSettingsBreakdownRow[]>> {
  const internal = internalAccountMatchers();
  return rpcRows<GrowthInboxSettingsBreakdownRow>('growth_inbox_settings_breakdown', GROWTH_TAGS.inboxSettings, {
    p_days: clampDays(days),
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

/** Customers signed in to the iPhone or Android app since its public release. */
export async function fetchMobileUsage(days: number): Promise<GrowthResult<GrowthMobileUsage>> {
  const internal = internalAccountMatchers();
  return rpcSingleRow<GrowthMobileUsage>('growth_mobile_usage', GROWTH_TAGS.mobile, {
    p_days: clampDays(days),
    p_since: MOBILE_RELEASED_AT,
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}

export function fetchConnectRelease() {
  const internal = internalAccountMatchers();
  type Row = Database['public']['Functions']['growth_connect_release']['Returns'][number];
  return rpcRows<Row>('growth_connect_release', GROWTH_TAGS.funnel, {
    p_internal_emails: internal.emails,
    p_internal_domains: internal.domains,
  });
}
