-- ============================================================================
-- The connect dialog's own steps.
--
-- Until now the dialog's first trace was `provider_selected`. Nobody could say
-- how many people opened it and left without going on, or what they went on
-- with. Two stages, written from the browser through
-- POST /api/analytics/activation-event (lib/analytics/activation-events.ts):
--
--   connect_dialog_opened    category unknown; entry_point = what opened it
--                            (the openers of 20261005120000), or NULL
--   connect_dialog_started   category = the provider whose step came next;
--                            entry_point = what on the first screen they used:
--                              address         an address and Continue
--                              signup_address  "Use <the account's address>"
--                              tile            a provider button
--                              resume          the mailbox they had not finished
--                              same_domain     another one on a connected domain
--                              manual          "Enter the servers yourself"
--                              landing_page    a /connect/<provider> page
--
-- A name from a list and nothing else: never an address, a domain or a host.
--
-- ADDITIVE: reads each live constraint and appends (same helper as
-- 20261026214313), so values other branches added survive. mcp-server writes
-- none of these, so self-host/db/00-schema.sql is unchanged. Re-runnable.
-- ============================================================================

CREATE OR REPLACE FUNCTION pg_temp.mcpe_extend_in_check(
  p_table regclass,
  p_constraint text,
  p_column text,
  p_values text[]
) RETURNS void
LANGUAGE plpgsql
AS $fn$
DECLARE
  def      text;
  existing text[];
  merged   text[];
  nullable boolean;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO def
  FROM pg_constraint c
  WHERE c.conname = p_constraint AND c.conrelid = p_table;

  IF def IS NULL THEN
    RETURN;
  END IF;

  SELECT array_agg(DISTINCT s ORDER BY s) INTO existing
  FROM (
    SELECT m[1] AS s FROM regexp_matches(def, '''([a-z0-9_]+)''::text', 'g') AS m
    UNION
    SELECT trim(both '"' from x) FROM regexp_matches(def, '''\{([^}]*)\}''', 'g') AS a,
      unnest(string_to_array(a[1], ',')) AS x
  ) found
  WHERE s ~ '^[a-z0-9_]+$';

  IF existing IS NULL OR array_length(existing, 1) IS NULL THEN
    RAISE EXCEPTION '% has no readable value list: %', p_constraint, def;
  END IF;

  IF p_values <@ existing THEN
    RETURN;
  END IF;

  SELECT array_agg(DISTINCT v ORDER BY v) INTO merged
  FROM unnest(existing || p_values) AS v;

  nullable := def ILIKE '%' || p_column || ' IS NULL%';

  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', p_table, p_constraint);
  EXECUTE format(
    'ALTER TABLE %s ADD CONSTRAINT %I CHECK (%s%I IN (%s))',
    p_table,
    p_constraint,
    CASE WHEN nullable THEN format('%I IS NULL OR ', p_column) ELSE '' END,
    p_column,
    (SELECT string_agg(quote_literal(v), ', ' ORDER BY v) FROM unnest(merged) AS v)
  );
END
$fn$;

SELECT pg_temp.mcpe_extend_in_check(
  'public.product_funnel_events'::regclass, 'product_funnel_events_stage_check', 'stage',
  ARRAY['connect_dialog_opened', 'connect_dialog_started']);

SELECT pg_temp.mcpe_extend_in_check(
  'public.product_funnel_events'::regclass, 'product_funnel_events_entry_point_check', 'entry_point',
  ARRAY['address', 'signup_address', 'tile', 'resume', 'same_domain', 'manual', 'landing_page']);

DROP FUNCTION pg_temp.mcpe_extend_in_check(regclass, text, text, text[]);
