-- ============================================================
-- Cloud storage connections: service role only
-- ============================================================
-- Covers migration 20261206213000_cloud_storage_connections:
--   - RLS is on with no policies, and anon/authenticated hold no table
--     privileges, so a browser session can neither read the encrypted tokens
--     nor write a connection;
--   - the owner of a connection, signed in, is refused like anyone else;
--   - one connection per (workspace, person, provider), and only the two
--     known providers;
--   - oauth_states accepts the two new providers and still refuses others;
--   - deleting the person removes their connections.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(11);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('c5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'cloud-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('c5a00000-0000-0000-0000-00000000000a', 'cloud-a', 'Cloud A', 'c5000000-0000-0000-0000-000000000001', 'free');

INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('c5a00000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'owner');

INSERT INTO public.cloud_storage_connections (workspace_id, user_id, provider, account_email, oauth_access_token, oauth_refresh_token)
VALUES ('c5a00000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'google_drive', 'owner@example.invalid', 'ct-access', 'ct-refresh');

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.cloud_storage_connections'::regclass),
  'RLS is on'
);
SELECT is(
  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'cloud_storage_connections'),
  0,
  'no policies: service role only'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.cloud_storage_connections', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.cloud_storage_connections', 'SELECT'),
  'anon and authenticated cannot select'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.cloud_storage_connections', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.cloud_storage_connections', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.cloud_storage_connections', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.cloud_storage_connections', 'DELETE'),
  'anon and authenticated cannot write'
);

SELECT throws_ok(
  $$INSERT INTO public.cloud_storage_connections (workspace_id, user_id, provider, oauth_access_token, oauth_refresh_token)
    VALUES ('c5a00000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'google_drive', 'a', 'b')$$,
  '23505',
  NULL,
  'one connection per workspace, person and provider'
);
SELECT throws_ok(
  $$INSERT INTO public.cloud_storage_connections (workspace_id, user_id, provider, oauth_access_token, oauth_refresh_token)
    VALUES ('c5a00000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'dropbox', 'a', 'b')$$,
  '23514',
  NULL,
  'an unknown provider is refused'
);
SELECT lives_ok(
  $$INSERT INTO public.cloud_storage_connections (workspace_id, user_id, provider, oauth_access_token, oauth_refresh_token)
    VALUES ('c5a00000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'onedrive', 'a', 'b')$$,
  'the same person may connect OneDrive beside Drive'
);

SELECT lives_ok(
  $$INSERT INTO public.oauth_states (workspace_id, user_id, provider, state, redirect_uri, expires_at)
    VALUES ('c5a00000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'google_drive', 'cs.test-1', 'https://x.invalid/cb', now() + interval '10 minutes'),
           ('c5a00000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'onedrive', 'cs.test-2', 'https://x.invalid/cb', now() + interval '10 minutes')$$,
  'oauth_states accepts google_drive and onedrive'
);
SELECT throws_ok(
  $$INSERT INTO public.oauth_states (workspace_id, user_id, provider, state, redirect_uri, expires_at)
    VALUES ('c5a00000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'dropbox', 'cs.test-3', 'https://x.invalid/cb', now() + interval '10 minutes')$$,
  '23514',
  NULL,
  'oauth_states still refuses an unknown provider'
);

-- The person who owns the connection, signed in, still reads nothing.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"c5000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SELECT throws_ok(
  'SELECT count(*) FROM public.cloud_storage_connections',
  '42501',
  NULL,
  'the owner reading the table from a browser session is refused'
);
RESET ROLE;

DELETE FROM public.workspaces WHERE id = 'c5a00000-0000-0000-0000-00000000000a';
SELECT is(
  (SELECT count(*)::int FROM public.cloud_storage_connections WHERE user_id = 'c5000000-0000-0000-0000-000000000001'),
  0,
  'deleting the workspace removes its connections'
);

SELECT * FROM finish();
ROLLBACK;
