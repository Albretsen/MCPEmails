-- Automations: a dead run or a refusing mailbox no longer holds up its mail host.
--
-- Safe to apply before or after the mcp-server that ships with it.
--
-- Why: on 2026-12-24 about 275 rules were more than 15 minutes late, all on
-- Yahoo and AOL. claim_due_triage_rule() allows four runs per mail host, and two
-- things held those four slots without doing any work:
--   * Leases of killed workers. When a worker runs out of CPU, every run in it
--     dies at once and its lease stayed for ten minutes. Yahoo runs are the
--     slowest, so most often in flight: four dead leases stopped the host.
--     Slots now count leases under two minutes old; a mailbox stays shut until
--     the sweep, which comes after three minutes (TRIAGE_STALE_LEASE_MS).
--   * A mailbox its server refuses. Each try took 21 s, and the worker then
--     stayed on the same mailbox for its next rule. It now rests five minutes.
--
-- Re-runnable.

CREATE INDEX IF NOT EXISTS triage_rules_failing_idx
  ON public.triage_rules (inbox_id, last_run_at)
  WHERE consecutive_failures > 0;

CREATE OR REPLACE FUNCTION public.claim_due_triage_rule(
  p_prefer_inbox uuid DEFAULT NULL,
  p_max_per_host integer DEFAULT 4
)
RETURNS SETOF public.triage_rules
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('claim_due_triage_rule', 0));

  -- A separate statement, so its snapshot is taken after the lock is held and
  -- includes the claim that was just released.
  WITH running AS (
    -- Any lease, stale or not, keeps its own mailbox shut: one the sweep has
    -- not released yet may still belong to a run with a live connection.
    SELECT b.inbox_id, b.running_since, lower(coalesce(bi.imap_host, bi.provider)) AS host
      FROM public.triage_rules b
      LEFT JOIN public.inboxes bi ON bi.id = b.inbox_id
     WHERE b.running_since IS NOT NULL
  ), full_hosts AS (
    SELECT host FROM running
     WHERE host IS NOT NULL
       -- Runs stop by 40 s. An older lease is almost always a killed worker's,
       -- and must not keep the host's other mailboxes waiting.
       AND running_since > now() - interval '2 minutes'
     GROUP BY host
    HAVING count(*) >= p_max_per_host
  )
  SELECT r.id
    INTO v_id
    FROM public.triage_rules r
    LEFT JOIN public.inboxes i ON i.id = r.inbox_id
   -- The predicate of dispatch_triage_rules(). Keep them in step.
   WHERE r.enabled
     AND r.deleted_at IS NULL
     AND r.running_since IS NULL
     AND r.next_run_at IS NOT NULL
     AND r.next_run_at <= now()
     AND (r.paused_until IS NULL OR r.paused_until <= now())
     AND NOT EXISTS (SELECT 1 FROM running x WHERE x.inbox_id = r.inbox_id)
     -- A mailbox that could not be searched rests for five minutes. While a
     -- server refuses a login each try holds a host slot for about 21 s. The
     -- run is checked because the counter outlives the failure: a rule whose
     -- folder is missing keeps it through its empty runs.
     AND NOT EXISTS (
           SELECT 1
             FROM public.triage_rules f
             JOIN public.triage_runs t ON t.rule_id = f.id
            WHERE f.inbox_id = r.inbox_id
              AND f.consecutive_failures > 0
              AND f.last_run_at > now() - interval '5 minutes'
              AND t.started_at > now() - interval '10 minutes'
              AND t.completed_at > now() - interval '5 minutes'
              AND t.status = 'failed'
              AND t.error_code IN ('search_failed', 'folder_unresolved'))
     AND NOT EXISTS (
           SELECT 1 FROM full_hosts h
            WHERE h.host = lower(coalesce(i.imap_host, i.provider)))
   ORDER BY (r.inbox_id = p_prefer_inbox) IS TRUE DESC, r.next_run_at
   LIMIT 1
     FOR UPDATE OF r SKIP LOCKED;

  IF v_id IS NULL THEN
    RETURN;
  END IF;

  -- The claim is also where a lifted pause is cleared: the predicate above
  -- proved paused_until has passed, so the resume needs no other write.
  RETURN QUERY
    UPDATE public.triage_rules
       SET running_since = clock_timestamp(), paused_reason = NULL, paused_until = NULL
     WHERE id = v_id
    RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_triage_rule(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_triage_rule(uuid, integer) TO service_role;

-- Keep in step with TRIAGE_STALE_LEASE_MS. Edited in the live definition, as in
-- 20261222230100: staging's copy differs from main's.
DO $migration$
DECLARE
  v_def text := pg_get_functiondef('public.dispatch_triage_rules()'::regprocedure);
  c_from constant text := 'running_since < now() - INTERVAL ''10 minutes''';
  c_to   constant text := 'running_since < now() - INTERVAL ''3 minutes''';
BEGIN
  IF position(c_to IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(c_from IN v_def) = 0 THEN
    RAISE EXCEPTION 'dispatch_triage_rules(): the stale-lease check is not where this migration expects it';
  END IF;
  EXECUTE replace(v_def, c_from, c_to);
END;
$migration$;
