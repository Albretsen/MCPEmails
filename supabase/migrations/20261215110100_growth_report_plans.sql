-- Keep existing signatures and grants. Prevent CTE inlining from repeating
-- exemption and usage subqueries for every reference in the cap state CASE.
CREATE OR REPLACE FUNCTION public.growth_usage_cap_states(p_internal_emails text[] DEFAULT '{}'::text[], p_internal_domains text[] DEFAULT '{}'::text[])
 RETURNS TABLE(workspace_id uuid, owner_id uuid, owner_email text, workspace_name text, plan text, created_at timestamp with time zone, state text, used integer, cap integer, remaining integer, period_start timestamp with time zone, period_end timestamp with time zone, grace_ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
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
  windowed AS (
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
      (
        SELECT count(*)::int
        FROM public.action_usage a
        WHERE a.workspace_id = wd.id
          AND a.billable
          AND a.meter_version = wd.meter_version
          AND a.occurred_at >= wd.period_start
          AND a.occurred_at <  wd.period_end
      ) AS used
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

-- Compute first-week habit with two bounded index probes per mature enrollee.
CREATE OR REPLACE FUNCTION public.growth_onboarding_arms(
  p_internal_emails  text[] DEFAULT '{}',
  p_internal_domains text[] DEFAULT '{}'
)
RETURNS TABLE (
  flow              text,
  convert           text,
  assigned          bigint,
  first_assigned_at timestamptz,
  mature_1d         bigint,
  inbox_1d          bigint,
  value_1d          bigint,
  mature_3d         bigint,
  draft_3d          bigint,
  mature_7d         bigint,
  habit_7d          bigint,
  mature_30d        bigint,
  paid_30d          bigint,
  paid_any          bigint,
  connect_ws        bigint,
  connect_failed_ws bigint,
  completed         bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH enrolled AS (
    SELECT w.id, w.created_at, w.onboarding_value_activated_at, w.onboarding_completed_at,
           COALESCE(f.variant_id, 'control') AS flow,
           COALESCE(c.variant_id, 'off') AS convert,
           LEAST(f.first_assigned_at, c.first_assigned_at) AS assigned_at
    FROM public.workspaces w
    LEFT JOIN public.users u ON u.id = w.owner_id
    LEFT JOIN public.experiment_assignments f
      ON f.experiment_key = 'onb_flow' AND f.subject_id = replace(w.id::text, '-', '')
    LEFT JOIN public.experiment_assignments c
      ON c.experiment_key = 'onb_convert' AND c.subject_id = replace(w.id::text, '-', '')
    WHERE (f.subject_id IS NOT NULL OR c.subject_id IS NOT NULL)
      AND NOT public.growth_is_internal_email(u.email, p_internal_emails, p_internal_domains)
  ),
  facts AS MATERIALIZED (
    SELECT e.*,
      (SELECT min(i.created_at) FROM public.inboxes i WHERE i.workspace_id = e.id) AS first_inbox_at,
      (SELECT min(d.occurred_at) FROM public.draft_events d
        WHERE d.workspace_id = e.id AND d.event = 'drafted') AS first_draft_at,
      -- Habit only needs two different UTC dates. Seek to the first
      -- success, then skip the rest of that date even for a very busy key.
      CASE WHEN e.created_at <= now() - interval '7 days' THEN EXISTS (
        SELECT 1 FROM public.activity_log a
        WHERE a.workspace_id = e.id AND a.status = 'success'
          AND a.created_at < e.created_at + interval '7 days'
          AND a.user_agent IS DISTINCT FROM 'mcp-emails-triage-runner'
          AND a.created_at >= (
            SELECT (date_trunc('day', first_call.created_at AT TIME ZONE 'UTC') + interval '1 day') AT TIME ZONE 'UTC'
            FROM public.activity_log first_call
            WHERE first_call.workspace_id = e.id AND first_call.status = 'success'
              AND first_call.created_at >= e.created_at
              AND first_call.created_at < e.created_at + interval '7 days'
              AND first_call.user_agent IS DISTINCT FROM 'mcp-emails-triage-runner'
            ORDER BY first_call.created_at LIMIT 1
          )
      ) END AS habit,
      (SELECT min(p.occurred_at) FROM public.product_funnel_events p
        WHERE p.workspace_id = e.id AND p.outcome = 'success'
          AND p.stage IN ('checkout_completed', 'pass_checkout_completed')) AS first_paid_at,
      EXISTS (SELECT 1 FROM public.product_funnel_events p
        WHERE p.workspace_id = e.id AND p.stage = 'inbox_connection') AS connect_attempts,
      EXISTS (SELECT 1 FROM public.product_funnel_events p
        WHERE p.workspace_id = e.id AND p.stage = 'inbox_connection' AND p.outcome = 'success') AS connect_ok
    FROM enrolled e
  )
  SELECT
    flow, convert,
    count(*),
    min(assigned_at),
    count(*) FILTER (WHERE created_at <= now() - interval '1 day'),
    count(*) FILTER (WHERE created_at <= now() - interval '1 day'
                       AND first_inbox_at < created_at + interval '1 day'),
    count(*) FILTER (WHERE created_at <= now() - interval '1 day'
                       AND onboarding_value_activated_at < created_at + interval '1 day'),
    count(*) FILTER (WHERE created_at <= now() - interval '3 days'),
    count(*) FILTER (WHERE created_at <= now() - interval '3 days'
                       AND first_draft_at < created_at + interval '3 days'),
    count(*) FILTER (WHERE created_at <= now() - interval '7 days'),
    count(*) FILTER (WHERE created_at <= now() - interval '7 days' AND habit),
    count(*) FILTER (WHERE created_at <= now() - interval '30 days'),
    count(*) FILTER (WHERE created_at <= now() - interval '30 days'
                       AND first_paid_at < created_at + interval '30 days'),
    count(*) FILTER (WHERE first_paid_at IS NOT NULL),
    count(*) FILTER (WHERE connect_attempts),
    count(*) FILTER (WHERE connect_attempts AND NOT connect_ok),
    count(*) FILTER (WHERE onboarding_completed_at IS NOT NULL)
  FROM facts
  GROUP BY flow, convert
  ORDER BY flow, convert;
$$;

-- Aggregate calls per key before joining customer and client metadata.
-- Preserve the workspace/family grouping before applying the weighting cap.
CREATE OR REPLACE FUNCTION public.growth_draft_card_stats(
  p_days             integer,
  p_release_at       timestamptz DEFAULT NULL,
  p_internal_emails  text[] DEFAULT '{}',
  p_internal_domains text[] DEFAULT '{}'
)
RETURNS TABLE (
  period          text,
  family          text,
  -- Raw event counts, as before.
  drafted         bigint,
  drafted_card    bigint,
  saved           bigint,
  sent_card       bigint,
  sent_agent      bigint,
  deleted_card    bigint,
  deleted_agent   bigint,
  hidden          bigint,
  workspaces      bigint,
  card_workspaces bigint,
  calls           bigint,
  errors          bigint,
  -- Per draft (draft_lineage lines opened in the window), each workspace
  -- weighted to at most 20 lines. `lines` is the raw count.
  lines           bigint,
  w_lines         numeric,
  w_touched       numeric,
  w_deleted       numeric,
  mature_lines    bigint,
  w_mature        numeric,
  w_sent_day      numeric,
  -- Tool calls, each workspace weighted to at most 50.
  w_calls         numeric,
  w_errors        numeric,
  eligible_card   bigint,
  returned_card   bigint,
  eligible_plain  bigint,
  returned_plain  bigint,
  -- The line counts again, only for workspaces that drafted through a key
  -- whose tool list carried the card (see the header).
  lines_listed    bigint,
  w_lines_listed  numeric,
  w_touched_listed numeric,
  mature_listed   bigint,
  w_mature_listed numeric,
  w_sent_day_listed numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH bounds AS (
    SELECT 'before'::text AS period,
           COALESCE(p_release_at, now()) - make_interval(days => GREATEST(LEAST(p_days, 90), 1)) AS t0,
           COALESCE(p_release_at, now()) AS t1
    UNION ALL
    SELECT 'after', GREATEST(p_release_at, now() - interval '90 days'), now()
    WHERE p_release_at IS NOT NULL AND p_release_at < now()
  ),
  customer AS (
    SELECT w.id
    FROM public.workspaces w
    JOIN public.users u ON u.id = w.owner_id
    WHERE NOT public.growth_is_internal_email(u.email, p_internal_emails, p_internal_domains)
  ),
  key_family AS (
    SELECT DISTINCT ON (c.api_key_id)
           c.api_key_id, public.growth_client_family(c.client_name) AS family
    FROM public.mcp_client_capabilities c
    ORDER BY c.api_key_id, c.last_seen DESC
  ),
  ev AS (
    SELECT b.period, COALESCE(kf.family, 'other') AS family,
           e.workspace_id, e.api_key_id, e.occurred_at, e.event, e.via_card, e.card_offered
    FROM bounds b
    JOIN public.draft_events e ON e.occurred_at >= b.t0 AND e.occurred_at < b.t1
    JOIN customer c ON c.id = e.workspace_id
    LEFT JOIN key_family kf ON kf.api_key_id = e.api_key_id
  ),
  counts AS (
    SELECT
      period, family,
      count(*) FILTER (WHERE event = 'drafted') AS drafted,
      count(*) FILTER (WHERE event = 'drafted' AND card_offered) AS drafted_card,
      count(*) FILTER (WHERE event = 'saved') AS saved,
      count(*) FILTER (WHERE event = 'sent' AND via_card) AS sent_card,
      count(*) FILTER (WHERE event = 'sent' AND NOT via_card) AS sent_agent,
      count(*) FILTER (WHERE event = 'deleted' AND via_card) AS deleted_card,
      count(*) FILTER (WHERE event = 'deleted' AND NOT via_card) AS deleted_agent,
      count(*) FILTER (WHERE event = 'hidden') AS hidden,
      count(DISTINCT workspace_id) FILTER (WHERE event = 'drafted') AS workspaces,
      count(DISTINCT workspace_id) FILTER (WHERE via_card) AS card_workspaces
    FROM ev
    GROUP BY period, family
  ),
  -- The family each workspace drafted with most in the window.
  ws_family AS (
    SELECT DISTINCT ON (period, workspace_id) period, workspace_id, family
    FROM ev
    WHERE event = 'drafted'
    GROUP BY period, workspace_id, family
    ORDER BY period, workspace_id, count(*) DESC, family
  ),
  -- Workspaces that drafted in the window through a key whose tool list
  -- carried the card.
  ws_listed AS (
    SELECT DISTINCT ev.period, ev.workspace_id
    FROM ev
    JOIN public.api_keys k ON k.id = ev.api_key_id
    WHERE ev.event = 'drafted' AND k.card_listed
  ),
  line_first AS (
    SELECT DISTINCT ON (l.line_id) l.line_id, l.workspace_id, l.written_at, l.written_by
    FROM public.draft_lineage l
    JOIN customer c ON c.id = l.workspace_id
    WHERE l.written_at >= (SELECT min(t0) FROM bounds)
    ORDER BY l.line_id, l.revision
  ),
  line_end AS (
    SELECT l.line_id, max(l.closed_at) AS closed_at, max(l.closed_reason) AS closed_reason
    FROM public.draft_lineage l
    WHERE l.line_id IN (SELECT line_id FROM line_first)
    GROUP BY l.line_id
  ),
  card_touched AS (
    SELECT DISTINCT e.line_id
    FROM public.draft_events e
    WHERE e.via_card AND e.line_id IS NOT NULL
  ),
  lines AS (
    SELECT b.period, COALESCE(wf.family, 'other') AS family, f.workspace_id,
           (f.written_at <= now() - interval '24 hours') AS mature,
           (le.closed_reason LIKE 'sent%' AND le.closed_at <= f.written_at + interval '24 hours') AS sent_day,
           (le.closed_reason = 'deleted') AS deleted,
           (ct.line_id IS NOT NULL) AS touched,
           (wl.workspace_id IS NOT NULL) AS listed
    FROM line_first f
    JOIN line_end le USING (line_id)
    JOIN bounds b ON f.written_at >= b.t0 AND f.written_at < b.t1
    LEFT JOIN ws_family wf ON wf.period = b.period AND wf.workspace_id = f.workspace_id
    LEFT JOIN card_touched ct ON ct.line_id = f.line_id
    LEFT JOIN ws_listed wl ON wl.period = b.period AND wl.workspace_id = f.workspace_id
    WHERE f.written_by = 'agent'
      AND f.written_at IS DISTINCT FROM le.closed_at
  ),
  lines_ws AS (
    SELECT period, family, workspace_id, listed,
           count(*) AS n,
           count(*) FILTER (WHERE touched) AS touched,
           count(*) FILTER (WHERE deleted) AS deleted,
           count(*) FILTER (WHERE mature) AS mature,
           count(*) FILTER (WHERE mature AND sent_day) AS sent_day
    FROM lines
    GROUP BY 1, 2, 3, 4
  ),
  lines_agg AS (
    SELECT period, family,
           sum(n) AS lines,
           sum(n * LEAST(1, 20.0 / n)) AS w_lines,
           sum(touched * LEAST(1, 20.0 / n)) AS w_touched,
           sum(deleted * LEAST(1, 20.0 / n)) AS w_deleted,
           sum(mature) AS mature_lines,
           sum(mature * LEAST(1, 20.0 / NULLIF(mature, 0))) AS w_mature,
           sum(sent_day * LEAST(1, 20.0 / NULLIF(mature, 0))) AS w_sent_day,
           sum(n) FILTER (WHERE listed) AS lines_listed,
           sum(n * LEAST(1, 20.0 / n)) FILTER (WHERE listed) AS w_lines_listed,
           sum(touched * LEAST(1, 20.0 / n)) FILTER (WHERE listed) AS w_touched_listed,
           sum(mature) FILTER (WHERE listed) AS mature_listed,
           sum(mature * LEAST(1, 20.0 / NULLIF(mature, 0))) FILTER (WHERE listed) AS w_mature_listed,
           sum(sent_day * LEAST(1, 20.0 / NULLIF(mature, 0))) FILTER (WHERE listed) AS w_sent_day_listed
    FROM lines_ws
    GROUP BY 1, 2
  ),
  calls_by_key AS MATERIALIZED (
    SELECT b.period, a.api_key_id, a.workspace_id,
           count(*) AS calls,
           count(*) FILTER (WHERE a.status = 'error') AS errors
    FROM bounds b
    JOIN public.activity_log a ON a.created_at >= b.t0 AND a.created_at < b.t1
    WHERE a.tool_name LIKE 'draft%'
      -- A card rereading a sent or discarded draft is not a failed call.
      AND NOT (a.tool_name = 'draft_read'
               AND COALESCE(a.error_code, '') IN ('draft_not_found', 'draft_already_sent', 'draft_discarded'))
    GROUP BY 1, 2, 3
  ),
  calls_ws AS (
    SELECT a.period, COALESCE(kf.family, 'other') AS family, a.workspace_id,
           sum(a.calls)::bigint AS calls, sum(a.errors)::bigint AS errors
    FROM calls_by_key a
    JOIN customer c ON c.id = a.workspace_id
    LEFT JOIN key_family kf ON kf.api_key_id = a.api_key_id
    GROUP BY 1, 2, 3
  ),
  calls AS (
    SELECT period, family,
           sum(calls) AS calls,
           sum(errors) AS errors,
           sum(calls * LEAST(1, 50.0 / calls)) AS w_calls,
           sum(errors * LEAST(1, 50.0 / calls)) AS w_errors
    FROM calls_ws
    GROUP BY 1, 2
  ),
  ws AS (
    SELECT period, family, workspace_id,
           min(occurred_at) FILTER (WHERE event = 'drafted') AS first_draft,
           bool_or(via_card) AS used_card
    FROM ev
    GROUP BY period, family, workspace_id
  ),
  returned AS (
    SELECT ws.period, ws.family,
           count(*) FILTER (WHERE ws.used_card) AS eligible_card,
           count(*) FILTER (WHERE ws.used_card AND r.back) AS returned_card,
           count(*) FILTER (WHERE NOT ws.used_card) AS eligible_plain,
           count(*) FILTER (WHERE NOT ws.used_card AND r.back) AS returned_plain
    FROM ws
    CROSS JOIN LATERAL (
      SELECT EXISTS (
        SELECT 1 FROM public.activity_log a
        WHERE a.workspace_id = ws.workspace_id
          AND a.created_at >= ws.first_draft + interval '7 days'
          AND a.created_at < ws.first_draft + interval '14 days'
      ) AS back
    ) r
    WHERE ws.first_draft IS NOT NULL AND ws.first_draft <= now() - interval '14 days'
    GROUP BY 1, 2
  )
  SELECT
    k.period, k.family,
    COALESCE(n.drafted, 0), COALESCE(n.drafted_card, 0),
    COALESCE(n.saved, 0), COALESCE(n.sent_card, 0), COALESCE(n.sent_agent, 0),
    COALESCE(n.deleted_card, 0), COALESCE(n.deleted_agent, 0), COALESCE(n.hidden, 0),
    COALESCE(n.workspaces, 0), COALESCE(n.card_workspaces, 0),
    COALESCE(cl.calls, 0), COALESCE(cl.errors, 0),
    COALESCE(li.lines, 0)::bigint, round(COALESCE(li.w_lines, 0), 2), round(COALESCE(li.w_touched, 0), 2),
    round(COALESCE(li.w_deleted, 0), 2), COALESCE(li.mature_lines, 0)::bigint,
    round(COALESCE(li.w_mature, 0), 2), round(COALESCE(li.w_sent_day, 0), 2),
    round(COALESCE(cl.w_calls, 0), 2), round(COALESCE(cl.w_errors, 0), 2),
    COALESCE(r.eligible_card, 0), COALESCE(r.returned_card, 0),
    COALESCE(r.eligible_plain, 0), COALESCE(r.returned_plain, 0),
    COALESCE(li.lines_listed, 0)::bigint, round(COALESCE(li.w_lines_listed, 0), 2),
    round(COALESCE(li.w_touched_listed, 0), 2),
    COALESCE(li.mature_listed, 0)::bigint, round(COALESCE(li.w_mature_listed, 0), 2),
    round(COALESCE(li.w_sent_day_listed, 0), 2)
  FROM (
    SELECT period, family FROM counts
    UNION SELECT period, family FROM calls
    UNION SELECT period, family FROM lines_agg
  ) k
  LEFT JOIN counts n USING (period, family)
  LEFT JOIN calls cl USING (period, family)
  LEFT JOIN lines_agg li USING (period, family)
  LEFT JOIN returned r USING (period, family)
  ORDER BY k.period, k.family;
$$;
