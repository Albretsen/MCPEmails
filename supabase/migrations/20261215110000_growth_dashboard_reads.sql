-- Service-only aggregates. Count all billing history before joining owners so
-- the cohort includes workspaces that have never visited the pricing page.
CREATE OR REPLACE FUNCTION public.growth_billing_metrics(
  p_days integer, p_internal_emails text[], p_internal_domains text[]
)
RETURNS TABLE (
  pricing_viewed bigint, checkout_started bigint, checkout_completed bigint,
  abandoned bigint, checkout_failed bigint, portal_opened bigint,
  plan_upgraded bigint, plan_downgraded bigint, internal_excluded bigint,
  last_completed_at timestamptz, recent bigint, recent_paid bigint,
  total bigint, total_paid bigint
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $$
  WITH events AS (
    SELECT workspace_id,
      bool_or(stage = 'pricing_viewed' AND outcome IS DISTINCT FROM 'failure') AS viewed,
      bool_or(stage = 'checkout_started' AND outcome IS DISTINCT FROM 'failure') AS started,
      bool_or(stage = 'checkout_started' AND outcome = 'failure') AS failed,
      max(occurred_at) FILTER (WHERE stage = 'checkout_completed' AND outcome IS DISTINCT FROM 'failure') AS paid_at,
      bool_or(stage = 'billing_portal_opened' AND outcome IS DISTINCT FROM 'failure') AS portal,
      bool_or(stage = 'plan_upgraded' AND outcome = 'success') AS upgraded,
      bool_or(stage = 'plan_downgraded' AND outcome = 'success') AS downgraded
    FROM public.product_funnel_events
    WHERE stage IN ('pricing_viewed','checkout_started','checkout_completed',
                    'billing_portal_opened','plan_upgraded','plan_downgraded')
    GROUP BY workspace_id
  ), cohort AS MATERIALIZED (
    SELECT e.*, w.created_at >= now() - make_interval(days => p_days) AS in_window,
      public.growth_is_internal_email(trim(u.email), p_internal_emails, p_internal_domains) AS internal
    FROM public.workspaces w
    LEFT JOIN public.users u ON u.id = w.owner_id
    LEFT JOIN events e ON e.workspace_id = w.id
  )
  SELECT count(*) FILTER (WHERE viewed), count(*) FILTER (WHERE started),
    count(paid_at), count(*) FILTER (WHERE started AND paid_at IS NULL),
    count(*) FILTER (WHERE failed), count(*) FILTER (WHERE portal),
    count(*) FILTER (WHERE upgraded), count(*) FILTER (WHERE downgraded),
    (SELECT count(workspace_id) FROM cohort WHERE internal),
    max(paid_at), count(*) FILTER (WHERE in_window),
    count(paid_at) FILTER (WHERE in_window), count(*), count(paid_at)
  FROM cohort WHERE NOT internal;
$$;

-- One scan per live window, including exact totals outside the worst workspace.
-- The day summary needs no attribution and groups everything together.
CREATE OR REPLACE FUNCTION public.growth_call_window(p_since timestamptz, p_profile boolean)
RETURNS TABLE (
  calls bigint, successes bigint, errors bigint, affected bigint, worst_errors bigint,
  rest_calls bigint, rest_successes bigint, rest_errors bigint
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $$
  WITH traffic AS MATERIALIZED (
    SELECT CASE WHEN p_profile THEN workspace_id END AS ws, count(*) AS n,
      count(*) FILTER (WHERE status = 'success') AS ok,
      count(*) FILTER (WHERE status = 'error') AS bad
    FROM public.activity_log WHERE created_at >= p_since GROUP BY 1
  ), worst AS (
    SELECT ws FROM traffic WHERE ws IS NOT NULL AND bad > 0 ORDER BY bad DESC, ws LIMIT 1
  )
  SELECT coalesce(sum(n),0)::bigint, coalesce(sum(ok),0)::bigint, coalesce(sum(bad),0)::bigint,
    count(ws) FILTER (WHERE bad > 0), coalesce(max(bad) FILTER (WHERE ws IS NOT NULL),0),
    coalesce(sum(n) FILTER (WHERE ws <> (SELECT ws FROM worst)),0)::bigint,
    coalesce(sum(ok) FILTER (WHERE ws <> (SELECT ws FROM worst)),0)::bigint,
    coalesce(sum(bad) FILTER (WHERE ws <> (SELECT ws FROM worst)),0)::bigint
  FROM traffic;
$$;

REVOKE ALL ON FUNCTION public.growth_billing_metrics(integer,text[],text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.growth_call_window(timestamptz,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.growth_billing_metrics(integer,text[],text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.growth_call_window(timestamptz,boolean) TO service_role;
