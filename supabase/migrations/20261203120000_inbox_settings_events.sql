-- Release health for the inbox settings side panel (dashboard, 2026-12).
--
-- One row per panel event, written by POST /api/analytics/inbox-settings-event
-- with the service role. Closed lists only: no inbox id, address, value or
-- free text, so a row says WHAT happened, never to which mailbox or with what.
--
--   panel_opened   the panel opened                 setting = null
--   tab_viewed     a tab was shown                  setting = the tab
--   setting_saved  a save finished                  setting = what, outcome
--   load_failed    a panel GET failed               setting = what
--
-- Read by the two growth_inbox_settings_* functions for /admin/growth.

CREATE TABLE IF NOT EXISTS public.inbox_settings_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  event        text NOT NULL,
  setting      text,
  outcome      text NOT NULL DEFAULT 'success',
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inbox_settings_events_event_check
    CHECK (event IN ('panel_opened', 'tab_viewed', 'setting_saved', 'load_failed')),
  CONSTRAINT inbox_settings_events_setting_check
    CHECK (setting IS NULL OR setting IN (
      -- tabs
      'overview', 'sending', 'review', 'access', 'advanced',
      -- saves and loads
      'sender_name', 'signature', 'review_mode', 'visibility', 'workspace_instructions',
      'draft_card', 'instructions', 'folders', 'send_as', 'connection_type'
    )),
  CONSTRAINT inbox_settings_events_outcome_check
    CHECK (outcome IN ('success', 'failure'))
);

CREATE INDEX IF NOT EXISTS inbox_settings_events_occurred_idx
  ON public.inbox_settings_events (occurred_at);
CREATE INDEX IF NOT EXISTS inbox_settings_events_workspace_day_idx
  ON public.inbox_settings_events (workspace_id, occurred_at);

-- Service role only: no policies, and no grants to the browser roles.
ALTER TABLE public.inbox_settings_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.inbox_settings_events FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- growth_inbox_settings_daily: one row per UTC day of the last p_days (at most
-- 120), oldest first, customers only (internal accounts excluded by the
-- workspace owner's address, as the other growth bands do).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.growth_inbox_settings_daily(integer, text[], text[]);
CREATE FUNCTION public.growth_inbox_settings_daily(
  p_days             integer,
  p_internal_emails  text[] DEFAULT '{}',
  p_internal_domains text[] DEFAULT '{}'
)
RETURNS TABLE (
  day             date,
  opens           bigint,
  open_workspaces bigint,
  saves_ok        bigint,
  saves_failed    bigint,
  loads_failed    bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH days AS (
    SELECT generate_series(
      (now() AT TIME ZONE 'UTC')::date - (GREATEST(LEAST(p_days, 120), 1) - 1),
      (now() AT TIME ZONE 'UTC')::date,
      interval '1 day'
    )::date AS day
  ),
  ev AS (
    SELECT (e.occurred_at AT TIME ZONE 'UTC')::date AS day, e.workspace_id, e.event, e.outcome
    FROM public.inbox_settings_events e
    JOIN public.workspaces w ON w.id = e.workspace_id
    LEFT JOIN public.users u ON u.id = w.owner_id
    WHERE e.occurred_at >= now() - make_interval(days => GREATEST(LEAST(p_days, 120), 1) + 1)
      AND NOT public.growth_is_internal_email(u.email, p_internal_emails, p_internal_domains)
  )
  SELECT d.day,
         count(*) FILTER (WHERE ev.event = 'panel_opened'),
         count(DISTINCT ev.workspace_id) FILTER (WHERE ev.event = 'panel_opened'),
         count(*) FILTER (WHERE ev.event = 'setting_saved' AND ev.outcome = 'success'),
         count(*) FILTER (WHERE ev.event = 'setting_saved' AND ev.outcome = 'failure'),
         count(*) FILTER (WHERE ev.event = 'load_failed')
  FROM days d
  LEFT JOIN ev ON ev.day = d.day
  GROUP BY d.day
  ORDER BY d.day;
$$;

-- ---------------------------------------------------------------------------
-- growth_inbox_settings_breakdown: counts per (event, setting, outcome) over
-- the window, customers only. Feeds "saves by setting" and "tabs used".
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.growth_inbox_settings_breakdown(integer, text[], text[]);
CREATE FUNCTION public.growth_inbox_settings_breakdown(
  p_days             integer,
  p_internal_emails  text[] DEFAULT '{}',
  p_internal_domains text[] DEFAULT '{}'
)
RETURNS TABLE (
  event      text,
  setting    text,
  outcome    text,
  events     bigint,
  workspaces bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.event, e.setting, e.outcome, count(*), count(DISTINCT e.workspace_id)
  FROM public.inbox_settings_events e
  JOIN public.workspaces w ON w.id = e.workspace_id
  LEFT JOIN public.users u ON u.id = w.owner_id
  WHERE e.occurred_at >= now() - make_interval(days => GREATEST(LEAST(p_days, 400), 1))
    AND NOT public.growth_is_internal_email(u.email, p_internal_emails, p_internal_domains)
  GROUP BY e.event, e.setting, e.outcome
  ORDER BY 4 DESC;
$$;

REVOKE ALL ON FUNCTION public.growth_inbox_settings_daily(integer, text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.growth_inbox_settings_daily(integer, text[], text[]) TO service_role;
REVOKE ALL ON FUNCTION public.growth_inbox_settings_breakdown(integer, text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.growth_inbox_settings_breakdown(integer, text[], text[]) TO service_role;
