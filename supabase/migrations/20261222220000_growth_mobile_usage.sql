-- Mobile app usage for /admin/growth, read from data that already exists.
--
-- The app's optional setup statistics are opt-in and carry no identity, so
-- they can never say how many people use the app. Auth sessions can: the
-- native networking stack names itself in auth.sessions.user_agent, on
-- sign-in and again on every token refresh:
--   iPhone   MCPEmails/<build> CFNetwork/... Darwin/...
--   Android  okhttp/<version>   (carries no build number)
-- Nothing new is collected or stored. The raw user agent and IP address stay
-- in the auth schema; only the platform and the build number leave it.
--
-- WHAT IT CANNOT SEE. Signing out deletes the session, so somebody who signed
-- in once and signed out again drops out of these counts. People who open the
-- app without signing in never appear. The numbers are therefore a floor.
--
-- p_since is the public release. An account with an app session from before it
-- is a tester or a store reviewer and is left out, as are internal accounts
-- and the example.com accounts made for store review.
CREATE FUNCTION public.growth_mobile_usage(
  p_days             integer,
  p_since            timestamptz,
  p_internal_emails  text[] DEFAULT '{}',
  p_internal_domains text[] DEFAULT '{}'
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_alerts uuid[] := '{}';
BEGIN
  -- Created only where the production push migration ran.
  IF to_regclass('mobile_push_private.device') IS NOT NULL THEN
    SELECT coalesce(array_agg(DISTINCT d.owner_id), '{}') INTO v_alerts
    FROM mobile_push_private.device d WHERE d.expires > now();
  END IF;

  RETURN (
  WITH app AS MATERIALIZED (
    SELECT s.user_id, s.created_at,
           greatest(s.created_at, s.refreshed_at AT TIME ZONE 'UTC') AS seen_at,
           CASE WHEN s.user_agent LIKE 'MCPEmails/%' THEN 'ios' ELSE 'android' END AS platform,
           substring(s.user_agent FROM '^MCPEmails/([0-9]{1,9}) ')::int AS build
    FROM auth.sessions s
    WHERE s.user_agent LIKE 'MCPEmails/%' OR s.user_agent LIKE 'okhttp/%'
  ), people AS MATERIALIZED (
    SELECT a.user_id, u.email, u.created_at AS joined_at,
           min(a.created_at) AS first_at,
           max(a.seen_at) AS last_at,
           bool_or(a.platform = 'ios') AS ios,
           bool_or(a.platform = 'android') AS android,
           max(a.build) AS build,
           a.user_id = ANY (v_alerts) AS alerts
    FROM app a
    JOIN public.users u ON u.id = a.user_id AND u.deleted_at IS NULL
    WHERE NOT public.growth_is_internal_email(u.email, p_internal_emails, p_internal_domains)
      AND lower(u.email) NOT LIKE '%@example.com'
    GROUP BY a.user_id, u.email, u.created_at
    HAVING min(a.created_at) >= p_since
  ), days AS (
    SELECT generate_series(
      greatest((now() AT TIME ZONE 'UTC')::date - (greatest(least(p_days, 120), 1) - 1),
               (p_since AT TIME ZONE 'UTC')::date),
      (now() AT TIME ZONE 'UTC')::date, interval '1 day')::date AS day
  )
  SELECT jsonb_build_object(
    'people',       (SELECT count(*) FROM people),
    'ios',          (SELECT count(*) FROM people WHERE ios),
    'android',      (SELECT count(*) FROM people WHERE android),
    'active_1d',    (SELECT count(*) FROM people WHERE last_at >= now() - interval '1 day'),
    'active_7d',    (SELECT count(*) FROM people WHERE last_at >= now() - interval '7 days'),
    -- Joined within the hour before their first app sign-in: the app brought them.
    'new_accounts', (SELECT count(*) FROM people WHERE joined_at >= first_at - interval '1 hour'),
    'alerts',       (SELECT count(*) FROM people WHERE alerts),
    'first_at',     (SELECT min(first_at) FROM people),
    'daily', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day,
                'ios', (SELECT count(*) FROM people p WHERE p.ios AND (p.first_at AT TIME ZONE 'UTC')::date = d.day),
                'android', (SELECT count(*) FROM people p WHERE NOT p.ios AND (p.first_at AT TIME ZONE 'UTC')::date = d.day)
              ) ORDER BY d.day), '[]'::jsonb) FROM days d),
    'recent', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.first_at DESC), '[]'::jsonb) FROM (
                SELECT user_id, email, first_at, last_at, ios, android, build, alerts,
                       joined_at >= first_at - interval '1 hour' AS new_account
                FROM people ORDER BY first_at DESC LIMIT 25) r)
  ));
END $$;

REVOKE ALL ON FUNCTION public.growth_mobile_usage(integer, timestamptz, text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.growth_mobile_usage(integer, timestamptz, text[], text[]) TO service_role;
NOTIFY pgrst, 'reload schema';
