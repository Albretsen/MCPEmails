-- growth_projection (20261226150000): server only, the projection cannot be
-- changed by the app, and people are counted by Oslo day and by age.
-- Run with: supabase test db
BEGIN;
SELECT plan(16);

-- One who paid long ago, one who never did, one who left, one who paid within
-- hours, and one of our own.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
SELECT ('9e000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'person' || n || '@projection-test.invalid', 'x', now(), now(), now(),
  '{"provider":"email","providers":["email"]}', '{}'
FROM generate_series(1, 5) AS n;
INSERT INTO public.internal_accounts (email) VALUES ('person5@projection-test.invalid');

UPDATE public.users SET created_at = now() - interval '10 days' WHERE email IN ('person1@projection-test.invalid', 'person2@projection-test.invalid');
UPDATE public.users SET created_at = now() - interval '3 days', deleted_at = now() - interval '1 day' WHERE email = 'person3@projection-test.invalid';
UPDATE public.users SET created_at = now() - interval '2 days' WHERE email IN ('person4@projection-test.invalid', 'person5@projection-test.invalid');
INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category, occurred_at)
SELECT w.id, 'checkout_completed', 'success', 'personal', u.created_at + CASE u.email
    WHEN 'person1@projection-test.invalid' THEN interval '2 days' ELSE interval '12 hours' END
FROM public.workspaces w JOIN public.users u ON u.id = w.owner_id
WHERE u.email IN ('person1@projection-test.invalid', 'person4@projection-test.invalid', 'person5@projection-test.invalid');

SET LOCAL ROLE service_role;
CREATE TEMP TABLE counted AS SELECT public.growth_projection_people(now() - interval '5 days', '{0,1,7,30}') AS result;

SELECT is(jsonb_array_length(result -> 'bands'), 3, 'one completed sample per age band') FROM counted;
SELECT is((SELECT sum(value::int)::int FROM jsonb_each_text(result -> 'mix')), 4,
  'recent source mix counts each external signup once') FROM counted;
SELECT is(result #> '{bands,2}', '{}'::jsonb, 'immature signups cannot lower later conversion') FROM counted;
SELECT is(jsonb_array_length(result -> 'ages'), 3, 'one range between each pair of ages') FROM counted;
SELECT is(round((result #>> '{ages,0,days}')::numeric, 6), 1.5, 'first day: one whole day and one half before paying') FROM counted;
SELECT is(round((result #>> '{ages,1,days}')::numeric, 6), 3::numeric, 'days 1 to 7: from the start asked for, until they left') FROM counted;
SELECT is(round((result #>> '{ages,2,days}')::numeric, 6), 3::numeric, 'days 7 to 30: until now') FROM counted;
SELECT is(result #>> '{ages,0,paid}', '1', 'only a first payment since the start asked for counts, and never ours') FROM counted;
SELECT is(
  (SELECT day - 'day' FROM counted, jsonb_array_elements(result -> 'days') AS day
    WHERE day ->> 'day' = to_char((now() - interval '10 days') AT TIME ZONE 'Europe/Oslo', 'YYYY-MM-DD')),
  '{"joined": 2, "open": 1}', 'both signed up that day and one of them has not paid');
SELECT is(
  (SELECT sum((day ->> 'open')::int)::int FROM counted, jsonb_array_elements(result -> 'days') AS day), 1,
  'whoever has paid or left is not waiting to pay');

INSERT INTO public.growth_projection_days (day, mrr_usd, paying, cash_usd) VALUES ('2001-01-01', 1, 1, 1);
SELECT lives_ok(
  $$INSERT INTO public.growth_projection_days (day, mrr_usd, paying, cash_usd) VALUES ('2001-01-01', 2, 2, 2)
    ON CONFLICT (day) DO UPDATE SET mrr_usd = excluded.mrr_usd$$, 'the server rewrites a day as it goes');
SELECT lives_ok('SELECT * FROM public.growth_projections', 'the server reads the projection');
SELECT throws_ok(
  $$INSERT INTO public.growth_projections (made_at, payload) VALUES (now(), '{}')$$, '42501', NULL, 'the server cannot add one');
SELECT throws_ok($$UPDATE public.growth_projections SET payload = '{}'$$, '42501', NULL, 'the server cannot change it');

RESET ROLE;
SELECT ok(
  NOT has_table_privilege(role, 'public.growth_projections', 'SELECT') AND NOT has_table_privilege(role, 'public.growth_projection_days', 'SELECT')
    AND NOT has_function_privilege(role, 'public.growth_projection_people(timestamptz, integer[])', 'EXECUTE'),
  role || ' reaches none of it')
FROM unnest(ARRAY['anon', 'authenticated']) AS role;

SELECT * FROM finish();
ROLLBACK;
