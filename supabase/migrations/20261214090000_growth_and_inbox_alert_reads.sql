-- A shared materialized bound made the date test a join filter after
-- scanning the whole billable index. Inline it, and aggregate per workspace
-- before counting, so the planner can use a hash aggregate without ordering
-- millions of rows for COUNT(DISTINCT). Keep the existing 64 MB work_mem.
CREATE OR REPLACE FUNCTION public.growth_usage_volume(
  p_days int DEFAULT 28,
  p_meter_version int DEFAULT 1
)
RETURNS TABLE (
  billable_actions bigint,
  billable_workspaces int,
  cap_hit_workspaces int,
  cap_rejections int,
  total_workspaces int
)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
SET work_mem = '64MB'
AS $$
  WITH bounds AS NOT MATERIALIZED (
    SELECT now() - make_interval(days => greatest(coalesce(p_days, 28), 1)) AS since
  ),
  per_workspace AS (
    SELECT a.workspace_id, sum(a.quantity) AS quantity
    FROM public.action_usage a, bounds b
    WHERE a.billable
      AND a.meter_version = p_meter_version
      AND a.occurred_at >= b.since
    GROUP BY a.workspace_id
  ),
  actions AS (
    SELECT coalesce(sum(quantity), 0)::bigint AS billable_actions,
           count(*)::int AS billable_workspaces
    FROM per_workspace
  ),
  rejections AS (
    SELECT
      count(DISTINCT l.workspace_id)::int AS cap_hit_workspaces,
      count(*)::int AS cap_rejections
    FROM public.usage_limit_events l, bounds b
    WHERE l.occurred_at >= b.since
  ),
  estate AS (
    SELECT count(*)::int AS total_workspaces
    FROM public.workspaces w
    WHERE w.deleted_at IS NULL
  )
  SELECT
    actions.billable_actions,
    actions.billable_workspaces,
    rejections.cap_hit_workspaces,
    rejections.cap_rejections,
    estate.total_workspaces
  FROM actions, rejections, estate;
$$;

-- Stop at the latest success using (workspace_id, created_at DESC). Give
-- the auth_failed scan an indexable lower bound as well as the lookback.
-- CREATE OR REPLACE retains the original service-only grants for both RPCs.
CREATE OR REPLACE FUNCTION public.inbox_alert_candidates(p_lookback_days integer DEFAULT 90)
RETURNS TABLE (
  inbox_id            uuid,
  workspace_id        uuid,
  owner_id            uuid,
  owner_email         text,
  plan                text,
  acquisition_locale  text,
  email_address       text,
  provider            text,
  service             text,
  imap_host           text,
  inbox_status        text,
  last_error          text,
  error_row_at        timestamptz,
  first_auth_failed_at timestamptz,
  last_auth_failed_at timestamptz,
  last_success_at     timestamptz,
  last_closed_at      timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH broken AS (
    SELECT i.id, i.workspace_id, w.owner_id, u.email AS owner_email, w.plan, w.acquisition_locale,
           i.email_address, i.provider, i.service, i.imap_host, i.status, i.last_error,
           CASE
             WHEN i.status = 'active'
               THEN nullif(substring(i.last_error FROM '\(Checked ([0-9T:.Z-]{20,30})\)$'), '')::timestamptz
             ELSE i.updated_at
           END AS error_row_at
      FROM public.inboxes i
      JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
      JOIN public.users u ON u.id = w.owner_id
      JOIN public.user_billing b ON b.user_id = w.owner_id
     WHERE i.deleted_at IS NULL
       AND i.parked_at IS NULL
       AND w.plan IN ('personal', 'solo', 'pro')
       AND b.subscription_status = 'active'
       AND u.email IS NOT NULL
       AND lower(u.email) NOT LIKE '%@mcpemails.com'
       AND lower(u.email) NOT LIKE '%@mcpemails.dev'
       AND lower(u.email) NOT LIKE 'bjellanda%'
       AND NOT EXISTS (
             SELECT 1 FROM public.internal_accounts ia
              WHERE lower(ia.email) = lower(u.email)
                 OR lower(ia.email) = regexp_replace(lower(u.email), '\+[^@]*@', '@')
           )
       AND (
             i.status = 'error'
             OR (i.status = 'active'
                 AND i.last_error LIKE 'The mail server refused this mailbox''s password. Reconnect this inbox to restore access. (Checked %')
           )
  )
  SELECT b.id, b.workspace_id, b.owner_id, b.owner_email, b.plan, b.acquisition_locale,
         b.email_address, b.provider, b.service, b.imap_host, b.status, b.last_error,
         b.error_row_at, af.first_at, af.last_at, ok.last_at, cl.last_closed_at
    FROM broken b
    LEFT JOIN LATERAL (
      SELECT a.created_at AS last_at
        FROM public.activity_log a
       WHERE a.workspace_id = b.workspace_id
         AND a.inbox_id = b.id
         AND a.status = 'success'
         AND a.created_at >= now() - make_interval(days => p_lookback_days)
       ORDER BY a.created_at DESC LIMIT 1
    ) ok ON true
    LEFT JOIN LATERAL (
      SELECT max(s.closed_at) AS last_closed_at
        FROM public.inbox_alert_sends s
       WHERE s.inbox_id = b.id
         AND s.closed_at IS NOT NULL
    ) cl ON true
    LEFT JOIN LATERAL (
      SELECT min(a.created_at) AS first_at, max(a.created_at) AS last_at
        FROM public.activity_log a
       WHERE a.workspace_id = b.workspace_id
         AND a.inbox_id = b.id
         AND a.error_code = 'auth_failed'
         AND a.created_at >= now() - make_interval(days => p_lookback_days)
         -- After the last success and after the last break we saw end:
         -- GREATEST ignores NULLs, so either alone is enough.
         AND a.created_at > coalesce(greatest(ok.last_at, cl.last_closed_at), '-infinity'::timestamptz)
    ) af ON true;
$$;
