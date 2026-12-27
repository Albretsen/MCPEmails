-- ============================================================
-- The connect dialog's own steps (20261227090000_connect_dialog_steps.sql)
-- ============================================================
-- Proves:
--   1. product_funnel_events accepts connect_dialog_opened with and without an
--      opener, and connect_dialog_started with each way on, in the shape the
--      web app writes them.
--   2. The values that were there before are kept, in both lists.
--   3. An undeclared stage, or an address in entry_point, is still refused.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(14);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('9f000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'owner@connect-dialog-test.invalid', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{}');

CREATE TEMP TABLE ws ON COMMIT DROP AS
SELECT id FROM public.workspaces WHERE owner_id = '9f000000-0000-0000-0000-000000000001';

-- 1. As the web app writes them.
SELECT lives_ok(
  $$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category)
    SELECT id, 'connect_dialog_opened', 'success', 'unknown' FROM ws$$,
  '[funnel] connect_dialog_opened without an opener');
SELECT lives_ok(
  $$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category, entry_point)
    SELECT id, 'connect_dialog_opened', 'success', 'unknown', 'header' FROM ws$$,
  '[funnel] connect_dialog_opened with its opener');
SELECT lives_ok(
  format($$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category, entry_point)
    SELECT id, 'connect_dialog_started', 'success', 'gmail', %L FROM ws$$, way),
  '[funnel] connect_dialog_started by ' || way)
FROM unnest(ARRAY['address', 'signup_address', 'tile', 'resume', 'same_domain', 'manual', 'landing_page']) AS way;

-- 2. Nothing that was there before is gone.
SELECT lives_ok(
  $$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category, entry_point)
    SELECT id, 'provider_selected', 'success', 'gmail', 'second_inbox' FROM ws$$,
  '[funnel] an earlier stage and an earlier opener are kept');
SELECT lives_ok(
  $$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category, entry_point)
    SELECT id, 'app_password_link_clicked', 'success', 'web_de', 'two_step' FROM ws$$,
  '[funnel] an earlier link is kept');

-- 3. Still a closed list.
SELECT throws_ok(
  $$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category)
    SELECT id, 'connect_dialog_closed', 'success', 'unknown' FROM ws$$,
  '23514', NULL, '[funnel] an undeclared stage is refused');
SELECT throws_ok(
  $$INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category, entry_point)
    SELECT id, 'connect_dialog_started', 'success', 'gmail', 'me@example.com' FROM ws$$,
  '23514', NULL, '[funnel] an address is never a way on');
SELECT is(
  (SELECT count(*)::int FROM public.product_funnel_events
    WHERE workspace_id = (SELECT id FROM ws) AND stage LIKE 'connect_dialog_%'),
  9, '[funnel] nine rows were written');

SELECT * FROM finish();
ROLLBACK;
