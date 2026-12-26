-- ============================================================
-- AI app ids in onboarding (20261226230000_ai_platform_onboarding_clients.sql)
-- ============================================================
-- Proves, through the real CHECKs:
--   1. workspaces.onboarding_client and product_funnel_events.category take
--      each of the 21 ids added on 2026-12-26.
--   2. Ids from before are still taken, and so are the funnel categories that
--      are not AI apps.
--   3. An id nobody declared is still refused in both places.
--   4. The first-use marker the MCP server writes in one UPDATE lands.
-- That the list matches the web code is pinned by
-- apps/web/src/lib/onboarding/clients.test.mjs.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(66);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('ac000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ai-client@rls-test.invalid', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{}');

CREATE TEMP TABLE client_ids ON COMMIT DROP AS
SELECT client, n, n <= 21 AS added
FROM unnest(ARRAY[
  'cowork', 'codex', 'gemini_cli', 'grok', 'grok_bot', 'perplexity',
  'copilot', 'github_copilot', 'copilot_cli',
  'kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'qwen_code',
  'trae', 'cherry_studio', 'openclaw', 'hermes', 'other',
  'claude', 'chatgpt', 'claude_code', 'cursor', 'vscode', 'cline', 'windsurf',
  'gemini', 'muse', 'curl'
]) WITH ORDINALITY AS t(client, n);

SELECT lives_ok(
  format($$UPDATE public.workspaces SET onboarding_client = %L
           WHERE owner_id = 'ac000000-0000-0000-0000-000000000001'$$, client),
  format('[workspace] %s is taken%s', client, CASE WHEN added THEN '' ELSE ' as before' END))
FROM client_ids ORDER BY n;

SELECT lives_ok(
  format($$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category)
           SELECT id, 'client_selected', 'success', %L FROM public.workspaces
           WHERE owner_id = 'ac000000-0000-0000-0000-000000000001'$$, client),
  format('[funnel] %s is taken%s', client, CASE WHEN added THEN '' ELSE ' as before' END))
FROM client_ids ORDER BY n;

SELECT throws_ok(
  $$UPDATE public.workspaces SET onboarding_client = 'not_an_app'
    WHERE owner_id = 'ac000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, '[workspace] an undeclared app is refused');

SELECT throws_ok(
  $$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category)
    SELECT id, 'client_selected', 'success', 'not_an_app' FROM public.workspaces
    WHERE owner_id = 'ac000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, '[funnel] an undeclared app is refused');

SELECT lives_ok(
  $$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category)
    SELECT id, 'inbox_connection', 'success', 'generic_imap' FROM public.workspaces
    WHERE owner_id = 'ac000000-0000-0000-0000-000000000001'$$,
  '[funnel] categories that are not AI apps are kept');

SELECT lives_ok(
  $$UPDATE public.workspaces
    SET analytics_first_tool_client = 'kimi', onboarding_client = 'kimi', analytics_first_tool_used_at = now()
    WHERE owner_id = 'ac000000-0000-0000-0000-000000000001'$$,
  'the first-use marker of a new app lands in one UPDATE');

SELECT * FROM finish();
ROLLBACK;
