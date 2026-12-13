-- ============================================================
-- Workspace fan-out limit setting (MCPE-17)
-- ============================================================
-- Covers 20261201150000_workspace_fanout_limit_setting.sql:
--   - a raised workspace limit lets one message reach 100 recipients, and the
--     101st distinct recipient of that message is held
--   - a change can be audited as 'fanout_limit_changed'
--   - members cannot write the column (workspaces has no user write path)
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(6);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('f1a00000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'fanout-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}')
ON CONFLICT DO NOTHING;

INSERT INTO public.users (id, email, display_name) VALUES
  ('f1a00000-0000-0000-0000-0000000000a1', 'fanout-owner@rls-test.invalid', 'Owner')
ON CONFLICT DO NOTHING;

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('f1a0aaaa-0000-0000-0000-00000000000a', 'fanout-limit-ws', 'Fanout WS', 'f1a00000-0000-0000-0000-0000000000a1', 'pro')
ON CONFLICT DO NOTHING;

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('f1a0aaaa-0000-0000-0000-00000000000a', 'f1a00000-0000-0000-0000-0000000000a1', 'owner')
ON CONFLICT DO NOTHING;

INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, smtp_host) VALUES
  ('f1a01111-0000-0000-0000-000000000001', 'f1a0aaaa-0000-0000-0000-00000000000a',
   'imap', 'one@fanout-test.invalid', 'active', 'imap.fanout-test.invalid', 'smtp.fanout-test.invalid');

-- One gate call with the server default of 25, as the service role makes it.
CREATE FUNCTION pg_temp.gate(p_hash text, p_recipients text[])
RETURNS text LANGUAGE sql AS $$
  SELECT public.outbound_send_gate(
    'f1a0aaaa-0000-0000-0000-00000000000a', 'f1a01111-0000-0000-0000-000000000001', 1, p_hash, p_recipients,
    500, 25, 3600000, false, true
  )->>'decision'
$$;

-- n distinct fake recipient digests, offset so batches do not overlap.
CREATE FUNCTION pg_temp.recipients(p_from int, p_count int)
RETURNS text[] LANGUAGE sql AS $$
  SELECT array_agg(lpad(to_hex(i), 64, '0')) FROM generate_series(p_from, p_from + p_count - 1) AS i
$$;

SELECT is(pg_temp.gate(repeat('a', 64), pg_temp.recipients(1, 26)), 'hold',
  'with no workspace setting, 26 recipients of one message is held (default 25)');

UPDATE public.workspaces SET fanout_recipient_limit = 100 WHERE id = 'f1a0aaaa-0000-0000-0000-00000000000a';

SELECT is(pg_temp.gate(repeat('b', 64), pg_temp.recipients(1000, 100)), 'allow',
  'with the limit raised to 100, one message to 100 recipients goes out');
SELECT is(pg_temp.gate(repeat('b', 64), pg_temp.recipients(2000, 1)), 'hold',
  'the 101st distinct recipient of that message is held');

SELECT lives_ok($$
  INSERT INTO public.workspace_audit_events (workspace_id, actor_user_id, kind, details)
  VALUES ('f1a0aaaa-0000-0000-0000-00000000000a', 'f1a00000-0000-0000-0000-0000000000a1',
          'fanout_limit_changed', '{"from": 25, "to": 100}')
$$, 'fanout_limit_changed is an audit kind');

SELECT throws_ok($$
  INSERT INTO public.workspace_audit_events (workspace_id, actor_user_id, kind, details)
  VALUES ('f1a0aaaa-0000-0000-0000-00000000000a', NULL, 'not_a_kind', '{}')
$$, '23514', NULL, 'unknown audit kinds are still refused');

-- An owner cannot set the column directly: the dashboard route writes it with
-- the service role after checking the role and the bounds.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"f1a00000-0000-0000-0000-0000000000a1","role":"authenticated"}';
SELECT throws_ok($$
  UPDATE public.workspaces SET fanout_recipient_limit = 9999 WHERE id = 'f1a0aaaa-0000-0000-0000-00000000000a'
$$, '42501', NULL, 'an authenticated owner cannot write the limit directly');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
