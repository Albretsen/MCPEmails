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
-- Only the number changes, edited in the live definition: staging's copy of the
-- function carries a region policy main's does not (20261217183000), and a full
-- CREATE OR REPLACE here would drop it. CREATE OR REPLACE from pg_get_functiondef
-- keeps the grants. Re-runnable; raises if the line is not there to change.

DO $migration$
DECLARE
  v_def text := pg_get_functiondef('public.dispatch_triage_rules()'::regprocedure);
  c_from constant text := 'c_max_requests constant integer := 4;';
  c_to   constant text := 'c_max_requests constant integer := 12;';
BEGIN
  IF position(c_to IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(c_from IN v_def) = 0 THEN
    RAISE EXCEPTION 'dispatch_triage_rules(): c_max_requests is not where this migration expects it';
  END IF;
  EXECUTE replace(v_def, c_from, c_to);
END;
$migration$;
