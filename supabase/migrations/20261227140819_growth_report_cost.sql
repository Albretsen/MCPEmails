-- Reduce cold Growth board work without caching another snapshot or changing
-- the public RPCs. Keep the existing grants and the statement timeout.
BEGIN;

-- The inlined address expression used to repeat the regex for each entry in
-- the exclusion list. Normalize once per owner. Match both forms, including
-- an explicitly listed tagged address, and keep the domain LIKE semantics.
CREATE OR REPLACE FUNCTION public.growth_is_internal_email(
  p_email text, p_internal_emails text[], p_internal_domains text[]
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  addr text := lower(p_email);
  bare text;
  item text;
BEGIN
  IF addr IS NULL OR addr = '' THEN RETURN false; END IF;
  IF strpos(addr, '+') > 0 THEN
    bare := regexp_replace(addr, '\+[^@]*@', '@');
  END IF;
  FOREACH item IN ARRAY coalesce(p_internal_emails, '{}') LOOP
    IF lower(item) IN (addr, bare) THEN RETURN true; END IF;
  END LOOP;
  FOREACH item IN ARRAY coalesce(p_internal_domains, '{}') LOOP
    IF addr LIKE '%' || lower(item) THEN RETURN true; END IF;
  END LOOP;
  RETURN false;
END;
$$;

-- Only the public states RPC needs monthly usage for paid and exempt rows.
-- Keep one copy of the state rules. For the two reports, return NULL for
-- unused counts, retaining these rows for exemption totals and paused rules.
CREATE OR REPLACE FUNCTION private.growth_usage_cap_states(
  p_internal_emails text[], p_internal_domains text[], p_full_usage boolean
)
 RETURNS TABLE(workspace_id uuid, owner_id uuid, owner_email text, workspace_name text, plan text, created_at timestamp with time zone, state text, used integer, cap integer, remaining integer, period_start timestamp with time zone, period_end timestamp with time zone, grace_ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH consts AS (
    -- MUST equal c_free_cap and c_meter_version in
    -- workspace_action_allowance(); grace comes from free_action_grace_ends_at().
    SELECT 150::int AS free_cap, 1::int AS meter_version
  ),
  month AS (
    SELECT
      date_trunc('month', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc' AS starts,
      (date_trunc('month', now() AT TIME ZONE 'utc') + interval '1 month') AT TIME ZONE 'utc' AS ends
  ),
  scoped AS MATERIALIZED (
    SELECT
      w.id,
      w.owner_id,
      u.email AS owner_email,
      w.display_name,
      coalesce(w.plan, 'free') AS plan,
      w.created_at,
      w.free_action_cap_exempt AS early,
      EXISTS (
        SELECT 1 FROM public.user_usage_entitlements e
        WHERE e.user_id = w.owner_id
          AND e.kind = 'comped_scale'
          AND (e.expires_at IS NULL OR e.expires_at > now())
      ) AS comped,
      EXISTS (
        SELECT 1 FROM public.workspace_usage_exemptions x
        WHERE x.workspace_id = w.id
          AND x.revoked_at IS NULL
          AND (x.expires_at IS NULL OR x.expires_at > now())
      ) AS exempted
    FROM public.workspaces w
    JOIN public.users u ON u.id = w.owner_id
    WHERE w.deleted_at IS NULL
      AND NOT public.growth_is_internal_email(u.email, p_internal_emails, p_internal_domains)
  ),
  windowed AS MATERIALIZED (
    SELECT
      s.*,
      (s.early OR s.comped OR s.exempted) AS exempt,
      c.free_cap,
      c.meter_version,
      m.ends AS period_end,
      CASE WHEN s.plan = 'free' AND NOT (s.early OR s.comped OR s.exempted)
        THEN public.free_action_grace_ends_at(s.created_at) END AS grace_ends_at,
      -- Exempt and paid rows report the plain month so `used` still means
      -- something on the sub-page; the metered Free window opens after grace
      -- and never after the month ends.
      CASE WHEN s.plan = 'free' AND NOT (s.early OR s.comped OR s.exempted)
        THEN LEAST(GREATEST(m.starts, public.free_action_grace_ends_at(s.created_at)), m.ends)
        ELSE m.starts END AS period_start
    FROM scoped s
    CROSS JOIN consts c
    CROSS JOIN month m
  ),
  counted AS MATERIALIZED (
    SELECT
      wd.*,
      CASE WHEN p_full_usage OR (wd.plan = 'free' AND NOT wd.exempt) THEN (
        SELECT count(*)::int
        FROM public.action_usage a
        WHERE a.workspace_id = wd.id
          AND a.billable
          AND a.meter_version = wd.meter_version
          AND a.occurred_at >= wd.period_start
          AND a.occurred_at <  wd.period_end
      ) END AS used
    FROM windowed wd
  )
  SELECT
    c.id            AS workspace_id,
    c.owner_id,
    c.owner_email,
    c.display_name  AS workspace_name,
    c.plan,
    c.created_at,
    CASE
      WHEN c.early                          THEN 'exempt_early'
      WHEN c.exempt                         THEN 'exempt_support'
      WHEN c.plan <> 'free'                 THEN 'paid'
      WHEN now() < c.grace_ends_at          THEN 'grace'
      WHEN c.used >= c.free_cap             THEN 'capped'
      WHEN c.used * 100 >= c.free_cap * 80  THEN 'warn'
      WHEN c.used * 100 >= c.free_cap * 50  THEN 'half'
      ELSE 'under_half'
    END AS state,
    c.used,
    CASE WHEN c.plan = 'free' AND NOT c.exempt THEN c.free_cap END AS cap,
    CASE WHEN c.plan = 'free' AND NOT c.exempt THEN GREATEST(c.free_cap - c.used, 0) END AS remaining,
    c.period_start,
    c.period_end,
    c.grace_ends_at
  FROM counted c;
$function$;

REVOKE ALL ON FUNCTION private.growth_usage_cap_states(text[], text[], boolean)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.growth_usage_cap_states(p_internal_emails text[] DEFAULT '{}'::text[], p_internal_domains text[] DEFAULT '{}'::text[])
 RETURNS TABLE(workspace_id uuid, owner_id uuid, owner_email text, workspace_name text, plan text, created_at timestamp with time zone, state text, used integer, cap integer, remaining integer, period_start timestamp with time zone, period_end timestamp with time zone, grace_ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT * FROM private.growth_usage_cap_states(p_internal_emails, p_internal_domains, true);
$function$;

-- Change only the source of states, leaving the funnel, retention anchors,
-- ordering and roster details intact. Fail closed if a caller has drifted.
DO $migration$
DECLARE
  fn regprocedure;
  src text;
  old_call constant text := 'public.growth_usage_cap_states(p_internal_emails, p_internal_domains)';
  new_call constant text := 'private.growth_usage_cap_states(p_internal_emails, p_internal_domains, false)';
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.growth_usage_cap_overview(integer,text[],text[])'::regprocedure,
    'public.growth_usage_cap_workspaces(text[],text[])'::regprocedure
  ] LOOP
    src := pg_get_functiondef(fn);
    IF position(new_call IN src) > 0 THEN CONTINUE; END IF;
    IF position(old_call IN src) = 0 THEN
      RAISE EXCEPTION 'Unexpected usage cap lookup in %', fn;
    END IF;
    EXECUTE replace(src, old_call, new_call);
  END LOOP;
END;
$migration$;

-- DISTINCT ON can project growth_client_family before sorting, running the
-- classifier on every historical handshake. Select the same latest name per
-- key first, then classify the survivors once for both events and calls.
DO $migration$
DECLARE
  src text := pg_get_functiondef('public.growth_draft_card_stats(integer,timestamptz,text[],text[])'::regprocedure);
  old_cte constant text := $old$  key_family AS (
    SELECT DISTINCT ON (c.api_key_id)
           c.api_key_id, public.growth_client_family(c.client_name) AS family
    FROM public.mcp_client_capabilities c
    ORDER BY c.api_key_id, c.last_seen DESC
  ),$old$;
  new_cte constant text := $new$  latest_client AS MATERIALIZED (
    SELECT DISTINCT ON (c.api_key_id) c.api_key_id, c.client_name
    FROM public.mcp_client_capabilities c
    ORDER BY c.api_key_id, c.last_seen DESC
  ),
  key_family AS MATERIALIZED (
    SELECT api_key_id, public.growth_client_family(client_name) AS family
    FROM latest_client
  ),$new$;
BEGIN
  IF position(new_cte IN src) > 0 THEN RETURN; END IF;
  IF position(old_cte IN src) = 0 THEN
    RAISE EXCEPTION 'Unexpected client family lookup in growth_draft_card_stats';
  END IF;
  EXECUTE replace(src, old_cte, new_cte);
END;
$migration$;

CREATE OR REPLACE FUNCTION public.growth_daily_metrics(p_days integer)
 RETURNS TABLE(day date, new_workspaces integer, technical_activations integer, value_activations integer, active_7d integer, active_28d integer, calls integer, successes integer, errors integer, rate_limited integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
 SET work_mem TO '64MB'
AS $function$
  WITH bounds AS (
    SELECT
      (now() AT TIME ZONE 'utc')::date AS last_day,
      (now() AT TIME ZONE 'utc')::date - (greatest(coalesce(p_days, 28), 1) - 1) AS first_day
  ),
  series AS (
    SELECT b.first_day + offsets.n AS day
    FROM bounds b,
         generate_series(0, greatest(coalesce(p_days, 28), 1) - 1) AS offsets(n)
  ),
  -- Read 27 days further back than the window so the 28-day rolling count is
  -- already complete on the window's first day rather than ramping up.
  activity AS (
    SELECT d.workspace_id, d.day, d.calls, d.successes, d.errors, d.rate_limited
    FROM public.growth_activity_daily d, bounds b
    WHERE d.day >= b.first_day - 27
      AND d.day <= b.last_day
  ),
  call_totals AS (
    SELECT
      act.day AS day,
      sum(act.calls) AS calls,
      sum(act.successes) AS successes,
      sum(act.errors) AS errors,
      sum(act.rate_limited) AS rate_limited
    FROM activity act, bounds b
    WHERE act.day >= b.first_day
    GROUP BY act.day
  ),
  -- Each success day contributes one active workspace until the next
  -- success takes over or the window expires. These half-open intervals
  -- never overlap for a workspace, so running totals count it exactly once.
  active_days AS (
    SELECT workspace_id, day,
           lead(day) OVER (PARTITION BY workspace_id ORDER BY day) AS next_day
    FROM activity WHERE successes > 0
  ),
  changes AS (
    SELECT d.day, sum(d.delta7) AS delta7, sum(d.delta28) AS delta28
    FROM active_days a
    CROSS JOIN LATERAL (VALUES
      (a.day,                        1,  1),
      (least(a.day + 7, a.next_day), -1,  0),
      (least(a.day + 28, a.next_day), 0, -1)
    ) d(day, delta7, delta28)
    GROUP BY d.day
  ),
  rolling AS (
    -- Include the lookback days in the sums before selecting report days.
    -- Series also contributes quiet days with no starts or expirations.
    SELECT day,
           sum(coalesce(delta7, 0)) OVER (ORDER BY day) AS active_7d,
           sum(coalesce(delta28, 0)) OVER (ORDER BY day) AS active_28d
    FROM series FULL JOIN changes USING (day)
  ),
  signups AS (
    SELECT (w.created_at AT TIME ZONE 'utc')::date AS day, count(*) AS n
    FROM public.workspaces w
    WHERE w.deleted_at IS NULL
    GROUP BY 1
  ),
  -- Activation days come from the durable onboarding columns, not from
  -- re-deriving a first call out of activity_log, which is purged at 90 days.
  technical AS (
    SELECT (w.onboarding_technical_activated_at AT TIME ZONE 'utc')::date AS day, count(*) AS n
    FROM public.workspaces w
    WHERE w.deleted_at IS NULL AND w.onboarding_technical_activated_at IS NOT NULL
    GROUP BY 1
  ),
  value_act AS (
    SELECT (w.onboarding_value_activated_at AT TIME ZONE 'utc')::date AS day, count(*) AS n
    FROM public.workspaces w
    WHERE w.deleted_at IS NULL AND w.onboarding_value_activated_at IS NOT NULL
    GROUP BY 1
  )
  SELECT
    s.day,
    coalesce(sg.n, 0)::int,
    coalesce(tech.n, 0)::int,
    coalesce(val.n, 0)::int,
    coalesce(r.active_7d, 0)::int,
    coalesce(r.active_28d, 0)::int,
    coalesce(ct.calls, 0)::int,
    coalesce(ct.successes, 0)::int,
    coalesce(ct.errors, 0)::int,
    coalesce(ct.rate_limited, 0)::int
  FROM series s
  LEFT JOIN rolling r ON r.day = s.day
  LEFT JOIN call_totals ct ON ct.day = s.day
  LEFT JOIN signups sg ON sg.day = s.day
  LEFT JOIN technical tech ON tech.day = s.day
  LEFT JOIN value_act val ON val.day = s.day
  ORDER BY s.day;
$function$;

COMMIT;
