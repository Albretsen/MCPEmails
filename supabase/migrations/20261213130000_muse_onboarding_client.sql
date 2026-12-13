-- Preserve the live allowlists, including categories added since onboarding.
-- Both the dashboard and the MCP server can record a first connection.
DO $migration$
DECLARE
  item record;
  expr text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('public.workspaces'::regclass, 'workspaces_onboarding_client_check', 'onboarding_client'),
    ('public.product_funnel_events'::regclass, 'product_funnel_events_category_check', 'category')
  ) AS items(relation, constraint_name, column_name)
  LOOP
    -- Fail closed if a future migration has changed this to a multi-column
    -- check or moved the constraint to a different column.
    SELECT pg_get_expr(c.conbin, c.conrelid) INTO STRICT expr
      FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND c.conkey = ARRAY[a.attnum]
      WHERE c.conrelid = item.relation AND c.conname = item.constraint_name
        AND c.contype = 'c' AND a.attname = item.column_name;
    IF position(quote_literal('muse') in expr) = 0 THEN
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK ((%s) OR %I = %L)',
        item.relation, item.constraint_name, item.constraint_name, expr, item.column_name, 'muse');
    END IF;
  END LOOP;
END
$migration$;
