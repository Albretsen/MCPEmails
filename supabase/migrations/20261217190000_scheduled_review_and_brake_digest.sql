-- The schedule and its review share an id. Inserting the encrypted approval
-- and retiring the claimed, unsent original must commit or roll back together.
ALTER TABLE public.send_approvals DROP CONSTRAINT IF EXISTS send_approvals_hold_reason_check;
ALTER TABLE public.send_approvals ADD CONSTRAINT send_approvals_hold_reason_check
  CHECK (hold_reason IS NULL OR hold_reason IN ('recipient_rule','schedule_review'));

CREATE OR REPLACE FUNCTION public.retire_reviewed_schedule() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.scheduled_sends SET status='cancelled', retry_after=NULL, updated_at=now(),
    error_detail='Moved to Approvals for human review. Nothing was sent.'
  WHERE id=NEW.id AND workspace_id=NEW.workspace_id AND inbox_id=NEW.inbox_id
    AND created_by IS NOT DISTINCT FROM NEW.requested_by
    AND status='sending' AND handed_off_at IS NULL AND sent_at IS NULL
    AND NEW.operation='schedule_create' AND NEW.status='pending' AND NEW.api_key_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Schedule no longer available for review';
  END IF;
  UPDATE public.activity_log SET approval_id=NEW.id, scheduled_send_id=NULL
  WHERE scheduled_send_id=NEW.id AND workspace_id=NEW.workspace_id AND inbox_id=NEW.inbox_id
    AND tool_name='schedule_create' AND approval_id IS NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.retire_reviewed_schedule() FROM PUBLIC;
DROP TRIGGER IF EXISTS retire_reviewed_schedule ON public.send_approvals;
CREATE TRIGGER retire_reviewed_schedule AFTER INSERT ON public.send_approvals
  FOR EACH ROW WHEN (NEW.hold_reason='schedule_review')
  EXECUTE FUNCTION public.retire_reviewed_schedule();

-- Fixed UTC days. No digest on quiet days. Aggregate before reaching the API
-- so even a runaway inbox cannot exhaust the PostgREST row limit.
CREATE OR REPLACE FUNCTION public.daily_send_brake_digest() RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  cutoff timestamptz := date_trunc('day', now(), 'UTC');
  items jsonb;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('daily_send_brake_digest')) THEN RETURN; END IF;
  IF EXISTS (SELECT FROM public.system_events WHERE event_type='outbound.brake_digest'
             AND created_at >= cutoff AND status IN ('pending','sent')) THEN RETURN; END IF;
  SELECT jsonb_agg(to_jsonb(g) ORDER BY g.trips DESC) INTO items FROM (
    SELECT payload->>'brake' AS brake, payload->>'inbox_id' AS inbox,
      payload->>'workspace_id' AS workspace, count(*) AS trips,
      count(*) FILTER (WHERE status='sent') AS alerts
    FROM public.system_events
    WHERE event_type='outbound.brake_tripped'
      AND created_at >= cutoff - interval '24 hours' AND created_at < cutoff
    GROUP BY 1,2,3
  ) g;
  IF items IS NOT NULL THEN
    PERFORM public.emit_system_event('outbound.brake_digest',
      jsonb_build_object('day',to_char((cutoff AT TIME ZONE 'UTC') - interval '1 day','YYYY-MM-DD'),'items',items));
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.daily_send_brake_digest() FROM PUBLIC, anon, authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_extension WHERE extname='pg_cron') THEN
    PERFORM cron.schedule('daily-send-brake-digest','0 7 * * *','select public.daily_send_brake_digest()');
  END IF;
END $$;
