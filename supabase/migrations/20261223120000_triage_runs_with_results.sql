-- ============================================================
-- Runs that did something, for the automations on the phone
-- 20261223120000_triage_runs_with_results
-- ============================================================
--
-- WHY. Almost every run finds nothing. On (rule_id, started_at) alone, finding
-- the last one that did reads every empty check in between: up to 2,880 rows a
-- month for one automation, each on its own page. In production that was 2 to 3
-- seconds cold for 100 automations.
--
-- The index holds only runs that handled mail or failed. An empty check never
-- enters it, and as none of these columns change for one, its updates stay HOT.
--
-- WHY A FUNCTION. PostgREST sends filter values as parameters. After a few calls
-- Postgres prefers a generic plan, which cannot prove the index predicate and
-- goes back to reading every row. Here the predicate is literal.
--
-- PRODUCTION: build the index by hand first, so nothing locks and the statement
-- below is a no-op. Apply this file before deploying the web app.
--   CREATE INDEX CONCURRENTLY IF NOT EXISTS triage_runs_results_idx ON public.triage_runs (rule_id, started_at DESC)
--     WHERE succeeded > 0 OR queued > 0 OR failed > 0 OR error_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS triage_runs_results_idx ON public.triage_runs (rule_id, started_at DESC)
  WHERE succeeded > 0 OR queued > 0 OR failed > 0 OR error_code IS NOT NULL;

-- The caller has already checked that the automations are the reader's to see.
-- p_found leaves out runs that failed before they reached any mail. action is
-- what the run itself recorded: the automation may do something else by now.
CREATE OR REPLACE FUNCTION public.triage_runs_with_results(
  p_rule_ids uuid[], p_limit integer, p_found boolean DEFAULT false, p_before timestamptz DEFAULT NULL)
RETURNS TABLE (id uuid, rule_id uuid, status text, started_at timestamptz, completed_at timestamptz,
  matched integer, succeeded integer, queued integer, failed integer, error_code text, action text)
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$
  SELECT run.id, run.rule_id, run.status, run.started_at, run.completed_at,
         run.matched, run.succeeded, run.queued, run.failed, run.error_code,
         (SELECT item.detail->>'action' FROM public.triage_run_items item
           WHERE item.run_id = run.id AND item.outcome IN ('applied', 'queued_for_approval')
           ORDER BY item.created_at LIMIT 1)
    FROM unnest(p_rule_ids) AS wanted(id)
   CROSS JOIN LATERAL (
     SELECT t.* FROM public.triage_runs t
      WHERE t.rule_id = wanted.id
        AND (t.succeeded > 0 OR t.queued > 0 OR t.failed > 0 OR t.error_code IS NOT NULL)
        AND (NOT p_found OR t.succeeded > 0 OR t.queued > 0 OR t.failed > 0)
        AND t.status <> 'skipped'
        AND t.started_at < coalesce(p_before, 'infinity')
      ORDER BY t.started_at DESC
      LIMIT p_limit
   ) AS run
   ORDER BY run.started_at DESC;
$fn$;

REVOKE ALL ON FUNCTION public.triage_runs_with_results(uuid[], integer, boolean, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.triage_runs_with_results(uuid[], integer, boolean, timestamptz) TO service_role;
