-- Automations: hand each dispatcher worker its next rule in one atomic claim.
--
-- APPLY BEFORE deploying the mcp-server that calls it. Older mcp-server code
-- does not use it and is unaffected.
--
-- Why: every /triage-dispatch worker started in the same second, listed the
-- same 80 oldest due rules and raced for them one by one. On 2026-12-22 a
-- worker lost about 30 claims for every 12 rules it ran, each a wasted round
-- trip inside its 40 s budget, and skipped more on mailboxes that were busy.
--
-- The claim takes a transaction-level advisory lock, so claims happen one at a
-- time (a few milliseconds each) and each sees every lease committed before it.
-- That makes two limits exact rather than checked before and after:
--   * one scheduled run per mailbox, as before;
--   * p_max_per_host scheduled runs per mail host. Four workers used to bound
--     this by accident. With more workers it has to be said, or a provider
--     with many of our mailboxes would see more parallel logins than before.
--
-- p_prefer_inbox keeps a worker on the mailbox it just finished while that
-- mailbox has more due rules. Without it a mailbox with many slow rules waits
-- for a free worker between every two of them and cannot keep up. Everything
-- else goes oldest first, so a mailbox left behind is next minute's first pick.
--
-- Re-runnable.

CREATE INDEX IF NOT EXISTS triage_rules_running_idx
  ON public.triage_rules (inbox_id)
  WHERE running_since IS NOT NULL;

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
    -- Any lease, stale or not: one the sweep has not released yet may still
    -- belong to a run with a live connection.
    SELECT b.inbox_id, lower(coalesce(bi.imap_host, bi.provider)) AS host
      FROM public.triage_rules b
      LEFT JOIN public.inboxes bi ON bi.id = b.inbox_id
     WHERE b.running_since IS NOT NULL
  ), full_hosts AS (
    SELECT host FROM running
     WHERE host IS NOT NULL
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
