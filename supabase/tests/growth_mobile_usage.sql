BEGIN;
SELECT plan(8);

SELECT ok(NOT has_function_privilege('anon', 'public.growth_mobile_usage(integer,timestamptz,text[],text[])', 'EXECUTE'), 'anon cannot read mobile usage');
SELECT ok(NOT has_function_privilege('authenticated', 'public.growth_mobile_usage(integer,timestamptz,text[],text[])', 'EXECUTE'), 'customers cannot read mobile usage');

-- 1 new iPhone user, 2 existing Android user idle for ten days, 3 on both,
-- 4 web only, 5 tester from before release, 6 ours, 7 store review account.
INSERT INTO auth.users(id, email, created_at, aud, role)
SELECT md5('mobuse'||i)::uuid, mail, now() - joined, 'authenticated', 'authenticated'
FROM (VALUES
  (1,'mobuse1@example.invalid', interval '2 days 5 minutes'),
  (2,'mobuse2@example.invalid', interval '90 days'),
  (3,'mobuse3@example.invalid', interval '90 days'),
  (4,'mobuse4@example.invalid', interval '90 days'),
  (5,'mobuse5@example.invalid', interval '90 days'),
  (6,'mobuse6@example.invalid', interval '90 days'),
  (7,'mobuse7@example.com',     interval '90 days')) v(i, mail, joined);
INSERT INTO public.users(id, email, created_at)
SELECT id, email, created_at FROM auth.users WHERE email LIKE 'mobuse%'
ON CONFLICT (id) DO UPDATE SET created_at = excluded.created_at;

INSERT INTO auth.sessions(id, user_id, created_at, refreshed_at, user_agent)
SELECT gen_random_uuid(), md5('mobuse'||i)::uuid, now() - made, (now() - refreshed) AT TIME ZONE 'UTC', ua
FROM (VALUES
  (1, interval '2 days',  interval '1 hour', 'MCPEmails/11 CFNetwork/3896.300 Darwin/27.3.0'),
  (2, interval '10 days', NULL,              'okhttp/4.12.0'),
  (3, interval '3 days',  interval '2 days', 'MCPEmails/12 CFNetwork/3896.300 Darwin/27.3.0'),
  (3, interval '1 day 1 hour', NULL,         'okhttp/4.12.0'),
  (4, interval '1 day',   interval '1 hour', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)'),
  (5, interval '40 days', NULL,              'okhttp/4.12.0'),
  (5, interval '1 day',   interval '1 hour', 'okhttp/4.12.0'),
  (6, interval '1 day',   interval '1 hour', 'MCPEmails/11 CFNetwork/3896.300 Darwin/27.3.0'),
  (7, interval '1 day',   interval '1 hour', 'MCPEmails/11 CFNetwork/3896.300 Darwin/27.3.0')
) v(i, made, refreshed, ua);

CREATE TEMP TABLE r AS SELECT public.growth_mobile_usage(
  28, now() - interval '20 days', '{mobuse6@example.invalid}', '{}') AS j;

SELECT is((SELECT (j - 'daily' - 'recent' - 'first_at') FROM r),
  '{"people":3,"ios":2,"android":2,"active_1d":1,"active_7d":2,"new_accounts":1,"alerts":0}'::jsonb,
  'counts customers in the app, not web, testers, internal or review accounts');
SELECT is((SELECT (j->>'first_at')::timestamptz FROM r), now() - interval '10 days', 'first customer sign-in');
SELECT is((SELECT jsonb_array_length(j->'daily') FROM r), 21, 'days start at the release, not before it');
SELECT is((SELECT sum((d->>'ios')::int + (d->>'android')::int) FROM r, jsonb_array_elements(j->'daily') d), 3::bigint, 'each person is new on one day only');
SELECT is((SELECT array_agg(p->>'email' ORDER BY o) FROM r, jsonb_array_elements(j->'recent') WITH ORDINALITY x(p, o)),
  ARRAY['mobuse1@example.invalid','mobuse3@example.invalid','mobuse2@example.invalid'], 'newest first');
SELECT is((SELECT j->'recent'->1->'build' FROM r), '12'::jsonb, 'iPhone build number');
SELECT * FROM finish();
ROLLBACK;
