-- Use the same explicit Frankfurt header literal as the other dispatchers
-- so the regional routing audit recognizes both scan and delivery requests.
DO $migration$
BEGIN
IF to_regclass('public.mcp_event_callbacks') IS NULL THEN RETURN; END IF;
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
      headers:='{"x-region":"eu-central-1"}'::jsonb || jsonb_build_object('X-Dispatch-Secret',v_secret,
        'Content-Type','application/json','x-watch-lane',CASE WHEN n<=deliveries THEN 'delivery' ELSE 'scan' END));
  END LOOP;
END;
$$;
END;
$migration$;
