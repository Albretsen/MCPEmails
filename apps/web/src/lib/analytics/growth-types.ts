/**
 * Row shapes returned by the /admin/growth reporting RPCs.
 *
 * This file is the CONTRACT between three layers and is intentionally free of
 * any runtime code or imports:
 *   1. `supabase/migrations/20260813140000_growth_analytics_rpcs.sql` defines
 *      SQL functions whose OUT columns match these fields exactly (same names,
 *      same order, snake_case).
 *   2. `src/lib/analytics/growth-queries.ts` calls those functions and casts
 *      the results to these types.
 *   3. `app/admin/growth/**` renders them.
 *
 * Generated `database.types.ts` covers tables, not functions or views, so
 * callers cast locally (`as unknown as GrowthDailyRow[]`) rather than weakening
 * the shared client type. Same convention as `product-funnel.ts`.
 *
 * Vocabulary used throughout:
 *   - "technical activation": first successful MCP tool call of any kind.
 *   - "value activation": first successful call that touched a mailbox, i.e.
 *     `status = 'success' AND inbox_id IS NOT NULL AND tool_name <> 'inbox_list'`.
 *     This is the durable definition already used by the onboarding backfill in
 *     migration 20260805010000; SQL must use it verbatim so the RPCs and the
 *     `workspaces.onboarding_value_activated_at` column can never disagree.
 *   - All dates are UTC. Day keys are `YYYY-MM-DD`, month/week keys are the
 *     first day of that period, also `YYYY-MM-DD`.
 */

/** One UTC day of product metrics. `growth_daily_metrics(p_days)`. */
export type GrowthDailyRow = {
  day: string;
  new_workspaces: number;
  technical_activations: number;
  value_activations: number;
  /** Distinct workspaces with a successful call in the 7 days ending on `day`. */
  active_7d: number;
  active_28d: number;
  calls: number;
  successes: number;
  errors: number;
  rate_limited: number;
};

/** Engagement distribution over a rolling window. `growth_engagement_bands(p_days)`. */
export type GrowthEngagementBandRow = {
  metric: 'active_days' | 'sessions';
  /** Matches `frequencyBand()` in retention.ts, including the en dashes. */
  band: '1' | '2–3' | '4–7' | '8+';
  workspaces: number;
};

/**
 * Value-activation retention curve. `growth_retention_curve(p_weeks)`.
 * `week_index` 1 means "days 1-7 after value activation". A workspace is only
 * counted in `eligible` once its whole week has elapsed.
 */
export type GrowthRetentionPointRow = {
  week_index: number;
  eligible: number;
  retained: number;
};

/** Cohort heatmap cell. `growth_cohort_retention(p_weeks)`. */
export type GrowthCohortCellRow = {
  /** Monday of the signup week. */
  cohort_week: string;
  cohort_size: number;
  /** 0 = the signup week itself. */
  week_index: number;
  retained: number;
};

/**
 * Blunt lifecycle counts, one row. `growth_lifecycle_counts()`.
 * These answer the retention question more directly than any ratio.
 */
export type GrowthLifecycleRow = {
  /** Workspaces with a value activation, ever. */
  value_activated: number;
  /** Value-activated, used it on exactly one UTC day, and that day is past. */
  one_and_done: number;
  /** Value-activated, was active at least twice, silent for 14+ days. */
  at_risk: number;
  /** Successful call in the last 7 days. */
  active_7d: number;
  /** Successful call in the last 28 days. */
  active_28d: number;
};

/**
 * Signup-to-value funnel. `growth_activation_funnel(p_days)`.
 * Rows come back in funnel order; `stage_index` makes that order explicit so
 * the renderer never depends on row ordering.
 */
export type GrowthActivationFunnelRow = {
  stage_index: number;
  stage:
    | 'signup'
    | 'client_selected'
    | 'inbox_connected'
    | 'connection_verified'
    | 'credential_issued'
    | 'technical_activation'
    | 'value_activation';
  workspaces: number;
};

/**
 * Where the workspaces that never made a tool call stopped.
 * `activation_segments(days)` (service role only). One segment per workspace,
 * first match wins, all six rows always returned; `workspaces` over the six
 * rows sums to `total_workspaces`. The activation-rescue stages written from
 * the dashboard (`connect_fix_shown`, `connect_fix_link_clicked`,
 * `first_call_prompt_copied`, `waiting_state_shown`) are on the
 * `ProductFunnelEvent` stage union in product-funnel.ts, not here: this file
 * types what the growth RPCs return.
 */
export type ActivationSegmentRow = {
  segment_index: number;
  segment:
    | 'called'
    | 'connected_idle'
    | 'failed'
    | 'started_no_result'
    | 'picked_provider'
    | 'no_attempt';
  workspaces: number;
  total_workspaces: number;
};

/**
 * Per-provider connection funnel. `growth_provider_funnel(p_days)`.
 * `attempts`/`successes`/`failures` count `product_funnel_events` rows at
 * stage `inbox_connection`; the workspace counts are the deduplicated version,
 * which is what drop-off should be read from.
 */
export type GrowthProviderFunnelRow = {
  provider: string;
  workspaces_attempted: number;
  workspaces_connected: number;
  attempts: number;
  successes: number;
  failures: number;
  /** Most frequent `error_category` among failures, null when there are none. */
  top_error: string | null;
};

/**
 * OAuth consent abandonment. `growth_oauth_abandonment()`.
 *
 * `oauth_states` rows are deleted on a successful callback and never cleaned up
 * otherwise, so surviving rows are consent attempts that never came back. This
 * leak leaves no `product_funnel_events` row at all, which is exactly why it
 * has to be measured separately.
 */
export type GrowthOAuthAbandonmentRow = {
  provider: string;
  abandoned: number;
  connected: number;
};

/**
 * Google's 100-user cap on a published-but-unverified OAuth client with
 * restricted Gmail scopes. `gmail_oauth_cap_summary()`.
 *
 * `distinct_ever` is a FLOOR, not the true figure: Google counts a grant the
 * moment consent is given, so a user who consented and then failed before the
 * inbox row was written consumes a slot invisible to us. The authoritative
 * number lives in the Google Cloud Console and is recorded by hand in
 * `admin_oauth_cap_snapshots`.
 *
 * The count is cumulative on Google's side: revoking access or deleting an
 * inbox does NOT return a slot, which is why `distinct_ever` deliberately
 * includes soft-deleted inboxes.
 */
export type GmailCapSummaryRow = {
  /** Distinct lower(email_address) for provider 'gmail', including deleted. */
  distinct_ever: number;
  /** Of those, still not soft-deleted. */
  live: number;
  /** Of those, currently status = 'active'. */
  active: number;
  first_grant_at: string | null;
  grants_last_30d: number;
  grants_last_60d: number;
  /** Latest hand-entered Cloud Console figure, null when never recorded. */
  google_reported_users: number | null;
  google_reported_at: string | null;
};

/** Monthly Gmail grant series for the cap chart. `gmail_oauth_grant_series()`. */
export type GmailGrantMonthRow = {
  month: string;
  new_grants: number;
  cumulative_grants: number;
};

/**
 * One active workspace. `growth_active_workspaces(p_days)`.
 *
 * This is the ONE reporting row on the page that is not an aggregate: it
 * carries the workspace name and the owner's email address, deliberately, so
 * account-level questions can be answered without dropping into SQL. Nothing
 * else about the account is exposed: no credentials, no message content, no
 * subjects, no recipients, no IP address.
 */
export type GrowthActiveWorkspaceRow = {
  workspace_id: string;
  workspace_name: string;
  owner_email: string | null;
  plan: string;
  /** Owner holds an unexpired `comped_scale` entitlement, so this is not revenue. */
  is_comped: boolean;
  created_at: string;
  value_activated_at: string | null;
  last_active_at: string;
  active_days: number;
  sessions: number;
  calls: number;
  successes: number;
  errors: number;
  inboxes: number;
  /** Comma-separated provider names of the active inboxes. */
  providers: string;
  client: string;
};

/**
 * Revenue counts with comped and internal accounts excluded.
 * `growth_revenue_counts(p_internal_emails, p_internal_domains)`.
 *
 * `workspaces.plan` reads 'pro' for both a purchase and a comp, because both
 * paths write the same column. Counting that as revenue is how this page came
 * to claim "5 paid workspaces" while the true paying count was zero, and how
 * it read "1 paying customer" on 2026-08-29 when the row was our own test
 * account on a 100%-off subscription.
 *
 * KNOWN GAP, deliberately not papered over: the Stripe webhook stores no
 * amount and no coupon, so a 100%-off discount held by an EXTERNAL account is
 * indistinguishable from a real payment here. Only comps granted as a
 * `comped_scale` entitlement, and accounts that are ours, are excluded.
 */
export type GrowthRevenueRow = {
  paying_workspaces: number;
  paying_owners: number;
  comped_workspaces: number;
  comped_owners: number;
  free_workspaces: number;
  paying_personal: number;
  paying_solo: number;
  paying_scale: number;
  /** Live workspaces owned by one of our own accounts, on any plan. */
  internal_workspaces: number;
  /** The internal subset on a paid plan: what the paying counters now drop. */
  internal_paying_workspaces: number;
};

/** Top failing tools. `growth_error_breakdown(p_days)`. */
export type GrowthErrorRow = {
  tool_name: string;
  error_code: string | null;
  failures: number;
  calls: number;
};

/** The hard cap Google enforces on an unverified client with restricted scopes. */
export const GMAIL_OAUTH_USER_CAP = 100;

/**
 * Grant count at which verification work must already be under way. Google's
 * review plus the CASA assessment take weeks of calendar time and the cap does
 * not pause while they run.
 */
export const GMAIL_OAUTH_WARN_AT = 60;

/** Active inboxes per mail provider. `growth_provider_mix()`. */
export type GrowthProviderMixRow = {
  provider: string;
  inboxes: number;
};

/** Workspaces per MCP client, from their first successful call. `growth_client_mix()`. */
export type GrowthClientMixRow = {
  client: string;
  workspaces: number;
};

/**
 * Workspaces bucketed by share of their plan's action allowance used in their
 * own current billing period. `growth_utilization_bands(p_caps, p_meter_version)`.
 *
 * All five bands come back every time, empty ones included, so the chart keeps
 * a stable shape. The caps are passed in from the canonical plan table rather
 * than written in SQL: see `fetchUtilizationBands`.
 */
export type GrowthUtilizationBandRow = {
  band: string;
  workspaces: number;
};

/** Billable volume and cap rejections over a window. `growth_usage_volume(p_days, p_meter_version)`. */
export type GrowthUsageVolumeRow = {
  billable_actions: number;
  billable_workspaces: number;
  cap_hit_workspaces: number;
  cap_rejections: number;
  total_workspaces: number;
};

/**
 * The population the INBOX paywall can actually reach.
 * `growth_upgrade_pressure(p_free_inbox_cap)`.
 *
 * The page measured the action cap in four places and the inbox cap in none,
 * which is why it reported no upgrade pressure at all while 59 workspaces were
 * standing at the inbox ceiling. Since the 2026-08-19 repricing the inbox count
 * IS the value metric; the action cap survives only as a silent abuse ceiling.
 *
 * "Capped" = a live free workspace whose owner holds neither the permanent
 * grandfather from migration 20260819170500 nor an unexpired comped
 * entitlement: exactly the set `checkInboxLimit` enforces against.
 *
 * `grandfathered_over_free` is revenue permanently forgone, not a bug: those
 * workspaces hold more inboxes than Free allows and never will be charged for
 * them. It is reported so a conversion rate is never computed against a
 * population that cannot convert.
 */
export type GrowthUpgradePressureRow = {
  capped_workspaces: number;
  /** Capped workspaces already holding the free cap, so the next connect is refused. */
  at_ceiling: number;
  /** Of those, the ones that had already performed a mailbox operation. The number to act on. */
  at_ceiling_activated: number;
  capped_activated: number;
  grandfathered_workspaces: number;
  grandfathered_over_free: number;
  comped_workspaces: number;
  paid_workspaces: number;
};

/**
 * Live workspaces by inbox count, split by whether the cap can reach them.
 * `growth_inbox_distribution()`. Always four bands, empty ones included.
 */
export type GrowthInboxBandRow = {
  band: string;
  band_index: number;
  /** Free, not grandfathered, not comped: the cap applies. */
  capped: number;
  /** Free but grandfathered or comped: the cap can never apply. */
  exempt: number;
  paid: number;
};

/**
 * Signups by first-touch channel and what each channel did next.
 * `growth_acquisition_channels(p_days)`.
 *
 * Attribution only exists from 2026-08-05 and lands null on roughly a third of
 * signups, so unattributed workspaces come back as their own `unattributed`
 * row rather than being dropped: the rows must sum to the signup count or they
 * will eventually be read as if they did.
 */
/**
 * One row of growth_heard_about (20261111150000_heard_about.sql): a
 * self-reported "how did you hear about MCPEmails" answer, or 'dismissed', with
 * the workspaces that gave it and how many of those have paid
 * (billing_funnel_by_workspace.paid_at). Internal owners excluded.
 */
export type GrowthHeardAboutRow = {
  answer: string;
  workspaces: number;
  paid: number;
};

export type GrowthChannelRow = {
  source: string;
  signups: number;
  activated: number;
  /** Active on more than one UTC day: the page's single definition of "returned". */
  returned: number;
  paying: number;
};

/**
 * PEOPLE, not workspaces. `growth_people_counts(p_days, internal…)`.
 *
 * Every other row shape in this file counts workspaces, which was right while
 * the two were interchangeable and is still very nearly true (324 users own
 * 325 workspaces). These count humans, because the kiosk headline asks the
 * human question and a workspace count would start answering it wrongly, with
 * no visible change, the day somebody creates a second workspace.
 *
 * Internal accounts are EXCLUDED here, unlike in `GrowthDailyRow`. There, our
 * own traffic is real load and belongs in a reliability denominator; here it
 * is simply not a customer. The dropped count comes back as `internal_users`
 * rather than vanishing.
 *
 * "Active" is a successful call by a workspace the user OWNS: `activity_log`
 * records a workspace, not the human who made the call, so the owner is the
 * finest grain honestly available.
 */
export type GrowthPeopleCountsRow = {
  /** External users who have ever signed up. Cumulative, all time. */
  total_users: number;
  /** External users who already existed `p_days` ago: the trend denominator. */
  total_users_prior: number;
  new_users: number;
  prev_new_users: number;
  active_users: number;
  prev_active_users: number;
  active_users_7d: number;
  /** Users who have ever reached a mailbox on any workspace they own. */
  activated_users: number;
  internal_users: number;
};

/**
 * Daily external signups and activations. `growth_user_signup_days(p_days, …)`.
 *
 * Gapless, so a quiet week is a run of zeroes rather than a hole. Unlike every
 * `activity_log`-derived series, this one is not subject to the 90 day purge:
 * both columns come from `users.created_at` and the durable
 * `workspaces.onboarding_value_activated_at`.
 */
export type GrowthUserSignupDayRow = {
  day: string;
  new_users: number;
  /** Users whose FIRST mailbox operation, on any workspace, was that day. */
  activated_users: number;
  /** Every external user created up to AND INCLUDING that day, not just in the window. */
  cumulative_users: number;
};

/**
 * One UTC day of external signups for the kiosk's today projection. The last
 * row is today, so far. `by_now` counts the day's signups that arrived before
 * the UTC time of day at `as_of`; see growth_signup_pace in the migration.
 */
export type GrowthSignupPaceRow = {
  day: string;
  new_users: number;
  by_now: number;
  as_of: string;
};

/**
 * The Free action allowance, one row of counts.
 * `growth_usage_cap_overview(p_window_days, p_internal_emails, p_internal_domains)`.
 *
 * The state counts are a snapshot of now, bucketed by the SAME rules as
 * `workspace_action_allowance()` (150 per UTC month, first 3 days uncounted,
 * exempt for every workspace that existed at launch) written set-based in
 * migration 20260912210000. Everything else is over the window. Internal
 * accounts are excluded in SQL, so these never include our own traffic.
 *
 * The funnel enters at a workspace's first refusal in the window and each
 * later rung is "has that event AFTER the refusal"; the rungs are not
 * required to be sequential, because the dashboard banner links straight to
 * checkout. The retention pair anchors capped workspaces at their first
 * refusal and uncapped ones from the same signup weeks at the end of their
 * grace week, and counts ANY call on a later UTC day within 7 days, refused
 * ones included.
 */
export type GrowthUsageCapOverviewRow = {
  /** Non-exempt Free, inside the first 3 days: nothing is counted yet. */
  in_grace: number;
  /** Counting, under 50% of the allowance. */
  under_half: number;
  /** 50% to 79%. */
  half: number;
  /** 80% to 99%: the warning email has been earned. */
  warn: number;
  /** At the allowance: every billable call is refused until the 1st. */
  capped: number;
  /** The five states above summed: every workspace the cap can reach. */
  metered: number;
  /** Existed at launch; never metered against Free. */
  exempt_early: number;
  /** Comped owner or a live support exemption. */
  exempt_support: number;
  refused_workspaces_window: number;
  refusals_window: number;
  /** Rows created in the window, whatever became of them. */
  email_80_queued: number;
  /** Rows sent in the window. */
  email_80_sent: number;
  email_100_queued: number;
  email_100_sent: number;
  email_pause_queued: number;
  email_pause_sent: number;
  funnel_capped: number;
  funnel_pricing_viewed: number;
  funnel_checkout_started: number;
  funnel_checkout_completed: number;
  capped_eligible: number;
  capped_retained: number;
  uncapped_eligible: number;
  uncapped_retained: number;
  /** Live triage rules with paused_reason = 'plan_limit' and a future paused_until. */
  rules_paused_now: number;
  workspaces_paused_now: number;
  /** automation_paused_limit emails created in the window: one per workspace per period. */
  pauses_window: number;
};

/** The allowance states a workspace can be in, as the SQL names them. */
export type GrowthUsageCapState =
  | 'exempt_early'
  | 'exempt_support'
  | 'paid'
  | 'grace'
  | 'under_half'
  | 'half'
  | 'warn'
  | 'capped';

/**
 * One Free workspace at or past half its allowance.
 * `growth_usage_cap_workspaces(p_internal_emails, p_internal_domains)`.
 *
 * NAMES A PERSON. `owner_email` is for the operator sub-page behind the
 * ADMIN_EMAILS session; the board band prints `owner_domain` at most, and the
 * wall kiosk reads neither. `owner_id` is the users.id the person page takes.
 */
export type GrowthUsageCapWorkspaceRow = {
  workspace_id: string;
  owner_id: string;
  owner_email: string | null;
  owner_domain: string | null;
  workspace_name: string | null;
  state: GrowthUsageCapState;
  used: number;
  cap: number | null;
  remaining: number | null;
  period_start: string;
  period_end: string;
  created_at: string;
  last_action_at: string | null;
  /** usage_limit_events since the period opened. */
  refusals: number;
  /** Comma-separated usage templates sent this period, null when none. */
  emails_sent: string | null;
  /** Comma-separated usage templates still pending this period, null when none. */
  emails_queued: string | null;
  paused_rules: number;
};

/**
 * One host the mail relay carried connections for, or one the relay registry
 * learned, over the window. `growth_mail_relay_hosts(p_days)`.
 *
 * Host names only: no address, credential or account. `last_failure` is the
 * refusal text the runtime recorded, already free of credentials.
 */
export type GrowthMailRelayHostRow = {
  host: string;
  protocol: 'imap' | 'smtp';
  /** In mail_relay_hosts and not expired. */
  learned: boolean;
  learned_source: 'auto' | 'manual' | null;
  first_learned_at: string | null;
  /** When an auto-learned host is next tried directly again. */
  learned_expires_at: string | null;
  /** Relay rescues counted toward learning (2 needed, 5+ minutes apart). Null when not a candidate. */
  candidate_rescues: number | null;
  /** True when the host was refused learning because it works directly. */
  candidate_refused: boolean | null;
  /** Direct successful calls in the last 7 days, as counted at the last rescue. */
  candidate_direct_successes: number | null;
  /** Comma-separated: listed, learned, fallback. Null when nothing was carried. */
  routes: string | null;
  connections: number;
  ok: number;
  relay_down: number;
  host_refused: number;
  avg_ms: number | null;
  last_at: string | null;
  last_failure_at: string | null;
  last_failure: string | null;
};

/** Relayed connections per UTC day, zero-filled. `growth_mail_relay_daily(p_days)`. */
export type GrowthMailRelayDayRow = {
  day: string;
  ok: number;
  relay_down: number;
  host_refused: number;
};

/**
 * One (period, client family) row of `growth_draft_card_stats`. Customer
 * workspaces only. See supabase/migrations/20261027120000_draft_events.sql.
 */
export type GrowthDraftCardStatsRow = {
  period: 'before' | 'after';
  family: 'claude' | 'claude_code' | 'chatgpt' | 'other';
  /** New drafts (create + reply), raw. */
  drafted: number;
  /** New drafts whose result carried the card (offered; whether it was drawn depends on the client). */
  drafted_card: number;
  saved: number;
  sent_card: number;
  sent_agent: number;
  deleted_card: number;
  deleted_agent: number;
  /** draft_editor_hide calls that turned the card off. */
  hidden: number;
  workspaces: number;
  card_workspaces: number;
  /** activity_log rows for draft* tools, and how many failed. Raw. */
  calls: number;
  errors: number;
  /**
   * Per draft: draft_lineage lines opened in the window. `lines` is raw; the
   * `w_` fields weight each workspace to at most 20 lines (50 tool calls).
   */
  lines: number;
  w_lines: number;
  /** Lines saved, sent or discarded in the card at any time. */
  w_touched: number;
  w_deleted: number;
  /** Lines at least 24 hours old, and of those, sent within 24 hours. */
  mature_lines: number;
  w_mature: number;
  w_sent_day: number;
  w_calls: number;
  w_errors: number;
  eligible_card: number;
  returned_card: number;
  eligible_plain: number;
  returned_plain: number;
  /**
   * The line counts again, only for workspaces that drafted through a key whose
   * tool list carried the card (api_keys.card_listed). Old connections loaded
   * before the release draw no card, so they are left out of "used the card".
   */
  lines_listed: number;
  w_lines_listed: number;
  w_touched_listed: number;
  /** The day-old counts again, for the same workspaces as lines_listed. */
  mature_listed: number;
  w_mature_listed: number;
  w_sent_day_listed: number;
};

/** Customer drafts per UTC day, zero-filled. `growth_draft_card_daily`. */
export type GrowthDraftCardDayRow = {
  day: string;
  drafted: number;
  saved: number;
  sent_card: number;
  sent_agent: number;
  hidden: number;
};

/** Who can get the card now. `growth_draft_card_reach`. */
export type GrowthDraftCardReachRow = {
  workspaces: number;
  enabled: number;
  hidden_workspaces: number;
  hidden_inboxes: number;
  enabled_inboxes: number;
};

/** growth_onboarding_arms: one arm of the onb_flow x onb_convert test, enrolled customers only. */
export type GrowthOnboardingArmRow = {
  flow: string;
  convert: string;
  assigned: number;
  first_assigned_at: string | null;
  mature_1d: number;
  inbox_1d: number;
  value_1d: number;
  mature_3d: number;
  draft_3d: number;
  mature_7d: number;
  habit_7d: number;
  mature_30d: number;
  paid_30d: number;
  paid_any: number;
  connect_ws: number;
  connect_failed_ws: number;
  completed: number;
};

/** growth_onboarding_steps: category null is the stage's total over every category. */
export type GrowthOnboardingStepRow = {
  flow: string;
  convert: string;
  stage: string;
  category: string | null;
  workspaces: number;
};

/** growth_onboarding_daily: new customer workspaces per UTC day and how many were enrolled. */
export type GrowthOnboardingDayRow = {
  day: string;
  created: number;
  flow_control: number;
  flow_new: number;
  convert_off: number;
  convert_on: number;
  mature_1d: number;
  value_1d: number;
};

/** growth_inbox_settings_daily: the inbox settings panel, one UTC day. */
export type GrowthInboxSettingsDayRow = {
  day: string;
  opens: number;
  open_workspaces: number;
  saves_ok: number;
  saves_failed: number;
  loads_failed: number;
};

/** growth_inbox_settings_breakdown: one (event, setting, outcome) group. */
export type GrowthInboxSettingsBreakdownRow = {
  event: 'panel_opened' | 'tab_viewed' | 'setting_saved' | 'load_failed';
  setting: string | null;
  outcome: 'success' | 'failure';
  events: number;
  workspaces: number;
};

/** One person in growth_mobile_usage's newest-first list. */
export type GrowthMobilePerson = {
  user_id: string;
  email: string;
  first_at: string;
  last_at: string;
  ios: boolean;
  android: boolean;
  /** Newest iPhone build seen. Android does not report one. */
  build: number | null;
  alerts: boolean;
  new_account: boolean;
};

/** growth_mobile_usage: customers with an app sign-in session since release. */
export type GrowthMobileUsage = {
  people: number;
  ios: number;
  android: number;
  active_1d: number;
  active_7d: number;
  new_accounts: number;
  alerts: number;
  first_at: string | null;
  /** People by the day of their first app sign-in; on both platforms counts as iPhone. */
  daily: { day: string; ios: number; android: number }[];
  recent: GrowthMobilePerson[];
};
