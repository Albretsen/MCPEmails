-- ============================================================
-- Inbox settings panel release health (20261203120000_inbox_settings_events.sql)
-- ============================================================
-- Proves:
--   1. inbox_settings_events takes the rows the web app writes and refuses an
--      undeclared event, setting or outcome.
--   2. growth_inbox_settings_daily counts opens, saves by outcome and failed
--      loads per day, and leaves out internal workspaces.
--   3. growth_inbox_settings_breakdown groups by (event, setting, outcome).
--   4. The browser roles cannot read the table or call the functions.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(11);

INSERT INTO auth.users (
  id, instance_id, aud, role, email,
  encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
SELECT
  ('a9100000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'owner' || n || '@inbox-settings-test.invalid',
  'x', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'
FROM generate_series(1, 2) AS n;

CREATE TEMP TABLE ws AS
  SELECT right(owner_id::text, 1)::int AS n, id FROM public.workspaces
  WHERE owner_id::text LIKE 'a9100000-0000-0000-0000-00000000000%';

CREATE TEMP TABLE daily_before AS
  SELECT coalesce(sum(opens), 0) AS opens, coalesce(sum(saves_ok), 0) AS ok,
         coalesce(sum(saves_failed), 0) AS failed, coalesce(sum(loads_failed), 0) AS loads
  FROM public.growth_inbox_settings_daily(7, '{}', '{}');

SELECT lives_ok($$
  INSERT INTO public.inbox_settings_events (workspace_id, event, setting, outcome)
  SELECT id, e, s, o FROM ws,
    (VALUES ('panel_opened', NULL, 'success'),
            ('tab_viewed', 'review', 'success'),
            ('setting_saved', 'review_mode', 'success'),
            ('setting_saved', 'signature', 'failure'),
            ('load_failed', 'folders', 'failure')) AS v(e, s, o)
$$, 'the rows the web app writes are accepted');

SELECT throws_ok($$
  INSERT INTO public.inbox_settings_events (workspace_id, event) SELECT id, 'panel_closed' FROM ws LIMIT 1
$$, '23514', NULL, 'an undeclared event is refused');
SELECT throws_ok($$
  INSERT INTO public.inbox_settings_events (workspace_id, event, setting) SELECT id, 'setting_saved', 'password' FROM ws LIMIT 1
$$, '23514', NULL, 'an undeclared setting is refused');
SELECT throws_ok($$
  INSERT INTO public.inbox_settings_events (workspace_id, event, outcome) SELECT id, 'panel_opened', 'maybe' FROM ws LIMIT 1
$$, '23514', NULL, 'an undeclared outcome is refused');

-- Owner 2 is one of ours.
CREATE TEMP TABLE daily_after AS
  SELECT coalesce(sum(opens), 0) AS opens, coalesce(sum(saves_ok), 0) AS ok,
         coalesce(sum(saves_failed), 0) AS failed, coalesce(sum(loads_failed), 0) AS loads
  FROM public.growth_inbox_settings_daily(7, ARRAY['owner2@inbox-settings-test.invalid'], '{}');

SELECT is((SELECT a.opens - b.opens FROM daily_after a, daily_before b), 1::numeric, 'one customer open, the internal one left out');
SELECT is((SELECT a.ok - b.ok FROM daily_after a, daily_before b), 1::numeric, 'one successful save');
SELECT is((SELECT a.failed - b.failed FROM daily_after a, daily_before b), 1::numeric, 'one failed save');
SELECT is((SELECT a.loads - b.loads FROM daily_after a, daily_before b), 1::numeric, 'one failed load');

SELECT ok(
  EXISTS (SELECT 1 FROM public.growth_inbox_settings_breakdown(7, '{}', '{}')
          WHERE event = 'setting_saved' AND setting = 'signature' AND outcome = 'failure' AND events >= 2),
  'the breakdown groups by event, setting and outcome'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.inbox_settings_events', 'SELECT'),
  'a signed-in browser cannot read the events'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.growth_inbox_settings_daily(integer, text[], text[])', 'EXECUTE'),
  'a signed-in browser cannot call the growth function'
);

SELECT * FROM finish();
ROLLBACK;
