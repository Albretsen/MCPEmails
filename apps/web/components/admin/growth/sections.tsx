/**
 * The data half of /admin/growth: one async Server Component per Suspense
 * boundary, each fetching and handing plain data to synchronous tiles.
 *
 * ONE BOUNDARY PER BAND, not one per tile and not one for the page. Per tile
 * would have the board assemble itself in thirty visible steps; one for the
 * page would hold everything behind the slowest Stripe call. Per band means
 * the shell paints at once and each band lands whole, which is also the only
 * granularity at which a half-arrived row can never show a ratio computed from
 * one loaded half and one missing one.
 *
 * A boundary renders SEVERAL grid children. React's Suspense emits no DOM
 * element of its own, so the cells below stay direct children of the grid and
 * keep their column spans; the fallbacks in page.tsx mirror the same spans so
 * the layout does not jump when a band resolves.
 *
 * NOTHING HERE THROWS, because nothing underneath it does: every fetcher
 * returns a GrowthResult, and a failure becomes a visibly dead tile rather
 * than a missing one. A hole in a grid reads as a zero.
 *
 * WHY THE TILES ARE THE KIOSK'S TILES. This page and the wall board answer the
 * same questions from the same RPCs, and until 2026-09-07 they did it in two
 * unrelated visual languages, one of which was described by the person who
 * reads both as "impossibly hard to use, boring, and ugly". They now share
 * `components/admin/kiosk/primitives` outright, and the two funnels share their
 * arithmetic through `kiosk/shared`, so a rung cannot mean one thing on the
 * wall and another on the laptop. What this page adds is what a wall display
 * has no room or no right to carry: the money panel, the computed to-do list,
 * the milestone track, the channel-quality bars, the cohort grid and the two
 * tables that name accounts.
 */

import {
  fetchAcquisitionChannels,
  fetchActivationFunnel,
  fetchActiveWorkspaces,
  fetchCohortRetention,
  fetchDailyMetrics,
  fetchEngagementBands,
  fetchErrorBreakdown,
  fetchGmailCapSummary,
  fetchInboxDistribution,
  fetchLifecycleCounts,
  fetchPeopleCounts,
  fetchProviderFunnel,
  fetchProviderMix,
  fetchRetentionCurve,
  fetchUpgradePressure,
  fetchUsageCapOverview,
  fetchUsageCapWorkspaces,
  fetchUserSignupDays,
  fetchMailRelayDaily,
  fetchMailRelayHosts,
  fetchSignupTrend,
  fetchDraftCardReach,
  fetchHeardAbout,
  fetchDraftCardStats,
  fetchOnboardingArms,
  fetchOnboardingDaily,
  fetchInboxSettingsDaily,
  fetchInboxSettingsBreakdown,
  fetchOnboardingExperiments,
  fetchOnboardingSteps,
  gmailCapProjection,
  type GrowthResult,
} from '@/lib/analytics/growth-queries';
import {
  closestToTheWall,
  normaliseUsageCapOverview,
  usageCapFunnelSteps,
  usageCapRetentionPair,
  usageCapStateTiles,
  usageCapTone,
} from '@/lib/analytics/usage-cap';
import {
  fetchCashCollected,
  fetchCheckoutFunnel,
  fetchRecurringRevenue,
  fetchSignupConversion,
  valuationMultiple,
} from '@/lib/analytics/kiosk-revenue';
import { fetchRevenueDetail } from '@/lib/analytics/operator-revenue';
import { fetchPassSummary, passSummaryLine } from '@/lib/analytics/pass-summary';
import { fetchRecentIncidents, fetchSystemHealth } from '@/lib/analytics/kiosk-health';
import { fetchStoredUnlocks, datedMilestoneReport } from '@/lib/analytics/growth-milestone-store';
import { agoLabel, formatDayKey, recordDay, streak } from '@/lib/analytics/growth-records';
import { valuationFromArr } from '@/lib/analytics/revenue-math';
import { GMAIL_OAUTH_USER_CAP } from '@/lib/analytics/growth-types';
import {
  BarSeries,
  CohortHeatmap,
  LineChart,
  NO_DATA,
  formatCount,
  formatMoney,
  formatPercent,
  ratio,
} from '../charts';
import {
  BarList,
  BigNumber,
  EventList,
  FunnelSteps,
  Gauge,
  GroupedColumns,
  Tile,
  TileError,
} from '../kiosk/primitives';
import {
  attemptRate,
  CHART_WEEKS,
  checkoutSteps,
  milestoneSteps,
  prettyChannel,
  prettyProvider,
  returningWorkspaces,
  signupWeeks,
  sum,
} from '../kiosk/shared';
import { CalendarHeat } from './CalendarHeat';
import { ChannelQuality, Rail, StatStrip, Verdict, type RailRow } from './board/panels';
import { Milestones } from './board/milestones';
import { Tables } from './Tables';
import { RelayHostTable, RelayHostsTile, RelayStatusTile, RelayWorkingTile } from './board/relay';
import { relayHealth } from '@/lib/analytics/mail-relay-health';
import { FETCH_WEEKS, signupTrend } from '@/lib/analytics/signup-trend';
import { SignupTrendTile } from './board/signup-trend';
import { HeardAboutTile } from './board/heard-about';
import { DraftCardTile } from './board/draft-card';
import { DRAFT_CARD_RELEASE_AT, releaseChecks, releaseVerdict } from '@/lib/analytics/draft-card';
import { OnboardingStepsTile, OnboardingTestTile } from './board/onboarding';
import {
  armTotals,
  onboardingChecks,
  onboardingVerdict,
  releaseState,
} from '@/lib/analytics/onboarding-test';
import { onboardingPublicEnrollment } from '@/lib/onboarding/variant';

/** Ninety is a ceiling, not a taste: activity_log is purged past 90 days. */
const DAILY_DAYS = 90;
/** The durable columns (users.created_at, onboarding_*_at) survive that purge. */
const DURABLE_DAYS = 400;
const RETENTION_WEEKS = 16;
const COHORT_WEEKS = 10;
/**
 * A full year of daily cells. Fifty-two columns is also what makes the grid
 * fill a seven column cell: at twenty-six it drew at its intrinsic width and
 * left two thirds of the tile empty.
 */
const HEAT_WEEKS = 52;

/** Channels worth a row. Below this the tail is noise at these volumes. */
const CHANNEL_ROWS = 7;

function unwrap<T>(result: GrowthResult<T>): T | { error: string } {
  return result.ok ? result.data : { error: result.error };
}

function orNull<T>(result: GrowthResult<T>): T | null {
  return result.ok ? result.data : null;
}

/**
 * A grid cell.
 *
 * FOUR SPANS ONLY, all of which divide twelve. The version this replaces also
 * offered 3, 5, 7 and 9, and that is most of what made the board "messy": no
 * two rows shared a rhythm and every row ended ragged. See admin-growth.css
 * for why every tile needs a wrapper at all.
 */
function Cell({ span, tall, children }: { span: 4 | 6 | 8 | 12; tall?: 2 | 3; children: React.ReactNode }) {
  return <div className={`gb-cell gb-w${span}${tall ? ` gb-h${tall}` : ''}`}>{children}</div>;
}


/* ================================================== the overview and rail */

/**
 * The top of the board: one card carrying the six numbers the business turns
 * on and the chart that explains them, and one narrow card carrying the money
 * movements and the records.
 *
 * WHAT THIS REPLACED, 2026-09-07. A 76px MRR "hero" spanning twelve columns, a
 * row of four KPI tiles each with its own sparkline, a "Needs attention" panel
 * and a five-column Records tile. That was a full screen and a half before the
 * first band, it was the source of "everything looks far too large", and the
 * four KPI tiles implied their numbers had nothing to do with the chart three
 * rows below them. Plausible puts all of it in one card; so does this.
 *
 * THE STRIP IS SIX WIDE AND THAT IS THE BUDGET. A seventh metric means one of
 * these is not a headline, and the honest fix is to put it in a band below
 * rather than to squeeze the strip.
 */
export async function TopSection({ days }: { days: number }) {
  const [revenue, cash, checkout, lifecycle, health, incidents, people, signups, daily] = await Promise.all([
    fetchRecurringRevenue(days),
    fetchCashCollected(),
    fetchCheckoutFunnel(days),
    fetchLifecycleCounts(),
    fetchSystemHealth(),
    fetchRecentIncidents(6),
    fetchPeopleCounts(days),
    fetchUserSignupDays(DURABLE_DAYS),
    fetchDailyMetrics(DAILY_DAYS),
  ]);

  const mrr = orNull(revenue);
  const banked = orNull(cash);
  const life = orNull(lifecycle);
  const head = orNull(people);
  const signupRows = signups.ok ? signups.data : [];
  const dailyRows = daily.ok ? daily.data : [];
  const cumulative = signupRows[signupRows.length - 1]?.cumulative_users ?? 0;
  const weeks = signupWeeks(signupRows, CHART_WEEKS);

  const money = (minor: number) => formatMoney(minor, mrr?.currency ?? 'usd');
  const recentCalls = sum(dailyRows.slice(-days), 'calls');
  const priorCalls = sum(dailyRows.slice(-days * 2, -days), 'calls');
  const rate = attemptRate(sum(dailyRows, 'successes'), sum(dailyRows, 'calls'), sum(dailyRows, 'rate_limited'));

  const signupDays = signupRows.map((row) => ({ day: row.day, count: row.new_users }));
  const callDays = dailyRows.map((row) => ({ day: row.day, count: row.calls }));
  const signupStreak = streak(signupDays);
  const bestSignupDay = recordDay(signupDays);
  const busiestCallDay = recordDay(callDays);

  return (
    <>
      <Verdict level={health.level} headline={health.headline} reason={health.reason} />

      <Cell span={8} tall={3}>
        <Tile label="The business" aside={`last ${days} days · ${formatCount(incidents.filter((i) => i.status === 'open').length)} incidents open`}>
          <StatStrip
            stats={[
              {
                label: 'MRR',
                value: mrr ? money(mrr.mrrMinor) : NO_DATA,
                note: mrr ? `${money(mrr.arrMinor)} a year` : 'Stripe unavailable',
              },
              {
                label: 'Paying',
                value: mrr ? formatCount(mrr.payingCustomers) : NO_DATA,
                note: mrr && mrr.payingCustomers > 0 ? `${money(mrr.arpaMinor)} each` : 'nobody yet',
              },
              {
                label: 'Cash',
                value: banked ? money(banked.allTimeMinor) : NO_DATA,
                note: banked ? `${money(banked.last30Minor)} in 30d` : 'Stripe unavailable',
              },
              {
                label: 'Signed up',
                value: formatCount(cumulative),
                deltaPercent: head ? deltaPercent(head.new_users, head.prev_new_users) : null,
                note: head ? `${formatCount(head.new_users)} in ${days}d` : undefined,
              },
              {
                label: 'Active 7d',
                value: formatCount(life?.active_7d ?? 0),
                deltaPercent: head ? deltaPercent(head.active_users, head.prev_active_users) : null,
                note: life ? `${formatCount(life.active_28d)} in 28d` : undefined,
              },
              {
                label: 'Tool calls',
                value: formatCount(recentCalls),
                deltaPercent: deltaPercent(recentCalls, priorCalls),
                note: rate === null ? 'none attempted' : `${formatPercent(rate, 1)} succeeded`,
              },
            ]}
          />
          {weeks.length > 0 ? (
            <GroupedColumns
              buckets={weeks}
              series={[
                { name: 'Signed up', color: 'var(--cobalt-300)' },
                { name: 'Reached a mailbox', color: 'var(--mint-500)' },
              ]}
            />
          ) : (
            <p className="kiosk-empty">No signup week has any rows behind it.</p>
          )}
        </Tile>
      </Cell>

      {/* Baremetrics' rail. Movements are never netted into one figure: a net
          of zero cannot tell a quiet month from one sale cancelling one churn,
          and only one of those needs a reply. Zero rows still render, faded,
          because "nothing churned" and "we do not measure churn" must not look
          the same. */}
      <Cell span={4} tall={3}>
        <Tile label="Movements and records" aside={`${days}d`}>
          <Rail
            groups={[
              {
                title: 'Recurring revenue',
                rows: mrr
                  ? [
                      // One customer, one row: see disjointMovements. The
                      // cancellation rate tile below still counts every click.
                      move('new', mrr.movements.new.customers, 'New', mrr.movements.new.mrrMinor, money, 'good'),
                      move('churn', mrr.movements.stopped.customers, 'Billing stopped', -mrr.movements.stopped.mrrMinor, money, 'bad'),
                      move('leaving', mrr.movements.leaving.customers, 'Set to stop', mrr.movements.leaving.mrrMinor, money, 'warn'),
                      move('risk', mrr.movements.failing.customers, 'Card failing', mrr.movements.failing.mrrMinor, money, 'warn'),
                      {
                        key: 'valuation',
                        label: `Worth at ${valuationMultiple()}\u00d7 ARR`,
                        value: money(valuationFromArr(mrr.arrMinor, valuationMultiple()).valuationMinor),
                      },
                    ]
                  : [{ key: 'none', label: 'Stripe could not be read', value: NO_DATA }],
              },
              {
                title: 'Records',
                rows: [
                  {
                    key: 'best',
                    count: bestSignupDay ? formatCount(bestSignupDay.count) : NO_DATA,
                    label: 'Best signup day',
                    value: bestSignupDay ? (formatDayKey(bestSignupDay.day) ?? '') : '',
                  },
                  {
                    key: 'streak',
                    count: formatCount(signupStreak.current),
                    label: 'Signup streak, days',
                    value: `best ${formatCount(signupStreak.longest)}`,
                  },
                  {
                    key: 'busiest',
                    count: busiestCallDay ? formatCount(busiestCallDay.count) : NO_DATA,
                    label: 'Busiest call day',
                    value: busiestCallDay ? (formatDayKey(busiestCallDay.day) ?? '') : '',
                  },
                  {
                    key: 'sale',
                    label: 'Last sale',
                    value:
                      checkout.ok && checkout.data.lastCompletedAt
                        ? (agoLabel(checkout.data.lastCompletedAt) ?? NO_DATA)
                        : 'never',
                  },
                ],
              },
            ]}
          />
        </Tile>
      </Cell>
    </>
  );
}

/**
 * A conversion or churn rate to one decimal.
 *
 * `ratio` rounds to whole percent, which at our volumes reads 3.3% and 4.8% as
 * "3%" and "5%" and hides the difference that matters. Under ten in the
 * denominator it still falls back to counts, for the reason `ratio` gives.
 */
function rate(numerator: number, denominator: number): string {
  if (denominator > 0 && denominator < 10) return ratio(numerator, denominator);
  if (denominator <= 0) return NO_DATA;
  return formatPercent(numerator / denominator, 1);
}

/**
 * A per-month churn rate. Under ten subscriber-months one cancel swings it by
 * more than ten points, so it says so rather than printing a precise-looking
 * figure.
 */
function monthlyChurn(value: number | null, subscriberMonths: number): string {
  if (value == null) return NO_DATA;
  if (subscriberMonths < 10) return 'too few';
  return formatPercent(value, 1);
}

/** One MRR movement row. Churn is passed negative so it reads as a loss. */
function move(
  key: string,
  count: number,
  label: string,
  minor: number,
  money: (minor: number) => string,
  tone: RailRow['tone'],
): RailRow {
  return {
    key,
    count: formatCount(count),
    label,
    value: money(minor),
    tone: minor === 0 ? undefined : tone,
    zero: minor === 0,
  };
}

/**
 * Percentage change, or null.
 *
 * A previous period of zero means no honest comparison exists: dividing by it
 * would render every first-ever signup as an infinite improvement.
 */
function deltaPercent(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined || previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

/* ============================================================= money band */

export async function MoneySection({ days }: { days: number }) {
  const [revenue, checkout, pressure, bands, conversion, passes] = await Promise.all([
    fetchRecurringRevenue(days),
    fetchCheckoutFunnel(days),
    fetchUpgradePressure(),
    fetchInboxDistribution(),
    fetchSignupConversion(days),
    fetchPassSummary(),
  ]);

  const mrr = orNull(revenue);
  const conv = orNull(conversion);
  const funnel = orNull(checkout);
  const bandRows = bands.ok ? [...bands.data].sort((a, b) => a.band_index - b.band_index) : [];

  return (
    <>
      {/* The rates the counts below imply, said as rates. Every other money
          tile is a level or a count, and "24 paying" cannot say whether that
          is a good share of 719 signups, nor "2 cancelled" whether that is a
          bad share of 26 customers. */}
      <Cell span={12}>
        <Tile
          label="Conversion and churn"
          aside={`signup cohort and churn: last ${days}d · checkout steps: all time`}
          tone={mrr && mrr.cancelledCustomers > 0 ? 'warn' : 'default'}
        >
          <StatStrip
            stats={[
              {
                label: `Signup → paid, ${days}d`,
                value: conv ? rate(conv.window.paid, conv.window.workspaces) : NO_DATA,
                note: conv
                  ? `${formatCount(conv.window.paid)} of ${formatCount(conv.window.workspaces)} who signed up`
                  : 'unavailable',
              },
              {
                label: 'Signup → paid, ever',
                value: conv ? rate(conv.allTime.paid, conv.allTime.workspaces) : NO_DATA,
                note: conv
                  ? `${formatCount(conv.allTime.paid)} of ${formatCount(conv.allTime.workspaces)} workspaces`
                  : 'unavailable',
              },
              {
                label: 'Plans → checkout',
                value: funnel ? rate(funnel.checkoutStarted, funnel.pricingViewed) : NO_DATA,
                note: funnel
                  ? `${formatCount(funnel.checkoutStarted)} of ${formatCount(funnel.pricingViewed)} who looked`
                  : 'unavailable',
              },
              {
                label: 'Checkout → paid',
                value: funnel ? rate(funnel.checkoutCompleted, funnel.checkoutStarted) : NO_DATA,
                note: funnel
                  ? `${formatCount(funnel.abandoned)} abandoned on Stripe`
                  : 'unavailable',
              },
              {
                label: 'Monthly plans churn/month',
                value: mrr ? monthlyChurn(mrr.monthlyBilledChurnRate, mrr.monthlyBilledSubscriberMonths) : NO_DATA,
                note: mrr
                  ? `${formatCount(mrr.monthlyBilledCancelled)} cancelled in ${formatCount(Math.round(mrr.monthlyBilledSubscriberMonths))} subscriber-months`
                  : 'Stripe unavailable',
              },
              {
                label: 'All plans churn/month',
                value: mrr ? monthlyChurn(mrr.customerChurnRate, mrr.churnSubscriberMonths) : NO_DATA,
                note: mrr
                  ? `revenue ${monthlyChurn(mrr.revenueChurnRate, mrr.churnSubscriberMonths)} · ${formatCount(mrr.cancelledCustomers)} in ${formatCount(Math.round(mrr.churnSubscriberMonths))} sub-months`
                  : 'Stripe unavailable',
              },
            ]}
          />
          <p className="kiosk-big-caption">
            Churn counts a customer on the day they pressed cancel, including cancels that only take effect at
            the end of the period, per month a customer was actually subscribed in the window. Stripe divides by
            a head count that includes everyone new, so it reads lower while sales grow. Annual plans have not
            reached a renewal, so monthly plans are the figure to plan on. Signup → paid follows the
            window&apos;s signup cohort, which is young and will keep converting.
          </p>
        </Tile>
      </Cell>

      {/* The 3-month Personal pass: one-time payments, so never in MRR or in
          the churn rates above, and never summed into subscribers. Its cash is
          already in the cash tiles. */}
      <Cell span={12}>
        {passes.ok ? (
          <Tile label="3-month passes" aside="not in MRR or churn">
            <p className="kiosk-big-caption">{passSummaryLine(passes.data)}</p>
          </Tile>
        ) : (
          <TileError label="3-month passes" message={passes.error} />
        )}
      </Cell>

      <Cell span={4}>
        {mrr && mrr.byPlan.length > 0 ? (
          <Tile label="Which tier pays" aside={`${formatMoney(mrr.arrMinor, mrr.currency)}/yr`}>
            <BarList
              rows={mrr.byPlan.map((plan) => ({ name: plan.label, count: Math.round(plan.mrrMinor / 100) }))}
              color="var(--mint-500)"
            />
          </Tile>
        ) : (
          <TileError
            label="Which tier pays"
            message={revenue.ok ? 'Stripe returned no live subscriptions.' : revenue.error}
          />
        )}
      </Cell>

      <Cell span={4}>
        {mrr ? (
          <Tile
            label="Money at risk"
            aside={mrr.atRiskCustomers > 0 ? `${formatCount(mrr.atRiskCustomers)} failing` : 'nothing failing'}
            tone={mrr.atRiskMinor > 0 ? 'bad' : mrr.leavingMinor > 0 ? 'warn' : 'good'}
          >
            <BigNumber
              value={formatMoney(mrr.atRiskMinor + mrr.leavingMinor, mrr.currency)}
              flash
              goodDirection="down"
              caption={
                // Never netted into the headline: a card Stripe cannot charge
                // and a subscription winding down at period end need different
                // replies, and only one of them is urgent.
                <>
                  <strong>{formatMoney(mrr.atRiskMinor, mrr.currency)}</strong> uncollectable,{' '}
                  <strong>{formatMoney(mrr.leavingMinor, mrr.currency)}</strong> set to stop
                  {mrr.pausedCustomers > 0 && (
                    // Paused is not MRR and not churn: shown beside the risk,
                    // never added to it.
                    <>
                      {', '}
                      <strong>{formatCount(mrr.pausedCustomers)}</strong> paused (
                      {formatMoney(mrr.pausedMinor, mrr.currency)}/mo when they resume)
                    </>
                  )}
                </>
              }
            />
          </Tile>
        ) : (
          <TileError label="Money at risk" message={revenue.ok ? 'Stripe returned nothing.' : revenue.error} />
        )}
      </Cell>

      {/* "Still to convert" lived here and was cut: the free-workspace count
          is already the denominator of the checkout funnel one card to the
          right, and stating it twice is what a reader has to reconcile rather
          than read. */}
      <Cell span={4}>
        {pressure.ok ? (
          <Tile
            label="At the inbox ceiling"
            aside="the paywall"
            tone={pressure.data.at_ceiling > 0 ? 'goal' : 'default'}
          >
            <BigNumber
              value={pressure.data.at_ceiling}
              caption={
                <>
                  <strong>{formatCount(pressure.data.at_ceiling_activated)}</strong> have used a mailbox ·{' '}
                  {formatCount(pressure.data.grandfathered_workspaces)} grandfathered, never chargeable
                </>
              }
            />
          </Tile>
        ) : (
          <TileError label="At the inbox ceiling" message={pressure.error} />
        )}
      </Cell>

      <Cell span={6} tall={2}>
        {checkout.ok ? (
          <Tile
            label="Where the money is lost"
            aside={checkout.data.lastCompletedAt ? `last sale ${agoLabel(checkout.data.lastCompletedAt)}` : 'never sold'}
          >
            <FunnelSteps steps={checkoutSteps(checkout.data, mrr)} />
          </Tile>
        ) : (
          <TileError label="Where the money is lost" message={checkout.error} />
        )}
      </Cell>

      <Cell span={6} tall={2}>
        {bands.ok && pressure.ok ? (
          <BarSeries
            title="Workspaces by connected inboxes"
            subtitle="Connected inboxes are the value metric, so this is the paywall."
            labels={bandRows.map((band) => band.band)}
            series={[
              { key: 'capped', name: 'Cap applies', values: bandRows.map((band) => band.capped) },
              { key: 'exempt', name: 'Exempt forever', values: bandRows.map((band) => band.exempt) },
              { key: 'paid', name: 'Paid', values: bandRows.map((band) => band.paid) },
            ]}
            stacked
            height={170}
            footnote={`${formatCount(pressure.data.grandfathered_workspaces)} keep unlimited inboxes free forever; ${formatCount(pressure.data.grandfathered_over_free)} of those are already over the free allowance.`}
          />
        ) : (
          <FailedCard
            title="Workspaces by connected inboxes"
            error={bands.ok ? 'upgrade pressure unavailable' : bands.error}
          />
        )}
      </Cell>
    </>
  );
}

/* ========================================================= usage cap band */

/** Rows in the "closest to the wall" list. Five keeps the tile a tile. */
const WALL_ROWS = 5;

/**
 * The Free action allowance: 150 email actions a month, first 3 days
 * uncounted, every workspace from before 2026-09-12 exempt for good.
 *
 * WHAT THIS BAND ANSWERS, in the order the tiles sit: how many workspaces
 * the cap can reach and what state each is in; who is nearest the wall, by
 * domain only; whether being refused sends anyone to checkout; whether it
 * costs us anyone (capped against uncapped from the same signup weeks); and
 * whether the two emails and the automation pause are actually happening.
 *
 * NO PERSON IS NAMED HERE. The workspace list prints the owner's domain and
 * nothing else; the sub-page behind the link is where the address is, and it
 * sits behind the same ADMIN_EMAILS session as the two tables in the last
 * band. The wall kiosk does not render this section.
 *
 * The state counts are a snapshot bucketed by the same rules as
 * workspace_action_allowance() (migration 20260912210000 says so in its
 * header and must be changed with it); the funnel, emails and pauses are
 * over the page window.
 */
export async function UsageCapSection({ days }: { days: number }) {
  const [overview, roster] = await Promise.all([fetchUsageCapOverview(days), fetchUsageCapWorkspaces()]);

  const row = overview.ok ? normaliseUsageCapOverview(overview.data) : null;
  const tiles = row ? usageCapStateTiles(row) : [];
  const retention = row ? usageCapRetentionPair(row) : null;
  const exempt = row ? row.exempt_early + row.exempt_support : 0;
  const wall = roster.ok ? closestToTheWall(roster.data, WALL_ROWS) : [];

  // Domain plus state, made unique the dull way: two workspaces at the same
  // domain and the same rung are one row each, not one row that vanishes
  // into a duplicate React key.
  const seen = new Map<string, number>();
  const wallRows = wall.map((workspace) => {
    const base = `${workspace.owner_domain ?? 'unknown domain'} · ${workspace.state === 'capped' ? 'capped' : `${formatCount(workspace.used)} of ${formatCount(workspace.cap ?? 0)}`}`;
    const times = (seen.get(base) ?? 0) + 1;
    seen.set(base, times);
    return {
      name: times > 1 ? `${base} (${times})` : base,
      count: workspace.used,
      color: workspace.state === 'capped' ? 'var(--red-500)' : workspace.state === 'warn' ? 'var(--amber-500)' : 'var(--cobalt-300)',
    };
  });

  return (
    <>
      <Cell span={8} tall={2}>
        {row ? (
          <Tile
            label="Who the cap can reach"
            aside={`${formatCount(row.metered)} metered`}
            tone={usageCapTone(row)}
          >
            <StatStrip
              stats={[
                ...tiles.map((tile) => ({ label: tile.label, value: formatCount(tile.value), note: tile.note })),
                {
                  label: 'Exempt',
                  value: formatCount(exempt),
                  note: `${formatCount(row.exempt_early)} early members, ${formatCount(row.exempt_support)} by support`,
                },
              ]}
            />
            <BarList
              rows={wallRows}
              emptyLabel="Nobody is past half the allowance."
              color="var(--cobalt-300)"
            />
            <p className="kiosk-big-caption">
              Closest to the wall, by owner domain. <strong>{formatCount(row.refused_workspaces_window)}</strong> workspaces were
              refused <strong>{formatCount(row.refusals_window)}</strong> times in {days}d.{' '}
              <a href="/admin/growth/usage-cap">Every workspace at 50% or more, by name</a>.
            </p>
          </Tile>
        ) : (
          <TileError label="Who the cap can reach" message={overview.ok ? 'unavailable' : overview.error} />
        )}
      </Cell>

      <Cell span={4} tall={2}>
        {row ? (
          <Tile label="After a refusal" aside={`${days}d, workspaces`}>
            <FunnelSteps steps={usageCapFunnelSteps(row)} />
            <p className="kiosk-big-caption">
              Each rung is an event after the first refusal. The dashboard banner links straight to checkout, so a
              rung can be skipped.
            </p>
          </Tile>
        ) : (
          <TileError label="After a refusal" message={overview.ok ? 'unavailable' : overview.error} />
        )}
      </Cell>

      <Cell span={4}>
        {row && retention ? (
          <Tile
            label="Did the wall cost us anyone"
            aside="7 days after"
            tone={
              retention.capped.eligible === 0
                ? 'default'
                : retention.capped.retained / retention.capped.eligible >=
                    (retention.uncapped.eligible > 0 ? retention.uncapped.retained / retention.uncapped.eligible : 0)
                  ? 'good'
                  : 'warn'
            }
          >
            <BigNumber
              value={ratio(retention.capped.retained, retention.capped.eligible)}
              caption={
                <>
                  of refused workspaces called again within 7 days, against{' '}
                  <strong>{ratio(retention.uncapped.retained, retention.uncapped.eligible)}</strong> of uncapped ones from
                  the same signup weeks
                </>
              }
            />
          </Tile>
        ) : (
          <TileError label="Did the wall cost us anyone" message={overview.ok ? 'unavailable' : overview.error} />
        )}
      </Cell>

      <Cell span={4}>
        {row ? (
          <Tile label="Usage emails" aside={`${days}d, sent · queued`}>
            <Rail
              groups={[
                {
                  title: 'One per workspace per month',
                  rows: [
                    {
                      key: 'warn',
                      count: formatCount(row.email_80_sent),
                      label: '80% warning',
                      value: `${formatCount(row.email_80_queued)} queued`,
                      zero: row.email_80_sent === 0 && row.email_80_queued === 0,
                    },
                    {
                      key: 'limit',
                      count: formatCount(row.email_100_sent),
                      label: 'Limit reached',
                      value: `${formatCount(row.email_100_queued)} queued`,
                      zero: row.email_100_sent === 0 && row.email_100_queued === 0,
                    },
                    {
                      key: 'pause',
                      count: formatCount(row.email_pause_sent),
                      label: 'Automation paused',
                      value: `${formatCount(row.email_pause_queued)} queued`,
                      zero: row.email_pause_sent === 0 && row.email_pause_queued === 0,
                    },
                  ],
                },
              ]}
            />
          </Tile>
        ) : (
          <TileError label="Usage emails" message={overview.ok ? 'unavailable' : overview.error} />
        )}
      </Cell>

      <Cell span={4}>
        {row ? (
          <Tile
            label="Automations paused"
            aside="plan limit, now"
            tone={row.rules_paused_now > 0 ? 'warn' : 'good'}
          >
            <BigNumber
              value={row.rules_paused_now}
              caption={
                <>
                  rules on <strong>{formatCount(row.workspaces_paused_now)}</strong> workspaces, resuming on the 1st ·{' '}
                  <strong>{formatCount(row.pauses_window)}</strong> workspaces paused in {days}d
                </>
              }
            />
          </Tile>
        ) : (
          <TileError label="Automations paused" message={overview.ok ? 'unavailable' : overview.error} />
        )}
      </Cell>
    </>
  );
}

/* ======================================================== milestones band */

export async function MilestoneSection({ days }: { days: number }) {
  const [signups, daily, revenue, cash, checkout, lifecycle, stored] = await Promise.all([
    fetchUserSignupDays(DURABLE_DAYS),
    fetchDailyMetrics(DAILY_DAYS),
    fetchRecurringRevenue(DAILY_DAYS),
    fetchCashCollected(),
    fetchCheckoutFunnel(days),
    fetchLifecycleCounts(),
    fetchStoredUnlocks(),
  ]);

  const input = {
    signups: orNull(signups),
    daily: orNull(daily),
    revenue: orNull(revenue),
    cash: orNull(cash),
    checkout: orNull(checkout),
    lifecycle: orNull(lifecycle),
  };
  const report = await datedMilestoneReport(input, stored);

  return (
    <Cell span={12} tall={3}>
      <Tile
        label="Milestones"
        aside={`${formatCount(report.unlockedCount)} of ${formatCount(report.totalCount)} reached`}
      >
        {/* No caption. Every caveat that used to be printed here is now where
            it belongs: the tool call rungs say "last 90 days" in their own
            detail line because the log is purged there. Repeating caveats
            under the panel was four lines of prose explaining what the rungs
            already say. */}
        <Milestones report={report} />
      </Tile>
    </Cell>
  );
}

/* ============================================================ growth band */

export async function GrowthSection({ days }: { days: number }) {
  const [signups, funnel, checkout, channels, providers, providerFunnel, bands, revenue, lifecycle, trend, heardAbout] =
    await Promise.all([
      fetchUserSignupDays(DURABLE_DAYS),
      fetchActivationFunnel(DURABLE_DAYS),
      fetchCheckoutFunnel(days),
      fetchAcquisitionChannels(days),
      fetchProviderMix(),
      fetchProviderFunnel(days),
      fetchEngagementBands(days),
      fetchRecurringRevenue(days),
      fetchLifecycleCounts(),
      fetchSignupTrend(FETCH_WEEKS),
      fetchHeardAbout(),
    ]);

  const signupRows = signups.ok ? signups.data : [];
  const weeks = signupWeeks(signupRows, CHART_WEEKS);
  const life = orNull(lifecycle);

  const windowSignups = channels.ok ? channels.data.reduce((total, row) => total + row.signups, 0) : 0;
  const windowPaying = channels.ok ? channels.data.reduce((total, row) => total + row.paying, 0) : 0;

  return (
    <>
      {/* First in the band because it answers the question the rest of the
          band only illustrates. Weekly on purpose: see signup-trend.ts. */}
      <Cell span={12} tall={2}>
        {trend.ok ? (
          <SignupTrendTile trend={signupTrend(trend.data)} />
        ) : (
          <TileError label="Is signup growth over?" message={trend.error} />
        )}
      </Cell>

      <Cell span={6} tall={2}>
        {signups.ok && weeks.length > 0 ? (
          <Tile label="Signups and first mailboxes" aside={`${CHART_WEEKS} calendar weeks`}>
            <GroupedColumns
              buckets={weeks}
              series={[
                { name: 'Signed up', color: 'var(--cobalt-300)' },
                { name: 'Reached a mailbox', color: 'var(--mint-500)' },
              ]}
            />
          </Tile>
        ) : (
          <TileError
            label="Signups and first mailboxes"
            message={signups.ok ? 'No signup day has any rows behind it.' : signups.error}
          />
        )}
      </Cell>

      <Cell span={6} tall={2}>
        {channels.ok ? (
          <Tile
            label="Which channels produce customers"
            aside={`${days}d, first touch`}
          >
            <ChannelQuality
              rows={[...channels.data]
                .sort((a, b) => b.paying - a.paying || b.signups - a.signups)
                .slice(0, CHANNEL_ROWS)
                .map((row) => ({
                  name: prettyChannel(row.source),
                  signups: row.signups,
                  activated: row.activated,
                  paying: row.paying,
                }))}
            />
            {/* Unknown stays in the list: it is a gap in our own measurement,
                not a channel, and dropping it hands every named source a share
                it has not earned. Attribution only exists from August 2026 and
                lands null on roughly a third of signups. */}
            <p className="kiosk-big-caption">
              Green pays · blue reached a mailbox · grey neither.{' '}
              <strong>{ratio(windowPaying, windowSignups)}</strong> of these signups pay.
            </p>
          </Tile>
        ) : (
          <TileError label="Which channels produce customers" message={channels.error} />
        )}
      </Cell>

      {/* What the 'direct' channel above cannot say: the one-time dashboard
          question, self-reported. Full width so the 8 + 4 row below keeps
          its shape. */}
      <Cell span={12} tall={2}>
        {heardAbout.ok ? (
          <HeardAboutTile rows={heardAbout.data} />
        ) : (
          <TileError label="Where they heard about us" message={heardAbout.error} />
        )}
      </Cell>

      <Cell span={8} tall={2}>
        <CalendarHeat
          title="Signups by day"
          subtitle={`Every UTC day of the last ${HEAT_WEEKS} weeks.`}
          days={signupRows.map((row) => ({ day: row.day, count: row.new_users }))}
          weeks={HEAT_WEEKS}
          unit="signups"
        />
      </Cell>

      <Cell span={4} tall={2}>
        {funnel.ok ? (
          <Tile label="Road to a paying customer" aside="workspaces, all accounts">
            <FunnelSteps
              steps={milestoneSteps(
                [...funnel.data].sort((a, b) => a.stage_index - b.stage_index),
                {
                  returning: returningWorkspaces(bands.ok ? bands.data : []),
                  oneAndDone: life?.one_and_done ?? null,
                },
                orNull(checkout),
                orNull(revenue),
                days,
              )}
            />
          </Tile>
        ) : (
          <TileError label="Road to a paying customer" message={funnel.error} />
        )}
      </Cell>

      <Cell span={6}>
        {providers.ok ? (
          <Tile label="Connected inboxes" aside="live, by provider">
            <BarList
              rows={providers.data.map((row) => ({ name: prettyProvider(row.provider), count: row.inboxes }))}
              emptyLabel="No inbox is connected."
            />
          </Tile>
        ) : (
          <TileError label="Connected inboxes" message={providers.error} />
        )}
      </Cell>

      <Cell span={6}>
        {providerFunnel.ok ? (
          <Tile label="Connection attempts" aside={`${days}d, by provider`}>
            <BarList
              rows={providerFunnel.data.map((row) => ({
                name: `${prettyProvider(row.provider)} · ${ratio(row.workspaces_connected, row.workspaces_attempted)}`,
                count: row.workspaces_attempted,
                color:
                  row.workspaces_connected === row.workspaces_attempted
                    ? 'var(--mint-500)'
                    : 'var(--amber-500)',
              }))}
              emptyLabel="Nobody tried to connect an inbox in this window."
            />
          </Tile>
        ) : (
          <TileError label="Connection attempts" message={providerFunnel.error} />
        )}
      </Cell>

      {/* The "Onboarding, step by step" ladder lived here and was cut: every
          rung of it is already the first three rungs of "Road to a paying
          customer" above, drawn from the same RPC. */}
    </>
  );
}

/* ======================================================= stickiness band */

export async function StickinessSection({ days }: { days: number }) {
  const [retention, cohorts, bands, lifecycle] = await Promise.all([
    fetchRetentionCurve(RETENTION_WEEKS),
    fetchCohortRetention(COHORT_WEEKS),
    fetchEngagementBands(days),
    fetchLifecycleCounts(),
  ]);

  const curve = retention.ok ? retention.data.filter((point) => point.eligible > 0) : [];
  const life = orNull(lifecycle);
  const activeDayBands = bands.ok
    ? bands.data.filter((row) => row.metric === 'active_days')
    : [];
  const returning = returningWorkspaces(bands.ok ? bands.data : []);

  return (
    <>
      <Cell span={6} tall={2}>
        {retention.ok ? (
          <LineChart
            title="Do they come back"
            subtitle="Share of each week's eligible workspaces still active, from their own first mailbox."
            labels={curve.map((point) => `W${point.week_index}`)}
            series={[
              {
                key: 'retained',
                name: 'Retained',
                values: curve.map((point) => (point.eligible > 0 ? (point.retained / point.eligible) * 100 : 0)),
              },
            ]}
            unit="percent"
            height={190}
            footnote="Our own accounts are excluded: the synthetic monitor calls every five minutes and used to lift this tail to 50%."
          />
        ) : (
          <FailedCard title="Do they come back" error={retention.error} />
        )}
      </Cell>

      <Cell span={6} tall={2}>
        {cohorts.ok ? (
          <CohortHeatmap
            title="Retention by signup week"
            subtitle="One row per signup cohort; each cell is how many were still active that week."
            rows={cohortRows(cohorts.data)}
            footnote="Cells under a cohort of ten print counts, not percentages: a percentage over seven people is a lie with a decimal point."
          />
        ) : (
          <FailedCard title="Retention by signup week" error={cohorts.error} />
        )}
      </Cell>

      <Cell span={4}>
        {bands.ok ? (
          <Tile label="Days people showed up" aside={`${days}d`}>
            <BarList
              rows={activeDayBands
                .sort((a, b) => a.band.localeCompare(b.band))
                .map((row) => ({
                  name: `${row.band} day${row.band === '1' ? '' : 's'}`,
                  count: row.workspaces,
                  color: row.band === '1' ? 'var(--fg-4)' : 'var(--cobalt-300)',
                }))}
              emptyLabel="Nobody was active in this window."
            />
          </Tile>
        ) : (
          <TileError label="Days people showed up" message={bands.error} />
        )}
      </Cell>

      <Cell span={4}>
        {life ? (
          <Tile label="Tried once and left" aside="ever" tone={life.one_and_done > 0 ? 'warn' : 'good'}>
            <BigNumber
              value={life.one_and_done}
              caption={
                <>against <strong>{formatCount(returning)}</strong> who came back on a second day in {days}d</>
              }
            />
          </Tile>
        ) : (
          <TileError label="Tried once and left" message={lifecycle.ok ? 'unavailable' : lifecycle.error} />
        )}
      </Cell>

      <Cell span={4}>
        {life ? (
          <Tile label="Going quiet" aside="14 days silent" tone={life.at_risk > 0 ? 'warn' : 'good'}>
            <BigNumber
              value={life.at_risk}
              caption={<>reached a mailbox, then stopped calling. The only population here that had value and lost it.</>}
            />
          </Tile>
        ) : (
          <TileError label="Going quiet" message={lifecycle.ok ? 'unavailable' : lifecycle.error} />
        )}
      </Cell>
    </>
  );
}

/* =========================================================== uptime band */

export async function UptimeSection({ days }: { days: number }) {
  const [daily, errors, incidents, gmail] = await Promise.all([
    fetchDailyMetrics(days),
    fetchErrorBreakdown(days),
    fetchRecentIncidents(8),
    fetchGmailCapSummary(),
  ]);

  const rows = daily.ok ? daily.data : [];
  const calls = sum(rows, 'calls');
  const successes = sum(rows, 'successes');
  const failures = sum(rows, 'errors');
  const throttled = sum(rows, 'rate_limited');
  const rate = attemptRate(successes, calls, throttled);
  const projection = gmail.ok ? gmailCapProjection(gmail.data) : null;

  return (
    <>
      <Cell span={4}>
        {daily.ok ? (
          <Tile
            label="Success rate"
            aside={`${days}d, attempted`}
            tone={rate === null ? 'default' : rate >= 0.99 ? 'good' : rate >= 0.95 ? 'warn' : 'bad'}
          >
            <BigNumber
              value={rate === null ? '—' : formatPercent(rate, 1)}
              // Attempted, not raw. A rate-limited call never reached a tool,
              // and counting it as one is what made this tile read 56.7% on an
              // hour where every real call succeeded (2026-09-03).
              caption={<><strong>{formatCount(throttled)}</strong> rate limited or capped, excluded from the denominator</>}
            />
          </Tile>
        ) : (
          <TileError label="Success rate" message={daily.error} />
        )}
      </Cell>

      <Cell span={4}>
        {daily.ok ? (
          <Tile label="Calls" aside={`${days}d`}>
            <BigNumber
              value={calls}
              caption={<><strong>{formatCount(successes)}</strong> succeeded, our own monitor included</>}
              spark={rows.map((row) => row.calls)}
            />
          </Tile>
        ) : (
          <TileError label="Calls" message={daily.error} />
        )}
      </Cell>

      <Cell span={4}>
        {daily.ok ? (
          <Tile label="Failures" aside={`${days}d`} tone={failures > 0 ? 'warn' : 'good'}>
            <BigNumber
              value={failures}
              caption={<>{ratio(failures, Math.max(1, calls - throttled))} of everything attempted</>}
              spark={rows.map((row) => row.errors)}
              sparkColor="var(--red-500)"
            />
          </Tile>
        ) : (
          <TileError label="Failures" message={daily.error} />
        )}
      </Cell>

      <Cell span={4} tall={2}>
        {gmail.ok && projection ? (
          <Tile
            label="Gmail OAuth headroom"
            aside="cumulative, never returned"
            tone={projection.used / GMAIL_OAUTH_USER_CAP >= 0.8 ? 'bad' : projection.used / GMAIL_OAUTH_USER_CAP >= 0.6 ? 'warn' : 'good'}
          >
            <Gauge value={projection.used} max={GMAIL_OAUTH_USER_CAP} unit="grants" />
            {/* Verification plus the CASA assessment take weeks and the cap
                does not pause for them, which is why the projected date is the
                figure worth printing rather than the headroom. */}
            <p className="kiosk-big-caption">
              {projection.projectedExhaustion
                ? `${projection.ratePerMonth} a month · full around ${projection.projectedExhaustion}`
                : 'Not filling. Revoking access does not return a slot.'}
            </p>
          </Tile>
        ) : (
          <TileError label="Gmail OAuth headroom" message={gmail.ok ? 'no projection' : gmail.error} />
        )}
      </Cell>

      <Cell span={8} tall={2}>
        {errors.ok ? (
          <Tile label="What is failing" aside={`${days}d, by tool and code`}>
            <BarList
              rows={errors.data.slice(0, 7).map((row) => ({
                name: `${row.tool_name} · ${row.error_code ?? 'no code'}`,
                count: row.failures,
                color: 'var(--red-500)',
              }))}
              emptyLabel="No call failed in this window."
            />
          </Tile>
        ) : (
          <TileError label="What is failing" message={errors.error} />
        )}
      </Cell>

      <Cell span={12} tall={2}>
        {daily.ok ? (
          <BarSeries
            title="Calls by outcome"
            subtitle={`Every workspace, our own synthetic monitor included.`}
            labels={rows.map((row) => row.day.slice(5))}
            series={[
              { key: 'ok', name: 'Succeeded', values: rows.map((row) => row.successes) },
              { key: 'err', name: 'Failed', values: rows.map((row) => row.errors) },
              { key: 'rl', name: 'Rate limited', values: rows.map((row) => row.rate_limited) },
            ]}
            stacked
            height={190}
            tickEvery={Math.max(1, Math.round(rows.length / 8))}
            footnote="Our own traffic is deliberately inside this: it is real load, and the one caller guaranteed to exercise the whole path."
          />
        ) : (
          <FailedCard title="Calls by outcome" error={daily.error} />
        )}
      </Cell>

      <Cell span={12} tall={2}>
        <Tile
          label="Outage log"
          aside={
            incidents.length === 0
              ? 'nothing recorded'
              : `${formatCount(incidents.filter((incident) => incident.status === 'open').length)} open`
          }
          tone={incidents.some((incident) => incident.status === 'open') ? 'bad' : 'default'}
        >
          <EventList
            rows={incidents.map((incident) => ({
              key: incident.fingerprint,
              title: `${incident.failureClass} at ${incident.failedStep}`,
              note:
                incident.status === 'open'
                  ? `still open after ${formatCount(incident.consecutiveFailures)} consecutive runs`
                  : 'resolved',
              when: formatDayKey(incident.lastFailureAt.slice(0, 10)) ?? incident.lastFailureAt.slice(0, 10),
              tone: incident.status === 'open' ? 'bad' : 'default',
            }))}
            emptyLabel="No incident has ever been recorded."
          />
        </Tile>
      </Cell>
    </>
  );
}

/* ========================================================= inbox settings */

const INBOX_SETTING_LABELS: Record<string, string> = {
  sender_name: 'Sender name',
  signature: 'Signature',
  review_mode: 'Review before sending',
  visibility: 'Who can use it',
  workspace_instructions: 'Workspace AI instructions opt-in',
  draft_card: 'Draft card',
  instructions: 'AI instructions',
  folders: 'Folders',
  send_as: 'Send As',
  connection_type: 'Connection type',
  overview: 'Overview',
  sending: 'Sending',
  review: 'Review',
  access: 'Access and AI',
  advanced: 'Advanced',
};

/**
 * Release health for the inbox settings side panel (Dec 2026), replacing the
 * cramped detail modal. Customers only. Saves and loads are what the browser
 * saw, network failures included, which is the experience that matters here.
 */
export async function InboxSettingsSection({ days }: { days: number }) {
  const [daily, breakdown] = await Promise.all([
    fetchInboxSettingsDaily(days),
    fetchInboxSettingsBreakdown(days),
  ]);

  const rows = daily.ok ? daily.data : [];
  const opens = sum(rows, 'opens');
  const savesOk = sum(rows, 'saves_ok');
  const savesFailed = sum(rows, 'saves_failed');
  const loadsFailed = sum(rows, 'loads_failed');
  const saves = savesOk + savesFailed;
  const rate = saves > 0 ? savesOk / saves : null;
  const groups = breakdown.ok ? breakdown.data : [];
  const openWorkspaces = groups.find((g) => g.event === 'panel_opened')?.workspaces ?? 0;

  const label = (key: string | null) => (key ? INBOX_SETTING_LABELS[key] ?? key : 'unknown');
  const savesBySetting = new Map<string, { ok: number; failed: number }>();
  for (const g of groups) {
    if (g.event !== 'setting_saved' || !g.setting) continue;
    const entry = savesBySetting.get(g.setting) ?? { ok: 0, failed: 0 };
    if (g.outcome === 'failure') entry.failed += g.events;
    else entry.ok += g.events;
    savesBySetting.set(g.setting, entry);
  }
  const failing = [
    ...[...savesBySetting.entries()]
      .filter(([, v]) => v.failed > 0)
      .map(([key, v]) => ({ name: `Save · ${label(key)}`, count: v.failed, color: 'var(--red-500)' })),
    ...groups
      .filter((g) => g.event === 'load_failed')
      .map((g) => ({ name: `Load · ${label(g.setting)}`, count: g.events, color: 'var(--amber-500)' })),
  ].sort((a, b) => b.count - a.count);
  const tabs = groups
    .filter((g) => g.event === 'tab_viewed')
    .map((g) => ({ name: label(g.setting), count: g.events }))
    .sort((a, b) => b.count - a.count);
  const settingsUsed = [...savesBySetting.entries()]
    .map(([key, v]) => ({ name: label(key), count: v.ok + v.failed }))
    .sort((a, b) => b.count - a.count);

  return (
    <>
      <Cell span={4}>
        {daily.ok ? (
          <Tile
            label="Save success rate"
            aside={`${days}d`}
            tone={rate === null ? 'default' : rate >= 0.98 ? 'good' : rate >= 0.9 ? 'warn' : 'bad'}
          >
            <BigNumber
              value={rate === null ? '—' : formatPercent(rate, 1)}
              caption={<><strong>{formatCount(savesFailed)}</strong> failed of {formatCount(saves)} saves</>}
            />
          </Tile>
        ) : (
          <TileError label="Save success rate" message={daily.error} />
        )}
      </Cell>

      <Cell span={4}>
        {daily.ok ? (
          <Tile label="Panel opens" aside={`${days}d`}>
            <BigNumber
              value={opens}
              caption={<><strong>{formatCount(openWorkspaces)}</strong> workspaces opened it</>}
              spark={rows.map((row) => row.opens)}
            />
          </Tile>
        ) : (
          <TileError label="Panel opens" message={daily.error} />
        )}
      </Cell>

      <Cell span={4}>
        {daily.ok ? (
          <Tile label="Failed loads" aside={`${days}d`} tone={loadsFailed > 0 ? 'warn' : 'good'}>
            <BigNumber
              value={loadsFailed}
              caption="Folders, Send As or AI instructions that did not load"
              spark={rows.map((row) => row.loads_failed)}
            />
          </Tile>
        ) : (
          <TileError label="Failed loads" message={daily.error} />
        )}
      </Cell>

      <Cell span={4} tall={2}>
        {breakdown.ok ? (
          <Tile label="What is failing" aside={`${days}d`}>
            <BarList rows={failing.slice(0, 7)} emptyLabel="No save or load failed in this window." />
          </Tile>
        ) : (
          <TileError label="What is failing" message={breakdown.error} />
        )}
      </Cell>

      <Cell span={4} tall={2}>
        {breakdown.ok ? (
          <Tile label="Settings changed" aside={`${days}d, saves`}>
            <BarList rows={settingsUsed.slice(0, 8)} emptyLabel="No setting saved in this window." />
          </Tile>
        ) : (
          <TileError label="Settings changed" message={breakdown.error} />
        )}
      </Cell>

      <Cell span={4} tall={2}>
        {breakdown.ok ? (
          <Tile label="Tabs viewed" aside={`${days}d`}>
            <BarList rows={tabs} emptyLabel="No tab viewed in this window." />
          </Tile>
        ) : (
          <TileError label="Tabs viewed" message={breakdown.error} />
        )}
      </Cell>

      <Cell span={12} tall={2}>
        {daily.ok ? (
          <BarSeries
            title="Saves by outcome"
            subtitle="Customers only. Every save made in the inbox settings panel."
            labels={rows.map((row) => row.day.slice(5))}
            series={[
              { key: 'ok', name: 'Saved', values: rows.map((row) => row.saves_ok) },
              { key: 'err', name: 'Failed', values: rows.map((row) => row.saves_failed) },
            ]}
            stacked
            height={190}
            tickEvery={Math.max(1, Math.round(rows.length / 8))}
          />
        ) : (
          <FailedCard title="Saves by outcome" error={daily.error} />
        )}
      </Cell>
    </>
  );
}

/* ================================================================= tables */

export async function TablesSection({ days }: { days: number }) {
  const [detail, roster] = await Promise.all([fetchRevenueDetail(), fetchActiveWorkspaces(days)]);
  return (
    <Cell span={12}>
      {/* No wrapper. The card scrolls its own tables through `.bd-scroll`, and
          a second scroll container around it gives the row two scrollbars and
          traps the inner one. */}
      <Tables detail={unwrap(detail)} roster={unwrap(roster)} windowDays={days} />
    </Cell>
  );
}

/* ================================================================ helpers */

/** A dead panel shaped like a chart card, for the charts that have no error state. */
function FailedCard({ title, error }: { title: string; error: string }) {
  return <TileError label={title} message={error} />;
}

/** Cohort cells, newest cohort first, as the heatmap wants them. */
function cohortRows(cells: { cohort_week: string; cohort_size: number; week_index: number; retained: number }[]) {
  const byWeek = new Map<string, { size: number; values: (number | null)[] }>();
  for (const cell of cells) {
    const row = byWeek.get(cell.cohort_week) ?? { size: cell.cohort_size, values: [] };
    row.size = cell.cohort_size;
    row.values[cell.week_index] = cell.retained;
    byWeek.set(cell.cohort_week, row);
  }
  return [...byWeek.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([week, row]) => ({
      label: formatDayKey(week) ?? week,
      size: row.size,
      // A missing cell is a week the cohort has not reached yet, which the
      // heatmap draws hatched. Filling the gaps with zero would report "nobody
      // came back" for a week that has not happened.
      values: Array.from({ length: row.values.length }, (_, index) => row.values[index] ?? null),
    }));
}


/* ================================================== the mail relay */

/**
 * Which hosts go through the mail relay, and whether it works. Low priority,
 * so it is the last band on the page. See components/admin/growth/board/relay.tsx.
 */
export async function RelaySection({ days }: { days: number }) {
  const [daily, hosts] = await Promise.all([fetchMailRelayDaily(days), fetchMailRelayHosts(days)]);
  if (!daily.ok || !hosts.ok) {
    const message = !daily.ok ? daily.error : !hosts.ok ? hosts.error : '';
    return (
      <Cell span={12}>
        <TileError label="Mail relay" message={message} />
      </Cell>
    );
  }
  const health = relayHealth(daily.data, hosts.data);
  return (
    <>
      <Cell span={4}>
        <RelayStatusTile health={health} days={days} />
      </Cell>
      <Cell span={4}>
        <RelayWorkingTile health={health} days={days} />
      </Cell>
      <Cell span={4}>
        <RelayHostsTile health={health} />
      </Cell>
      <Cell span={12}>
        <RelayHostTable rows={hosts.data} />
      </Cell>
    </>
  );
}

/* ============================================================= draft card */

/**
 * The draft editor card's release read-out: one answer and three numbers.
 * The window applies to the before-release baseline; the after-release half
 * runs from DRAFT_CARD_RELEASE_AT to now (90 days at most).
 */
export async function DraftCardSection({ days }: { days: number }) {
  const released = DRAFT_CARD_RELEASE_AT !== null;
  const [stats, reach] = await Promise.all([fetchDraftCardStats(days, DRAFT_CARD_RELEASE_AT), fetchDraftCardReach()]);
  if (!stats.ok) {
    return (
      <Cell span={12}>
        <TileError label="Draft card" message={stats.error} />
      </Cell>
    );
  }
  const reachRow = reach.ok ? reach.data : null;
  const checks = releaseChecks(stats.data, reachRow, released);
  return (
    <Cell span={12}>
      <DraftCardTile verdict={releaseVerdict(checks, released)} checks={checks} rows={stats.data} reach={reachRow} />
    </Cell>
  );
}

/* ============================================================= onboarding */

/**
 * The onboarding test's read-out (onb_flow x onb_convert): one answer, the
 * deciding number per test, and the setup dialog's funnel. The window applies
 * to the coverage check only; the arms are all-time.
 */
export async function OnboardingSection({ days }: { days: number }) {
  const [experiments, arms, steps, daily] = await Promise.all([
    fetchOnboardingExperiments(),
    fetchOnboardingArms(),
    fetchOnboardingSteps(),
    fetchOnboardingDaily(days),
  ]);
  if (!experiments.ok || !arms.ok) {
    const message = !experiments.ok ? experiments.error : !arms.ok ? arms.error : '';
    return (
      <Cell span={12}>
        <TileError label="Onboarding" message={message} />
      </Cell>
    );
  }
  const state = releaseState(experiments.data, onboardingPublicEnrollment());
  const today = new Date().toISOString().slice(0, 10);
  // The checks still run (split, coverage, harm); they only surface in the verdict when one fails.
  const checks = onboardingChecks(arms.data, daily.ok ? daily.data : [], state.kind === 'running' ? state.startedAt : null, today);
  return (
    <>
      <Cell span={8}>
        <OnboardingTestTile verdict={onboardingVerdict(state, checks)} state={state} rows={arms.data} />
      </Cell>
      <Cell span={4}>
        {steps.ok ? (
          <OnboardingStepsTile steps={steps.data} assignedNew={armTotals(arms.data, 'flow', 'new').assigned} />
        ) : (
          <TileError label="Where people stop" message={steps.error} />
        )}
      </Cell>
    </>
  );
}
