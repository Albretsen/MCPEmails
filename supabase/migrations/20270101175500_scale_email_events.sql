-- Hosted staging only. The original watch pilot need not exist elsewhere.
DO $migration$
BEGIN
IF to_regclass('public.mcp_event_callbacks') IS NULL THEN RETURN; END IF;
-- Worker size is in credential/mailbox pairs, not filters. Oldest eligible
-- group per inbox wins. Saturated hosts do not block unrelated providers.
CREATE INDEX IF NOT EXISTS email_watch_live_claims ON public.email_watches(leased_until,inbox_id)
  WHERE leased_until IS NOT NULL;
CREATE INDEX IF NOT EXISTS email_watch_event_ready ON public.email_watch_items(event_due_at,id)
  WHERE acknowledged_at IS NULL;
CREATE INDEX IF NOT EXISTS mcp_event_rotation ON public.mcp_event_callbacks(rotated_at)
  WHERE rotated_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS mcp_event_flying ON public.email_watch_items(event_due_at)
  WHERE event_lease_token IS NOT NULL;

CREATE OR REPLACE FUNCTION public.email_watch_candidates()
RETURNS TABLE(mailbox uuid, credential uuid, due timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH busy AS MATERIALIZED (
    SELECT DISTINCT w.inbox_id,
      CASE WHEN i.provider IN ('gmail','outlook') THEN i.provider::text ELSE lower(coalesce(i.imap_host,'imap')) END AS host
    FROM public.email_watches w JOIN public.inboxes i ON i.id=w.inbox_id
    WHERE w.leased_until > now()
  ), oldest AS (
    SELECT DISTINCT ON (w.inbox_id) w.inbox_id,w.api_key_id,w.next_check_at
    FROM public.email_watches w
    WHERE w.enabled AND w.next_check_at <= now() AND (w.leased_until IS NULL OR w.leased_until <= now())
      AND NOT EXISTS (SELECT FROM busy b WHERE b.inbox_id=w.inbox_id)
      AND (w.mcp_subscription_id IS NULL OR EXISTS (
        SELECT FROM public.mcp_event_callbacks c WHERE c.watch_id=w.id AND c.expires_at>now()))
    ORDER BY w.inbox_id,w.next_check_at,w.id
  ), hosts AS (
    SELECT o.*, CASE WHEN i.provider IN ('gmail','outlook') THEN i.provider::text ELSE lower(coalesce(i.imap_host,'imap')) END AS host,
      CASE WHEN i.provider IN ('gmail','outlook') THEN 16 ELSE 8 END AS capacity
    FROM oldest o JOIN public.inboxes i ON i.id=o.inbox_id
  ), ranked AS (
    SELECT h.*, row_number() OVER (PARTITION BY h.host ORDER BY h.next_check_at,h.inbox_id) AS pos
    FROM hosts h
  )
  SELECT r.inbox_id,r.api_key_id,r.next_check_at FROM ranked r
    LEFT JOIN (SELECT host,count(*) n FROM busy GROUP BY host) b ON b.host=r.host
    WHERE r.pos+coalesce(b.n,0)<=r.capacity
    ORDER BY r.next_check_at,r.inbox_id
    LIMIT greatest(0,48-(SELECT count(*) FROM busy));
$$;
REVOKE ALL ON FUNCTION public.email_watch_candidates() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_watch_candidates() TO service_role;

CREATE OR REPLACE FUNCTION public.lease_email_watch_groups(p_limit integer DEFAULT 3)
RETURNS SETOF public.email_watches LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Serialize the short capacity decision, never the mailbox I/O.
  PERFORM pg_advisory_xact_lock(708214,1);
  RETURN QUERY
  WITH picked AS MATERIALIZED (
    SELECT * FROM public.email_watch_candidates() ORDER BY due,mailbox LIMIT greatest(0,least(p_limit,3))
  ), claims AS (
    SELECT w.id FROM public.email_watches w JOIN picked p ON p.mailbox=w.inbox_id AND p.credential=w.api_key_id
      WHERE w.enabled AND w.next_check_at<=now() AND (w.leased_until IS NULL OR w.leased_until<=now())
        AND (w.mcp_subscription_id IS NULL OR EXISTS (
          SELECT FROM public.mcp_event_callbacks c WHERE c.watch_id=w.id AND c.expires_at>now()))
      FOR UPDATE OF w SKIP LOCKED
  )
  UPDATE public.email_watches w SET lease_token=gen_random_uuid(),leased_until=now()+interval '120 seconds'
    FROM claims WHERE claims.id=w.id RETURNING w.*;
END;
$$;
REVOKE ALL ON FUNCTION public.lease_email_watch_groups(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lease_email_watch_groups(integer) TO service_role;
CREATE OR REPLACE FUNCTION public.finish_email_watch(
  p_watch_id uuid, p_lease_token uuid, p_cursor jsonb, p_message_ids text[],
  p_error text DEFAULT NULL, p_more boolean DEFAULT false
)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_added integer := 0;
  v_new text[];
  is_event boolean;
BEGIN
  SELECT mcp_subscription_id IS NOT NULL INTO is_event FROM public.email_watches
    WHERE id = p_watch_id AND enabled AND lease_token = p_lease_token AND leased_until > clock_timestamp()
    FOR UPDATE;
  IF NOT FOUND THEN RETURN -1; END IF;

  IF p_error IS NULL THEN
    IF p_message_ids IS NULL OR cardinality(p_message_ids) > 100 OR array_position(p_message_ids, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'email_watch_invalid_batch' USING ERRCODE = '22023';
    END IF;
    SELECT array_agg(DISTINCT m) INTO v_new FROM unnest(p_message_ids) m
      WHERE NOT EXISTS (SELECT 1 FROM public.email_watch_items i WHERE i.watch_id = p_watch_id AND i.message_id = m);
    IF coalesce(cardinality(v_new),0) + (SELECT count(*) FROM public.email_watch_items
                                         WHERE watch_id = p_watch_id AND acknowledged_at IS NULL) > 1000 THEN
      p_error := 'queue_full';
      v_added := -2;
    ELSE
      INSERT INTO public.email_watch_items(watch_id, message_id, event_due_at)
        SELECT p_watch_id, m, CASE WHEN is_event THEN now() ELSE 'infinity'::timestamptz END FROM unnest(v_new) m ON CONFLICT (watch_id, message_id) DO NOTHING;
      GET DIAGNOSTICS v_added = ROW_COUNT;
    END IF;
  END IF;

  UPDATE public.email_watches
     SET lease_token = NULL, leased_until = NULL, last_checked_at = now(), last_error = p_error,
         failures = CASE WHEN p_error IS NULL THEN 0 ELSE failures + 1 END,
         cursor = CASE WHEN p_error IS NULL THEN p_cursor ELSE cursor END,
         next_check_at = CASE
           WHEN p_error IS NOT NULL THEN now() + interval '5 minutes' * (1 << least(failures, 6))
           WHEN p_more THEN now()
           -- Schedule from lease start. Five seconds of slack absorbs dispatch jitter.
           WHEN is_event THEN greatest(now(), leased_until - interval '65 seconds')
           ELSE now() + interval '5 minutes'
         END
   WHERE id = p_watch_id;
  RETURN v_added;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_email_watch(uuid,uuid,jsonb,text[],text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_email_watch(uuid,uuid,jsonb,text[],text,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.dispatch_email_watches()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_url text;
  v_secret text;
  v_id uuid;
  scans integer;
  deliveries integer;
  active integer;
BEGIN
  IF public._app_base_url() IS DISTINCT FROM 'https://staging.mcpemails.com' THEN RETURN; END IF;
  FOR v_id IN
    SELECT w.id FROM public.email_watches w JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
      WHERE c.expires_at <= now() LIMIT 100 FOR UPDATE OF w SKIP LOCKED
  LOOP
    DELETE FROM public.email_watches w WHERE w.id = v_id
      AND EXISTS (SELECT 1 FROM public.mcp_event_callbacks c WHERE c.watch_id = v_id AND c.expires_at <= now());
  END LOOP;
  UPDATE public.mcp_event_callbacks SET previous_callback = NULL, rotated_at = NULL
    WHERE rotated_at <= now() - interval '5 minutes';

  SELECT (count(*)::int + 2)/3 INTO scans FROM public.email_watch_candidates();
  SELECT count(*) INTO active FROM (
    SELECT 1 FROM public.email_watch_items WHERE event_lease_token IS NOT NULL AND event_due_at>now() LIMIT 80
  ) flying;
  SELECT (count(*)::int + 9)/10 INTO deliveries FROM (
    SELECT 1 FROM public.email_watch_items i
      JOIN public.email_watches w ON w.id=i.watch_id
      JOIN public.mcp_event_callbacks c ON c.watch_id=w.id
     WHERE i.acknowledged_at IS NULL AND i.event_due_at<=now() AND w.enabled AND c.expires_at>now()
     ORDER BY i.event_due_at,i.id LIMIT ((80-active)/10)*10
  ) ready;
  IF scans+deliveries = 0 THEN RETURN; END IF;
  v_url := public._functions_base_url() || '/mcp-server/email-watch-dispatch';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'dispatch_secret' LIMIT 1;
  IF v_url IS NULL OR nullif(v_secret,'') IS NULL THEN RETURN; END IF;
  FOR n IN 1..(scans+deliveries) LOOP
    PERFORM net.http_post(url:=v_url,body:='{}'::jsonb,
      headers:=jsonb_build_object('x-region','eu-central-1','X-Dispatch-Secret',v_secret,
        'Content-Type','application/json','x-watch-lane',CASE WHEN n<=deliveries THEN 'delivery' ELSE 'scan' END));
  END LOOP;
END;
$$;
-- Tick frequently for backlogs, without moving idle mailboxes onto a 10s poll.
PERFORM cron.schedule('dispatch-email-watches','10 seconds',$$SELECT public.dispatch_email_watches()$$);
-- Retain the same deduplication window, with enough removal capacity for bursts.
PERFORM cron.schedule('retain-email-watches','* * * * *',$job$
  DELETE FROM public.email_watch_items WHERE id IN (
    SELECT id FROM public.email_watch_items WHERE acknowledged_at < now() - interval '30 days'
    ORDER BY acknowledged_at LIMIT 5000
  );
  DELETE FROM public.email_watches WHERE id IN (
    SELECT w.id FROM public.email_watches w
      JOIN public.api_keys k ON k.id = w.api_key_id
      JOIN public.inboxes i ON i.id = w.inbox_id
      JOIN public.workspaces x ON x.id = w.workspace_id
     WHERE k.deleted_at IS NOT NULL OR i.deleted_at IS NOT NULL OR x.deleted_at IS NOT NULL
        -- OAuth rotates an hour-long access token on the same key. Only the
        -- expiry of the underlying grant means the connection has ended.
        OR (k.expires_at <= now() AND NOT EXISTS (
          SELECT 1 FROM public.oauth_refresh_tokens r
           WHERE r.api_key_id = k.id AND r.revoked_at IS NULL AND r.expires_at > now()
        ))
     LIMIT 100
  );
$job$);

END;
$migration$;
