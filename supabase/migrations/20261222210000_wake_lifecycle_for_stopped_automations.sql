-- ============================================================================
-- dispatch_billing_lifecycle('send') also wakes the route when an automation
-- switched itself off and its owner has not been told.
--
-- The function skips the HTTP call when no email is waiting. The notice about
-- stopped automations is queued BY that route, so it was only ever queued when
-- some other email happened to be due. Everything else is unchanged from
-- 20261026175000_dispatch_urls_from_vault.sql.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dispatch_billing_lifecycle(p_mode text DEFAULT 'send'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'extensions'
AS $function$
DECLARE
  -- Public, non-secret. The apex domain is the canonical one; NEXT_PUBLIC_APP_URL
  -- must agree with it or OAuth redirects break, so it is not going to drift.
  v_url    text := public._app_base_url() || '/api/internal/billing-lifecycle/dispatch';
  v_secret text;
BEGIN
  -- The only two modes this function will ask for. Anything else is a caller
  -- bug and must not reach the route as a query string.
  IF p_mode NOT IN ('send', 'sweep') THEN
    RAISE EXCEPTION 'dispatch_billing_lifecycle: unsupported mode %', p_mode;
  END IF;

  -- 'send' with nothing to do: no HTTP request. The route does two things, and
  -- each has its condition here. Keep both in step with the code.
  --   1. Sends what is claimable: the WHERE clause of claim_billing_emails().
  --   2. Queues the notice about automations that switched themselves off:
  --      dueWorkspaces() in apps/web/src/lib/billing/automation-off-notice.ts
  --      (48 hour look-back, 30 minutes to settle, one per workspace a day).
  IF p_mode = 'send' AND NOT EXISTS (
       SELECT 1
         FROM public.billing_email_sends
        WHERE sent_at IS NULL
          AND cancelled_at IS NULL
          AND send_after <= now()
          AND attempts < 5
          AND (claimed_at IS NULL OR claimed_at < now() - INTERVAL '15 minutes')
     )
     AND NOT EXISTS (
       SELECT 1
         FROM public.system_events e
         JOIN public.triage_rules r ON r.id::text = e.payload->>'rule_id'
         JOIN public.inboxes i ON i.id = r.inbox_id
        WHERE e.event_type = 'automation.auto_disabled'
          AND e.created_at >= now() - INTERVAL '48 hours'
          AND e.created_at <= now() - INTERVAL '30 minutes'
          AND NOT r.enabled
          AND r.deleted_at IS NULL
          AND r.disabled_reason LIKE 'Automatically disabled%'
          AND i.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1
              FROM public.billing_email_sends b
             WHERE b.workspace_id = r.workspace_id
               AND b.template = 'automation_switched_off'
               AND (b.created_at >= e.created_at OR b.created_at > now() - INTERVAL '24 hours')
          )
     )
  THEN
    RETURN;
  END IF;

  -- Sub-block so a missing or inaccessible Vault downgrades to a WARNING and a
  -- skip, rather than raising and tripping the cron run into an error state. A
  -- skipping job is quieter and far more recoverable than an erroring one, and
  -- this runs 288 times a day.
  BEGIN
    SELECT decrypted_secret
      INTO v_secret
      FROM vault.decrypted_secrets
     WHERE name = 'dispatch_secret'
     LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_secret := NULL;
  END;

  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE WARNING 'dispatch_billing_lifecycle: Vault secret "dispatch_secret" is not set, skipping.';
    RETURN;
  END IF;

  IF v_url IS NULL THEN
    RAISE WARNING 'dispatch_billing_lifecycle: Vault secret "app_base_url" is not set, skipping.';
    RETURN;
  END IF;

  -- Fire and forget. pg_net queues the request and returns immediately, so a
  -- slow dispatcher cannot hold a cron worker open. The empty body is
  -- deliberate: the route selects, claims and budgets its own work, so even a
  -- caller holding the secret cannot steer which emails go out or to whom.
  PERFORM net.http_post(
    url     := CASE WHEN p_mode = 'sweep' THEN v_url || '?mode=sweep' ELSE v_url END,
    headers := jsonb_build_object(
                 'Content-Type',      'application/json',
                 'X-Dispatch-Secret', v_secret
               ),
    body    := '{}'::jsonb
  );
END;
$function$;
