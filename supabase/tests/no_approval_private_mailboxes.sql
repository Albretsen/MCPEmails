-- No-approval rules never decide for someone else's personal mailbox
-- (20261204150000_no_approval_private_mailboxes).
BEGIN;
SELECT plan(4);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('f1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'nap-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('f1000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'nap-member@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('f1000000-0000-4000-8000-000000000002', 'nap-a', 'NAP', 'f1000000-0000-4000-8000-000000000001', 'solo');

INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('f1000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000006', 'member')
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'member';
INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('f1000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000001', 'owner')
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner';

-- The member's personal mailbox.
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, owner_user_id, visibility)
VALUES ('f1000000-0000-4000-8000-000000000003', 'f1000000-0000-4000-8000-000000000002', 'imap',
        'm@nap-test.invalid', 'active', 'imap.nap-test.invalid', 'f1000000-0000-4000-8000-000000000006', 'private');

INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
VALUES ('f1000000-0000-4000-8000-000000000005', 'f1000000-0000-4000-8000-000000000002',
        'f1000000-0000-4000-8000-000000000006', 'Key', 'mcpe_test', 'nap-hash', '{send:email}');

INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes)
VALUES ('f1000000-0000-4000-8000-000000000004', 'f1000000-0000-4000-8000-000000000002',
        'f1000000-0000-4000-8000-000000000003', 'f1000000-0000-4000-8000-000000000005', 'Invoices',
        '{"subject":"x"}'::jsonb, '{"type":"forward","to":["a@nap-test.invalid"]}'::jsonb, 60);

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
END;
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, service_role;

CREATE FUNCTION pg_temp.covered() RETURNS text LANGUAGE sql AS $$
  SELECT public.no_approval_evaluate('f1000000-0000-4000-8000-000000000004', '{a@nap-test.invalid}')->>'covered';
$$;

-- The workspace owner trusts the address for every automation.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
SELECT public.no_approval_rule_save('f1000000-0000-4000-8000-000000000002', NULL, 'Owner rule', '{a@nap-test.invalid}', 'all_automations', NULL, NULL, 25, 'UTC', false, true);
RESET ROLE;

SELECT is(pg_temp.covered(), 'false', 'an owner''s rule does not cover a member''s personal mailbox');

UPDATE public.inboxes SET visibility = 'company' WHERE id = 'f1000000-0000-4000-8000-000000000003';
SELECT is(pg_temp.covered(), 'true', 'the same rule covers it once it is a company mailbox');

UPDATE public.inboxes SET visibility = 'private' WHERE id = 'f1000000-0000-4000-8000-000000000003';
UPDATE public.no_approval_rules SET created_by = 'f1000000-0000-4000-8000-000000000006'
 WHERE workspace_id = 'f1000000-0000-4000-8000-000000000002';
SELECT is(pg_temp.covered(), 'true', 'a rule the mailbox owner made covers their personal mailbox');

UPDATE public.no_approval_rules SET created_by = NULL
 WHERE workspace_id = 'f1000000-0000-4000-8000-000000000002';
SELECT is(pg_temp.covered(), 'false', 'a rule whose maker is gone does not cover a personal mailbox');

SELECT * FROM finish();
ROLLBACK;
