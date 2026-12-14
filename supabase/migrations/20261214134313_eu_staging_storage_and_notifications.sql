-- This is a deployment change for the named, already seeded staging stack.
-- A replay without its Vault marker leaves local and production behavior intact.
-- Keep this block idempotent for staging restores seeded after migration replay.
DO $policy$
DECLARE
  watcher bigint;
BEGIN
  IF public._app_base_url() IS DISTINCT FROM 'https://staging.mcpemails.com' THEN
    RETURN;
  END IF;

  -- Neither an object nor its metadata is deleted. Existing signed URLs have
  -- their own lifetimes. CDN caches may outlive URL expiry. Verify caches
  -- separately with the provider before making a containment claim.
  UPDATE storage.buckets SET public = false
   WHERE id IN ('signature-assets', 'attachment-downloads', 'attachment-uploads')
     AND public;
  DROP POLICY IF EXISTS "Public read signature-assets" ON storage.objects;

  -- /push/dispatch also drains the webhook queue. Suspend the timer without
  -- dropping anyone's subscriptions, queue state or unrelated mail jobs.
  -- Prevent older workers from claiming pending webhooks or scheduling new
  -- deliveries. Do not abandon outstanding rows or delete a subscription.
  REVOKE EXECUTE ON FUNCTION public.lease_inbox_watches(integer, integer),
    public.webhook_enqueue_event(uuid, text, text[], integer),
    public.lease_webhook_deliveries(integer, integer) FROM service_role;
  FOR watcher IN SELECT jobid FROM cron.job WHERE jobname = 'dispatch-inbox-watch' AND active LOOP
    PERFORM cron.alter_job(watcher, active := false);
  END LOOP;
END
$policy$;
