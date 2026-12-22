-- ============================================================
-- A signed-in user writes only their profile fields on public.users
-- (20261222170000_users_profile_columns_only.sql)
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(14);

INSERT INTO auth.users (
  id, instance_id, aud, role, email,
  encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('5f100000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'own@profile-columns.invalid',
   'x', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('5f200000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'other@profile-columns.invalid',
   'x', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}');

SELECT results_eq(
  $$SELECT attname::text COLLATE "default" FROM pg_attribute
     WHERE attrelid = 'public.users'::regclass AND attnum > 0 AND NOT attisdropped
       AND has_column_privilege('authenticated', 'public.users', attname, 'UPDATE')
     ORDER BY 1$$,
  ARRAY['display_name', 'signature_phone', 'signature_title', 'updated_at'],
  'authenticated can update the four profile columns and nothing else');
SELECT is_empty(
  $$SELECT attname::text FROM pg_attribute
     WHERE attrelid = 'public.users'::regclass AND attnum > 0 AND NOT attisdropped
       AND (has_column_privilege('anon', 'public.users', attname, 'UPDATE')
         OR has_column_privilege('anon', 'public.users', attname, 'INSERT')
         OR has_column_privilege('authenticated', 'public.users', attname, 'INSERT'))$$,
  'anon writes no column, and neither browser role inserts');
SELECT is(has_table_privilege('authenticated', 'public.users', 'DELETE'), false, 'authenticated cannot delete');
SELECT is(has_table_privilege('anon', 'public.users', 'DELETE'), false, 'anon cannot delete');

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" TO
  '{"sub":"5f100000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$UPDATE public.users SET email = 'someone@else.invalid' WHERE id = '5f100000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'a user cannot change the stored email');
SELECT throws_ok(
  $$UPDATE public.users SET sso_provider_id = NULL WHERE id = '5f100000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'a user cannot change the SSO provider');
SELECT throws_ok(
  $$UPDATE public.users SET display_name = 'x', email = 'someone@else.invalid' WHERE id = '5f100000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'nor alongside a column they may write');
SELECT throws_ok(
  $$DELETE FROM public.users WHERE id = '5f100000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'a user cannot delete the row');
SELECT is((SELECT count(*)::int FROM public.users WHERE id = '5f100000-0000-0000-0000-000000000001'), 1,
  'a user still reads their own row');
SELECT lives_ok(
  $$UPDATE public.users SET display_name = 'New name', signature_title = 'CTO', signature_phone = '1', updated_at = now()
     WHERE id = '5f100000-0000-0000-0000-000000000001'$$,
  'the profile fields still save');
SELECT lives_ok(
  $$UPDATE public.users SET display_name = 'Not mine' WHERE id = '5f200000-0000-0000-0000-000000000002'$$,
  'an update of another user''s row matches nothing');
RESET ROLE;

SELECT is((SELECT display_name || '/' || signature_title FROM public.users WHERE id = '5f100000-0000-0000-0000-000000000001'),
  'New name/CTO', 'the profile update landed');
SELECT isnt((SELECT display_name FROM public.users WHERE id = '5f200000-0000-0000-0000-000000000002'),
  'Not mine', 'the other user''s row is untouched');

SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$UPDATE public.users SET unsubscribed_at = now() WHERE id = '5f100000-0000-0000-0000-000000000001'$$,
  'the service role still writes the unsubscribe stamp');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
