-- ============================================================
-- public.my_has_password() (migration 20261201200000_one_account_lookups)
-- ============================================================
--   * an account with a password: true;
--   * a Google or GitHub signup (empty or NULL encrypted_password): false,
--     even when app_metadata lists "email" among its providers;
--   * it answers only for auth.uid(), never returns the hash;
--   * anon cannot call it.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(6);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('a9100000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'haspw@pw.invalid', '$2a$10$abcdefghijklmnopqrstuv', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('a9100000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'google-empty@pw.invalid', '', now(), now(), now(), '{"provider":"google","providers":["google","email"]}', '{}'),
  ('a9100000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'github-null@pw.invalid', NULL, now(), now(), now(), '{"provider":"github","providers":["github"]}', '{}')
ON CONFLICT DO NOTHING;

SELECT is(
  (SELECT pg_catalog.format_type(p.prorettype, NULL) FROM pg_proc p WHERE p.proname = 'my_has_password'),
  'boolean',
  'returns only a boolean'
);

SET LOCAL ROLE authenticated;

SET LOCAL "request.jwt.claims" TO '{"sub":"a9100000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT is(public.my_has_password(), true, 'an account with a password: true');

SET LOCAL "request.jwt.claims" TO '{"sub":"a9100000-0000-0000-0000-000000000002","role":"authenticated"}';
SELECT is(public.my_has_password(), false, 'empty password with "email" in providers: false');

SET LOCAL "request.jwt.claims" TO '{"sub":"a9100000-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT is(public.my_has_password(), false, 'NULL password: false');

SELECT throws_ok(
  $$ SELECT encrypted_password FROM auth.users $$,
  '42501',
  NULL,
  'a browser session cannot read the hash'
);

RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok(
  $$ SELECT public.my_has_password() $$,
  '42501',
  NULL,
  'anon cannot call it'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
