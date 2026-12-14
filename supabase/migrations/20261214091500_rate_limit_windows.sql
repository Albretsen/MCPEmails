-- Burst protection counts attempts. Longer windows count admitted calls,
-- including tool errors, so a minute of 429s cannot consume a day's quota.
-- Change only the count predicate, preserving each gate's distinct billing,
-- authentication, grants and reservation logic. Fail closed on schema drift.
DO $patch$
DECLARE
  gate regprocedure;
  body text;
  predicate constant text := 'WHERE a.api_key_id = v_key_id AND a.created_at >= t.s';
BEGIN
  FOREACH gate IN ARRAY ARRAY[
    'public.mcp_tools_call_gate(text,timestamptz[],timestamptz,boolean,text,integer)'::regprocedure,
    'public.mcp_tools_call_preflight(text,timestamptz[],timestamptz,boolean)'::regprocedure
  ] LOOP
    body := pg_get_functiondef(gate);
    IF array_length(string_to_array(body, predicate || ') AS n'), 1) IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'Unexpected count predicate in %', gate;
    END IF;
    EXECUTE replace(body, predicate || ') AS n', predicate ||
      ' AND (t.s >= p_workspace_window_start OR a.status <> ''rate_limited'')) AS n');
  END LOOP;
END
$patch$;
