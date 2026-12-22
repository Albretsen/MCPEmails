-- ============================================================
-- Runs that did something (20261223130000_triage_runs_with_results.sql)
-- ============================================================
-- Who may call it, which runs it returns, and that the index still answers it
-- under a generic plan, which is what a pooled connection ends up with.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;
SELECT plan(9);

SELECT ok(NOT has_function_privilege('anon', 'public.triage_runs_with_results(uuid[], integer, boolean, timestamptz)', 'EXECUTE'), 'anon cannot call it');
SELECT ok(NOT has_function_privilege('authenticated', 'public.triage_runs_with_results(uuid[], integer, boolean, timestamptz)', 'EXECUTE'), 'a signed-in user cannot call it');
SELECT ok(has_function_privilege('service_role', 'public.triage_runs_with_results(uuid[], integer, boolean, timestamptz)', 'EXECUTE'), 'the server can');

-- Only the runs matter here, not the workspace, inbox and key around them.
SET LOCAL session_replication_role = replica;
INSERT INTO public.triage_runs (rule_id, workspace_id, status, started_at, completed_at, succeeded, queued, failed, error_code)
SELECT ('00000000-0000-4000-8000-00000000000' || v.rule)::uuid, '00000000-0000-4000-8000-0000000000ff', v.status,
       '2026-12-01T00:00:00Z'::timestamptz + v.minute * interval '1 minute',
       CASE WHEN v.status <> 'running' THEN '2026-12-02T00:00:00Z'::timestamptz END, v.succeeded, v.queued, v.failed, v.error
  FROM (VALUES
    (1, 1, 'completed', 3, 0, 0, NULL),
    (1, 2, 'completed', 0, 2, 0, NULL),
    (1, 3, 'failed', 0, 0, 0, 'inbox_unavailable'),
    (1, 4, 'skipped', 0, 0, 0, 'plan_limit'),
    (1, 5, 'running', 0, 0, 0, NULL),
    (2, 1, 'completed_with_errors', 0, 0, 1, NULL)
  ) AS v(rule, minute, status, succeeded, queued, failed, error);
INSERT INTO public.triage_run_items (run_id, rule_id, message_digest, outcome, detail, created_at)
SELECT run.id, run.rule_id, v.outcome, v.outcome, v.detail::jsonb, run.started_at + v.n * interval '1 second'
  FROM public.triage_runs run, (VALUES
    (1, 'skipped_duplicate', '{"reason":"already_handled_by_this_rule"}'),
    (2, 'failed', '{"error_code":"provider_error"}'),
    (3, 'applied', '{"action":"label"}')
  ) AS v(n, outcome, detail)
 WHERE run.workspace_id = '00000000-0000-4000-8000-0000000000ff' AND run.succeeded = 3;
INSERT INTO public.triage_runs (rule_id, workspace_id, status, started_at, completed_at)
SELECT ('00000000-0000-4000-8000-00000000000' || r)::uuid, '00000000-0000-4000-8000-0000000000ff', 'skipped',
       '2026-12-01T01:00:00Z'::timestamptz + n * interval '1 minute', '2026-12-05T00:00:00Z'
  FROM generate_series(1, 3) r, generate_series(1, 2000) n;
SET LOCAL session_replication_role = origin;
ANALYZE public.triage_runs;

SELECT results_eq(
  $$SELECT right(rule_id::text, 1), extract(minute FROM started_at)::int
      FROM public.triage_runs_with_results(ARRAY['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000003']::uuid[], 1, true) ORDER BY 1$$,
  $$VALUES ('1', 2), ('2', 1)$$, 'the latest that handled mail, for each automation, past every empty check');
SELECT results_eq(
  $$SELECT status FROM public.triage_runs_with_results(ARRAY['00000000-0000-4000-8000-000000000001']::uuid[], 20)$$,
  $$VALUES ('failed'), ('completed'), ('completed')$$, 'history also has failed runs, and no empty or running ones');
SELECT results_eq(
  $$SELECT succeeded FROM public.triage_runs_with_results(ARRAY['00000000-0000-4000-8000-000000000001']::uuid[], 20, false, '2026-12-01T00:02:00Z')$$,
  $$VALUES (3)$$, 'the next page starts before the given time, not at it');
SELECT results_eq(
  $$SELECT action FROM public.triage_runs_with_results(ARRAY['00000000-0000-4000-8000-000000000001']::uuid[], 20)$$,
  $$VALUES (NULL), (NULL), ('label')$$, 'what a run did is what it recorded, and nothing when it did not');
SELECT is_empty(
  $$SELECT 1 FROM public.triage_runs_with_results('{}', 20)$$, 'no automations, no runs');

-- The body as the function runs it, with its values unknown to the planner.
CREATE FUNCTION pg_temp.plan_of() RETURNS text LANGUAGE plpgsql AS $$
DECLARE line text; plan text := '';
BEGIN
  SET LOCAL plan_cache_mode = force_generic_plan;
  EXECUTE 'PREPARE results(uuid[], integer, boolean, timestamptz) AS ' || replace(replace(replace(replace(
    (SELECT prosrc FROM pg_proc WHERE oid = 'public.triage_runs_with_results(uuid[], integer, boolean, timestamptz)'::regprocedure),
    'p_rule_ids', '$1'), 'p_limit', '$2'), 'p_found', '$3'), 'p_before', '$4');
  FOR line IN EXECUTE 'EXPLAIN EXECUTE results(''{}'', 1, true, NULL)' LOOP plan := plan || line || E'\n'; END LOOP;
  RETURN plan;
END $$;
SELECT ok(pg_temp.plan_of() LIKE '%triage_runs_results_idx%', 'a generic plan uses the index');

SELECT * FROM finish();
ROLLBACK;
