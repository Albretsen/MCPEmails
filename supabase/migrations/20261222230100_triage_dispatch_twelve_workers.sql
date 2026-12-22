-- Automations: up to twelve dispatcher workers a minute instead of four.
--
-- APPLY ONLY AFTER the mcp-server that claims through claim_due_triage_rule()
-- (20261222230000) is deployed. That claim is what caps runs per mailbox and
-- per mail host; older code started twelve at a time would mostly race itself.
--
-- Why: measured 2026-12-22, the enabled rules ask for 106 runs a minute, about
-- 207 seconds of run time. Four workers with a 40 s budget have 160 s and
-- delivered about 53 runs, so ~1,100 rules sat overdue, the oldest 20 to 26
-- minutes, and a 15-minute rule really ran every 32. Twelve workers have 480 s.
--
-- Only c_max_requests (and a comment) changes from the live definition, which
-- is 20261020154243 with the base URL from Vault (20261026175000). Re-runnable.

CREATE OR REPLACE FUNCTION public.dispatch_triage_rules()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'extensions'
AS $function$
DECLARE
  -- Public, non-secret base URL of the mcp-server Edge Function. The
  -- /triage-dispatch route validates the X-Dispatch-Secret header.
  v_url      text := public._functions_base_url() || '/mcp-server';
  v_secret   text;
  v_due      integer;
  v_stale    boolean;
  v_requests integer;
  -- Rules one invocation gets through inside TRIAGE_TIME_BUDGET_MS.
  c_per_request  constant integer := 10;
  -- Keep in step with TRIAGE_DISPATCH_FANOUT in mcp-server/triage-engine.ts.
  c_max_requests constant integer := 12;
BEGIN
  -- The predicate of claim_due_triage_rule(). Keep them in step.
  SELECT count(*)::integer
    INTO v_due
    FROM public.triage_rules
   WHERE enabled
     AND deleted_at IS NULL
     AND running_since IS NULL
     AND next_run_at IS NOT NULL
     AND next_run_at <= now()
     AND (paused_until IS NULL OR paused_until <= now());

  -- A stale lease (TRIAGE_STALE_LEASE_MS, 10 minutes) is work too: the same
  -- route reclaims it.
  SELECT EXISTS (
           SELECT 1 FROM public.triage_rules
            WHERE running_since IS NOT NULL
              AND running_since < now() - INTERVAL '10 minutes'
         )
    INTO v_stale;

  IF v_due = 0 AND NOT v_stale THEN
    RETURN;
  END IF;

  -- Read the dispatch secret from Vault. Wrapped in a sub-block so that a
  -- missing secret (or an inaccessible vault) downgrades to a WARNING + skip
  -- rather than raising and tripping the pg_cron run into an error.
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
    RAISE WARNING 'dispatch_triage_rules: Vault secret "dispatch_secret" is not set, skipping.';
    RETURN;
  END IF;

  IF v_url IS NULL THEN
    RAISE WARNING 'dispatch_triage_rules: Vault secret "functions_base_url" is not set, skipping.';
    RETURN;
  END IF;

  v_requests := greatest(1, least(ceil(v_due::numeric / c_per_request)::integer, c_max_requests));

  -- Fire and forget. The empty body is deliberate: this route cannot be used
  -- to steer which rules run even by a caller who somehow holds the secret.
  -- All selection, leasing and budgeting happens inside handleTriageDispatch.
  FOR n IN 1..v_requests LOOP
    PERFORM net.http_post(
      url     := v_url || '/triage-dispatch',
      headers := jsonb_build_object(
                   'Content-Type',      'application/json',
                   'X-Dispatch-Secret', v_secret
                 ),
      body    := '{}'::jsonb
    );
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.dispatch_triage_rules() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_triage_rules() TO service_role;
