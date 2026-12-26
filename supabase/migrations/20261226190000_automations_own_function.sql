-- Automations run in the mcp-automations function instead of mcp-server.
--
-- APPLY ONLY AFTER mcp-automations is deployed: until then its address is a 404
-- and no automation runs.
--
-- Why: see supabase/functions/mcp-automations/index.ts. Workers shared with live
-- tool calls ran out of CPU and took the rules in flight down with them.
--
-- To go back, run the same block with c_from and c_to swapped. mcp-server keeps
-- the route.
--
-- Edited in the live definition, as in 20261222230100. Re-runnable.
DO $migration$
DECLARE
  v_def text := pg_get_functiondef('public.dispatch_triage_rules()'::regprocedure);
  c_from constant text := '_functions_base_url() || ''/mcp-server''';
  c_to   constant text := '_functions_base_url() || ''/mcp-automations''';
BEGIN
  IF position(c_to IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(c_from IN v_def) = 0 THEN
    RAISE EXCEPTION 'dispatch_triage_rules(): the function address is not where this migration expects it';
  END IF;
  EXECUTE replace(v_def, c_from, c_to);
END;
$migration$;
