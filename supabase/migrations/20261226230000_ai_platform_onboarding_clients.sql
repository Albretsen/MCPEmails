-- ============================================================
-- Let onboarding name the new AI apps
--
-- WHY. Setup, the dashboard picker and the MCP server can now tell 21 more
-- choices apart: Claude Cowork, Codex, Gemini CLI, Grok, Grok Bot, Perplexity,
-- Microsoft Copilot, GitHub Copilot and its CLI, Kimi, WorkBuddy, Doubao,
-- DeepSeek, QwenWork, Qwen, Qwen Code, TRAE, Cherry Studio, OpenClaw, Hermes
-- Agent and "other". From here on `gemini` means the Gemini app and
-- `gemini_cli` the terminal tool. No row is changed: a workspace that chose
-- Gemini CLI before this keeps `gemini`, because the MCP server wrote the same
-- word for the app and the two cannot be told apart afterwards.
--
-- WHAT. The two CHECKs these ids meet, widened from what is live, so a value
-- another migration added is kept (the way 20261213130000 added `muse`):
--   public.workspaces.onboarding_client
--   public.product_funnel_events.category
-- workspaces.analytics_first_tool_client has no CHECK.
--
-- RELEASE ORDER: APPLY THIS BEFORE THE WEB CODE AND mcp-server DEPLOY. The MCP
-- server writes the first-use marker and onboarding_client in ONE UPDATE, so a
-- refused id would lose the whole marker of that workspace. Applying it first
-- is harmless: the old code never writes the new ids.
--
-- LOCKS. Each ALTER needs its table to itself while the rows are checked. It
-- gives up after 3 seconds if a long transaction holds the table; nothing is
-- changed then, so run the file again. Running it twice changes nothing.
-- ============================================================
DO $migration$
DECLARE
  new_clients constant text[] := ARRAY[
    'cowork', 'codex', 'gemini_cli', 'grok', 'grok_bot', 'perplexity',
    'copilot', 'github_copilot', 'copilot_cli',
    'kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'qwen_code',
    'trae', 'cherry_studio', 'openclaw', 'hermes', 'other'
  ];
  item record;
  expr text;
  missing text;
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  FOR item IN SELECT * FROM (VALUES
    ('public.workspaces'::regclass, 'workspaces_onboarding_client_check', 'onboarding_client'),
    ('public.product_funnel_events'::regclass, 'product_funnel_events_category_check', 'category')
  ) AS items(relation, constraint_name, column_name)
  LOOP
    -- Fail closed if a later migration has changed this to a multi-column
    -- check or moved the constraint to a different column.
    SELECT pg_get_expr(c.conbin, c.conrelid) INTO STRICT expr
      FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND c.conkey = ARRAY[a.attnum]
      WHERE c.conrelid = item.relation AND c.conname = item.constraint_name
        AND c.contype = 'c' AND a.attname = item.column_name;
    -- `other` is a funnel category already (a cancellation reason).
    SELECT string_agg(quote_literal(client), ', ' ORDER BY position_in_list) INTO missing
      FROM unnest(new_clients) WITH ORDINALITY AS n(client, position_in_list)
      WHERE position(quote_literal(client) in expr) = 0;
    IF missing IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK ((%s) OR %I = ANY (ARRAY[%s]))',
        item.relation, item.constraint_name, item.constraint_name, expr, item.column_name, missing);
    END IF;
  END LOOP;
END
$migration$;
