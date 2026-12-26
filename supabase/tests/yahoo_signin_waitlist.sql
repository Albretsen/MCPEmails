-- yahoo_signin_waitlist (20261222150000): server only, one row per user, closed
-- provider list, and gone with the account. Run with: supabase test db
BEGIN;
SELECT plan(7);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('9f000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'yahoo-waitlist@rls-test.invalid', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{}');

SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$INSERT INTO public.yahoo_signin_waitlist (user_id, provider) VALUES ('9f000000-0000-0000-0000-000000000001', 'yahoo')$$,
  'the server adds a request');
SELECT throws_ok(
  $$INSERT INTO public.yahoo_signin_waitlist (user_id, provider) VALUES ('9f000000-0000-0000-0000-000000000001', 'aol')$$,
  '23505', NULL, 'one row per user');
SELECT throws_ok(
  $$UPDATE public.yahoo_signin_waitlist SET provider = 'gmail'$$,
  '23514', NULL, 'only yahoo and aol');

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" TO '{"sub":"9f000000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT throws_ok($$SELECT * FROM public.yahoo_signin_waitlist$$, '42501', NULL, 'a user cannot read it');
SELECT throws_ok(
  $$INSERT INTO public.yahoo_signin_waitlist (user_id, provider) VALUES ('9f000000-0000-0000-0000-000000000001', 'yahoo')$$,
  '42501', NULL, 'a user cannot write it');
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.yahoo_signin_waitlist$$, '42501', NULL, 'anon cannot read it');

RESET ROLE;
DELETE FROM auth.users WHERE id = '9f000000-0000-0000-0000-000000000001';
SELECT is((SELECT count(*)::int FROM public.yahoo_signin_waitlist WHERE user_id = '9f000000-0000-0000-0000-000000000001'), 0,
  'erasing the account removes the request');

SELECT * FROM finish();
ROLLBACK;
