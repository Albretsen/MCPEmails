-- ============================================================================
-- 2026-12-23: one phone notice when an inbox's sign-in breaks.
-- 20261223110000_connection_notices
--
-- WHO AND WHEN lives here. Delivery (devices, quiet hours, app version, the
-- last health check) is public.enqueue_mobile_notice(). Until that function
-- exists this only keeps track of breaks and queues nothing.
--
--   1. connection_refused(): the provider itself refused the sign-in, and a
--      reconnect fixes it. The rule of isProviderSideBreak() in
--      apps/web/src/lib/retention/inbox-alert.ts, which decides the emails.
--      Timeouts and network failures never set either signal.
--      apps/web/src/lib/mobile/connection.test.ts pins the two copies together.
--
--   2. connection_breaks: one row per inbox that is broken now, dated from the
--      sweep that first saw it. The row goes when the inbox works, is removed
--      or is parked, so a later break is a new one. updated_at and the marker
--      cannot date a break: both move on every failed call.
--
--   3. queue_connection_notices(), every ten minutes.
--
-- THE ORDER, so nobody hears about one break twice in the same hours:
--   * 2 h, seen broken by every sweep since: the notice. Someone changing a
--     password usually reconnects well before that.
--   * after 12 h: too late. The first email (inbox-alert.ts) goes out at 24 h
--     at the earliest and the second five days later. Neither is changed, and
--     neither ever depends on a notice.
--   * a notice is skipped when an email already covers the break: an alert on
--     record, or an automation on this inbox that has stopped, or will stop,
--     within a day (apps/web/src/lib/billing/automation-off-notice.ts).
--   * quiet hours can hold a queued notice for 10 hours at most, and
--     connection_notice_clear() is asked again right before it is sent.
--
-- THE EXPERIMENT. inbox_broken_alert compares paid workspaces that get the
-- emails with paid workspaces that hear nothing. While it is not concluded, no
-- notice goes to a paid workspace, to an assigned one, or to a person who owns
-- either. A missing experiment row counts as running.
--
-- mcp-server reads none of this, so self-host/db/00-schema.sql is unchanged.
-- Forward-only. Apply with `npx supabase db query --linked -f <file>` and
-- `npx supabase migration repair --status applied 20261223110000 --linked`.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.connection_refused(p_status text, p_error text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(CASE p_status
    WHEN 'active' THEN p_error ~ '^The mail server refused this mailbox''s password\. Reconnect this inbox to restore access\. \(Checked [0-9T:.Z-]{20,30}\)$'
    WHEN 'error' THEN btrim(p_error) <> ''
      AND p_error NOT LIKE 'This Microsoft account has no Outlook / Exchange Online mailbox%'
      AND p_error NOT LIKE 'Microsoft accepted the sign-in but refused access to this mailbox%'
  END, false);
$$;

CREATE TABLE IF NOT EXISTS public.connection_breaks (
  inbox_id    uuid PRIMARY KEY REFERENCES public.inboxes(id) ON DELETE CASCADE,
  started_at  timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz
);

COMMENT ON TABLE public.connection_breaks IS
  'Inboxes whose sign-in the provider refuses right now, dated by the sweep that first saw it. '
  'Kept by queue_connection_notices(). 20261223110000_connection_notices.sql.';

ALTER TABLE public.connection_breaks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.connection_breaks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.connection_breaks TO service_role;

-- Inboxes already broken today are old news: dated past the notice window.
INSERT INTO public.connection_breaks (inbox_id, started_at)
SELECT i.id, now() - interval '1 day'
  FROM public.inboxes i
 WHERE i.deleted_at IS NULL AND i.parked_at IS NULL
   AND public.connection_refused(i.status, i.last_error)
ON CONFLICT DO NOTHING;

-- Whether a phone notice about this inbox still keeps clear of the emails and
-- the experiment, for this person. Asked when it is queued, and again by
-- mobile_notice() right before delivery, up to 10 hours later (quiet hours).
-- p_clock: how old the first refused call may be before the first email, 24
-- hours after it, is too close.
CREATE OR REPLACE FUNCTION public.connection_notice_clear(
  p_inbox uuid, p_user uuid, p_clock interval DEFAULT interval '12 hours')
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT FROM public.inboxes i
      JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
      JOIN public.workspace_members r ON r.workspace_id = w.id AND r.user_id = p_user
     WHERE i.id = p_inbox
       AND NOT (NOT EXISTS (
             SELECT FROM public.experiments WHERE key = 'inbox_broken_alert' AND status = 'concluded')
           AND EXISTS (
             SELECT FROM public.workspaces x
              WHERE (x.id = w.id OR x.owner_id = r.user_id)
                AND x.deleted_at IS NULL
                AND (x.plan <> 'free' OR EXISTS (
                      SELECT FROM public.experiment_assignments a
                       WHERE a.experiment_key = 'inbox_broken_alert'
                         AND a.subject_id = replace(x.id::text, '-', '')))))
       -- An alert email is already on record for this outage.
       AND NOT EXISTS (
             SELECT FROM public.inbox_alert_sends s
              WHERE s.inbox_id = i.id AND s.closed_at IS NULL)
       -- The emails date a break from the first refused call. When that is
       -- further back than ours, the first email could follow too closely.
       AND (w.plan = 'free' OR NOT EXISTS (
             SELECT FROM public.activity_log a
              WHERE a.inbox_id = i.id AND a.workspace_id = w.id
                AND a.error_code = 'auth_failed'
                AND a.created_at < now() - p_clock
                AND a.created_at > now() - interval '90 days'
                AND NOT EXISTS (
                      SELECT FROM public.activity_log ok
                       WHERE ok.inbox_id = a.inbox_id AND ok.workspace_id = w.id
                         AND ok.status = 'success' AND ok.created_at > a.created_at)))
       -- "Your automation has switched itself off" goes to the workspace owner
       -- after five failed runs in a row.
       AND NOT (r.user_id = w.owner_id AND EXISTS (
             SELECT FROM public.triage_rules t
              WHERE t.inbox_id = i.id AND t.deleted_at IS NULL
                AND CASE WHEN t.enabled
                      THEN coalesce(t.paused_until, '-infinity') <= now()
                       AND greatest(5 - t.consecutive_failures, 1) * t.interval_minutes < 1440
                      ELSE t.disabled_reason LIKE 'Automatically disabled%'
                       AND t.updated_at > now() - interval '24 hours' END))
       -- A failed rule forward has its own email to owners and admins.
       AND NOT (r.role IN ('owner', 'admin') AND EXISTS (
             SELECT FROM public.forward_approval_notices n
               JOIN public.triage_rules t ON t.id = n.triage_rule_id
              WHERE t.inbox_id = i.id AND n.kind = 'failed'
                AND n.created_at > now() - interval '24 hours')));
$$;

CREATE OR REPLACE FUNCTION public.queue_connection_notices()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_due   record;
  v_count integer := 0;
BEGIN
  DELETE FROM public.connection_breaks b
   WHERE NOT EXISTS (
     SELECT FROM public.inboxes i
      WHERE i.id = b.inbox_id AND i.deleted_at IS NULL AND i.parked_at IS NULL
        AND public.connection_refused(i.status, i.last_error));

  INSERT INTO public.connection_breaks (inbox_id)
  SELECT i.id FROM public.inboxes i
   WHERE i.deleted_at IS NULL AND i.parked_at IS NULL
     AND public.connection_refused(i.status, i.last_error)
  ON CONFLICT DO NOTHING;

  IF to_regprocedure('public.enqueue_mobile_notice(text,uuid,uuid,uuid,text)') IS NULL THEN
    RETURN 0;
  END IF;

  -- One person per break, who can fix it: whoever connected the inbox, or the
  -- workspace owner for a company inbox that person no longer manages.
  FOR v_due IN
    SELECT b.inbox_id, b.started_at, i.workspace_id, r.user_id
      FROM public.connection_breaks b
      JOIN public.inboxes i ON i.id = b.inbox_id
      JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
      CROSS JOIN LATERAL (
        SELECT m.user_id
          FROM public.workspace_members m
          JOIN public.users u ON u.id = m.user_id AND u.deleted_at IS NULL
         WHERE m.workspace_id = w.id
           AND CASE WHEN i.visibility = 'private'
                 THEN m.user_id = i.owner_user_id AND m.role IN ('owner', 'admin', 'member')
                 ELSE m.role IN ('owner', 'admin') AND m.user_id IN (i.owner_user_id, w.owner_id) END
         ORDER BY m.user_id IS NOT DISTINCT FROM i.owner_user_id DESC
         LIMIT 1
      ) r
     WHERE b.notified_at IS NULL
       AND b.started_at <= now() - interval '2 hours'
       AND b.started_at > now() - interval '12 hours'
       AND public.connection_notice_clear(b.inbox_id, r.user_id)
  LOOP
    -- False means nothing was queued (no phone, or already queued). It is
    -- asked again until the window closes. The key makes repeats harmless.
    BEGIN
      IF public.enqueue_mobile_notice('connection', v_due.user_id, v_due.workspace_id, v_due.inbox_id,
           'connection:' || v_due.inbox_id || ':' || extract(epoch FROM v_due.started_at)::bigint) THEN
        UPDATE public.connection_breaks SET notified_at = now() WHERE inbox_id = v_due.inbox_id;
        v_count := v_count + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'queue_connection_notices: notice not queued (%)', SQLSTATE;
    END;
  END LOOP;
  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.queue_connection_notices() IS
  'Tracks broken inbox sign-ins and queues at most one phone notice per break, 2 to 12 hours in, '
  'never where an email covers it and never inside the inbox_broken_alert experiment.';

REVOKE ALL ON FUNCTION public.connection_refused(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connection_notice_clear(uuid, uuid, interval) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.queue_connection_notices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connection_refused(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.connection_notice_clear(uuid, uuid, interval) TO service_role;
GRANT EXECUTE ON FUNCTION public.queue_connection_notices() TO service_role;

SELECT cron.schedule('connection-notices', '*/10 * * * *', $$SELECT public.queue_connection_notices()$$);
