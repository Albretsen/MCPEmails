-- Restore the three worker permissions only for the managed staging project.
-- Keep cron paused until the Frankfurt worker has passed live checks.
DO $managed$
BEGIN
  IF public._app_base_url() IS DISTINCT FROM 'https://staging.mcpemails.com'
     OR rtrim(public._functions_base_url(), '/') IS DISTINCT FROM
        'https://wwsstwvvkjfqmuuasecu.supabase.co/functions/v1' THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT FROM public.webhook_deliveries WHERE status = 'pending')
     OR EXISTS (SELECT FROM public.inbox_watch_state)
     OR EXISTS (SELECT FROM public.webhook_endpoints)
     OR EXISTS (SELECT FROM public.push_subscriptions) THEN
    RAISE EXCEPTION 'Review existing staging delivery state before enabling managed dispatch';
  END IF;
  GRANT EXECUTE ON FUNCTION public.lease_inbox_watches(integer, integer),
    public.webhook_enqueue_event(uuid, text, text[], integer),
    public.lease_webhook_deliveries(integer, integer) TO service_role;
END
$managed$;
