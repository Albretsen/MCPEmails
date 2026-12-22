-- ============================================================
-- account_link_reset (20261222203000): the first provider that vouches for the
-- account address removes access that predates it, and nothing else does.
-- Run with: supabase test db
-- ============================================================
BEGIN;
SELECT plan(33);

CREATE FUNCTION pg_temp.uid(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('a11e0000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.link(n int, p text, mail text, verified boolean DEFAULT true) RETURNS void LANGUAGE sql AS $$
  INSERT INTO auth.identities (provider_id, user_id, provider, identity_data, created_at, updated_at)
  VALUES (p || n || mail, pg_temp.uid(n), p,
          jsonb_build_object('sub', p || n || mail, 'email', mail, 'email_verified', verified), now(), now()) $$;
CREATE FUNCTION pg_temp.has_password(n int) RETURNS boolean LANGUAGE sql AS
  $$ SELECT COALESCE(encrypted_password, '') <> '' FROM auth.users WHERE id = pg_temp.uid(n) $$;
CREATE FUNCTION pg_temp.live_keys(n int) RETURNS int LANGUAGE sql AS
  $$ SELECT count(*)::int FROM public.api_keys WHERE created_by = pg_temp.uid(n) AND deleted_at IS NULL $$;

-- 1 reset, 2 bystander, 3 unverified, 4 other address, 5 no password,
-- 6 already proven, 7 kill switch, 8 passwordless and unproven,
-- 9 emailed links only, 10 member of 1's workspace
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data, email_change)
SELECT pg_temp.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'u' || n || '@link-reset.example', CASE WHEN n IN (5, 8, 9) THEN NULL ELSE 'hash' END, now(), now(), now(),
       '{"provider":"email"}', '{}', CASE WHEN n = 1 THEN 'elsewhere@link-reset.example' ELSE '' END
FROM generate_series(1, 10) n;
INSERT INTO auth.sessions (id, user_id, created_at, updated_at)
SELECT gen_random_uuid(), pg_temp.uid(n), now(), now() FROM generate_series(1, 10) n;
INSERT INTO public.api_keys (workspace_id, created_by, name, key_prefix, key_hash, scopes)
SELECT w.id, w.owner_id, 'k', 'mcp_t', 'link-reset-' || w.owner_id, '{read:email}'
FROM public.workspaces w WHERE w.owner_id IN (SELECT pg_temp.uid(n) FROM generate_series(1, 10) n);
INSERT INTO auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
VALUES (gen_random_uuid(), pg_temp.uid(1), 'totp', 'verified', now(), now());
INSERT INTO public.workspace_slack_settings (workspace_id, webhook_url, created_by)
SELECT id, 'https://hooks.slack.com/' || 'services/T00000000/B00000000/' || repeat('x', 24), owner_id FROM public.workspaces WHERE owner_id = pg_temp.uid(1);

INSERT INTO auth.flow_state (id, user_id, auth_code, code_challenge_method, code_challenge, provider_type, authentication_method)
VALUES (gen_random_uuid(), pg_temp.uid(1), 'c', 's256', 'c', 'github', 'oauth');
INSERT INTO public.billing_invoice_recipients (user_id, emails) VALUES (pg_temp.uid(1), '{copy@else.example}');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT id, pg_temp.uid(10), 'member' FROM public.workspaces WHERE owner_id = pg_temp.uid(1);
INSERT INTO public.api_keys (workspace_id, created_by, name, key_prefix, key_hash, scopes)
SELECT id, pg_temp.uid(10), 'mate', 'mcp_t', 'link-reset-mate', '{read:email}' FROM public.workspaces WHERE owner_id = pg_temp.uid(1);
INSERT INTO public.workspace_invites (workspace_id, invited_by, email, role, token_hash)
SELECT id, owner_id, 'invitee@else.example', 'admin', 'link-reset-invite' FROM public.workspaces WHERE owner_id = pg_temp.uid(1);
INSERT INTO public.no_approval_rules (workspace_id, name, recipients, enabled)
SELECT id, 'r', '{else@else.example}', true FROM public.workspaces WHERE owner_id = pg_temp.uid(1);

-- A provider with another address does not reset, and is removed by the reset.
SELECT pg_temp.link(1, 'github', 'someone@else.example');
SELECT ok(pg_temp.has_password(1), 'another address: password kept');
SELECT is(pg_temp.live_keys(1), 1, 'another address: key kept');

SELECT pg_temp.link(1, 'google', 'U1@link-reset.example');
SELECT ok(NOT pg_temp.has_password(1), 'reset: password removed');
SELECT is(pg_temp.live_keys(1), 0, 'reset: API key revoked');
SELECT is((SELECT count(*)::int FROM auth.sessions WHERE user_id = pg_temp.uid(1)), 0, 'reset: sessions ended');
SELECT is((SELECT count(*)::int FROM auth.mfa_factors WHERE user_id = pg_temp.uid(1)), 0, 'reset: MFA factors removed');
SELECT is((SELECT string_agg(provider, ',') FROM auth.identities WHERE user_id = pg_temp.uid(1)), 'google',
          'reset: only the vouching identity is left');
SELECT is((SELECT email_change::text FROM auth.users WHERE id = pg_temp.uid(1)), '', 'reset: pending address change dropped');
SELECT is((SELECT count(*)::int FROM public.workspace_slack_settings s JOIN public.workspaces w ON w.id = s.workspace_id
           WHERE w.owner_id = pg_temp.uid(1)), 0, 'reset: Slack target removed');
SELECT is((SELECT keys_revoked FROM public.account_link_resets WHERE user_id = pg_temp.uid(1)), 1, 'reset: recorded');
SELECT is((SELECT count(*)::int FROM public.workspaces WHERE owner_id = pg_temp.uid(1) AND deleted_at IS NULL), 1,
          'reset: workspace kept');
SELECT is((SELECT count(*)::int FROM auth.flow_state WHERE user_id = pg_temp.uid(1)), 0, 'reset: issued codes dropped');
SELECT is((SELECT count(*)::int FROM public.billing_invoice_recipients WHERE user_id = pg_temp.uid(1)), 0, 'reset: invoice copies stopped');
SELECT is((SELECT count(*)::int FROM public.workspace_invites WHERE token_hash = 'link-reset-invite'), 0, 'reset: pending invite dropped');
SELECT is((SELECT count(*)::int FROM public.no_approval_rules r JOIN public.workspaces w ON w.id = r.workspace_id
           WHERE w.owner_id = pg_temp.uid(1) AND r.enabled), 0, 'reset: no-approval rule off');
SELECT is(pg_temp.live_keys(10), 2, 'reset: a teammate keeps their own keys');
SELECT throws_like($$ SELECT pg_temp.link(1, 'github', 'late@else.example') $$, '%paused for an hour%',
                   'after a reset another address is refused');

UPDATE auth.users SET encrypted_password = 'new' WHERE id = pg_temp.uid(1);
SELECT pg_temp.link(1, 'github', 'u1@link-reset.example');
SELECT ok(pg_temp.has_password(1), 'a second provider does not reset again');

SELECT ok(pg_temp.has_password(2) AND pg_temp.live_keys(2) = 1, 'another account is untouched');

SELECT pg_temp.link(3, 'github', 'u3@link-reset.example', false);
SELECT ok(pg_temp.has_password(3) AND pg_temp.live_keys(3) = 1, 'an unverified address does not reset');
SELECT pg_temp.link(3, 'google', 'u3@link-reset.example');
SELECT ok(NOT pg_temp.has_password(3), 'and does not count as proof for a later one');

SELECT pg_temp.link(4, 'google', 'other4@link-reset.example');
SELECT ok(pg_temp.has_password(4) AND pg_temp.live_keys(4) = 1, 'another address alone does not reset');

SELECT pg_temp.link(5, 'google', 'u5@link-reset.example');
SELECT is(pg_temp.live_keys(5), 1, 'no password: nothing to reset');

SELECT pg_temp.link(8, 'github', 'u8@link-reset.example', false);
SELECT is(pg_temp.live_keys(8), 1, 'passwordless, unverified provider: nothing yet');
SELECT pg_temp.link(8, 'google', 'u8@link-reset.example');
SELECT is(pg_temp.live_keys(8), 0, 'passwordless but unproven: a vouching provider resets');
SELECT is((SELECT string_agg(provider, ',') FROM auth.identities WHERE user_id = pg_temp.uid(8)), 'google',
          'and removes the unverified identity');

SELECT pg_temp.link(9, 'email', 'u9@link-reset.example', false);
SELECT pg_temp.link(9, 'google', 'u9@link-reset.example');
SELECT is(pg_temp.live_keys(9), 1, 'emailed links only: kept');

UPDATE auth.users SET encrypted_password = NULL WHERE id = pg_temp.uid(6);
SELECT pg_temp.link(6, 'google', 'u6@link-reset.example');
UPDATE auth.users SET encrypted_password = 'later' WHERE id = pg_temp.uid(6);
SELECT pg_temp.link(6, 'github', 'u6@link-reset.example');
SELECT ok(pg_temp.has_password(6) AND pg_temp.live_keys(6) = 1, 'a provider signup that later set a password is kept');

UPDATE public.auth_hook_switches SET enabled = false WHERE name = 'account_link_reset';
SELECT pg_temp.link(7, 'google', 'u7@link-reset.example');
SELECT ok(pg_temp.has_password(7) AND pg_temp.live_keys(7) = 1, 'kill switch off: no reset');

SELECT ok(NOT has_table_privilege('authenticated', 'public.account_link_resets', 'SELECT'), 'users cannot read resets');
SELECT ok(NOT has_table_privilege('anon', 'public.account_link_resets', 'SELECT'), 'anon cannot read resets');
SELECT ok(NOT has_function_privilege('authenticated', 'public.account_link_reset()', 'EXECUTE'), 'users cannot call the trigger function');
SELECT ok(NOT has_function_privilege('authenticated', 'public.account_link_vouches(text, jsonb)', 'EXECUTE'), 'users cannot call the helper');

SELECT * FROM finish();
ROLLBACK;
