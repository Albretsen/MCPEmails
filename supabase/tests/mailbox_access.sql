-- ============================================================
-- Per-mailbox "can read" / "can send"; personal stays private
-- ============================================================
-- Covers 20261201220000_mailbox_access_read_send.sql (MCPE-3, MCPE-4):
--   * company mailboxes shared with everyone or with chosen people, each
--     person at read or send, per-person rows overriding the everyone level;
--   * credential_inbox_scope() carries the send list only when something is
--     read-only;
--   * owner/admin control company mailboxes, add themselves explicitly, and
--     never see anyone's personal mailbox (directory, RLS, set_inbox_access);
--     they get a per-person count instead;
--   * the Viewer role converts to member + read;
--   * kind changes: company -> personal by admins, personal -> company;
--   * leaving drops a person's rows; cancelling a scheduled send needs send.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(47);

-- O owner, A admin, K member (Kari), V joins as a viewer, P member with a
-- personal mailbox, X outsider.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
SELECT u::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       e, 'x', now(), now(), now(), '{"provider":"email"}', '{}'
  FROM (VALUES
    ('c3a00000-0000-0000-0000-0000000000a1', 'acc-owner@rls-test.invalid'),
    ('c3a00000-0000-0000-0000-0000000000a2', 'acc-admin@rls-test.invalid'),
    ('c3a00000-0000-0000-0000-0000000000a3', 'acc-kari@rls-test.invalid'),
    ('c3a00000-0000-0000-0000-0000000000a4', 'acc-viewer@rls-test.invalid'),
    ('c3a00000-0000-0000-0000-0000000000a5', 'acc-personal@rls-test.invalid'),
    ('c3a00000-0000-0000-0000-0000000000a6', 'acc-outsider@rls-test.invalid')
  ) AS t(u, e)
ON CONFLICT DO NOTHING;

INSERT INTO public.users (id, email, display_name)
SELECT id, email, split_part(email, '@', 1) FROM auth.users WHERE email LIKE 'acc-%@rls-test.invalid'
ON CONFLICT DO NOTHING;

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('c3a0aaaa-0000-0000-0000-00000000000a', 'acc-ws', 'Access', 'c3a00000-0000-0000-0000-0000000000a1', 'pro')
ON CONFLICT DO NOTHING;

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a1', 'owner'),
  ('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a2', 'admin'),
  ('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a3', 'member'),
  ('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a5', 'member');

-- S support@ (company, everyone), F finance@ (company, chosen people),
-- PM P's personal mailbox, OM the owner's personal mailbox.
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, owner_user_id, visibility) VALUES
  ('c3a01111-0000-0000-0000-000000000001', 'c3a0aaaa-0000-0000-0000-00000000000a', 'imap', 'support@acc.invalid', 'active',
   'c3a00000-0000-0000-0000-0000000000a1', 'company'),
  ('c3a01111-0000-0000-0000-000000000002', 'c3a0aaaa-0000-0000-0000-00000000000a', 'imap', 'finance@acc.invalid', 'active',
   'c3a00000-0000-0000-0000-0000000000a1', 'company'),
  ('c3a01111-0000-0000-0000-000000000003', 'c3a0aaaa-0000-0000-0000-00000000000a', 'imap', 'p@acc.invalid', 'active',
   'c3a00000-0000-0000-0000-0000000000a5', 'private'),
  ('c3a01111-0000-0000-0000-000000000004', 'c3a0aaaa-0000-0000-0000-00000000000a', 'imap', 'o@acc.invalid', 'active',
   'c3a00000-0000-0000-0000-0000000000a1', 'private');

-- ------------------------------------------------------------
-- 1. Schema and defaults
-- ------------------------------------------------------------
SELECT has_table('public', 'inbox_access', 'inbox_access exists');
SELECT has_column('public', 'inboxes', 'everyone_access', 'inboxes.everyone_access exists');
SELECT is((SELECT everyone_access FROM public.inboxes WHERE id = 'c3a01111-0000-0000-0000-000000000001'),
  'send', 'a company mailbox inserted without a level is open to everyone, can send');
SELECT is((SELECT everyone_access FROM public.inboxes WHERE id = 'c3a01111-0000-0000-0000-000000000003'),
  NULL, 'a personal mailbox has no everyone level');
SELECT throws_ok(
  $$UPDATE public.inboxes SET everyone_access = 'admin' WHERE id = 'c3a01111-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'everyone_access only takes read or send');
UPDATE public.inboxes SET everyone_access = 'send' WHERE id = 'c3a01111-0000-0000-0000-000000000003';
SELECT is((SELECT everyone_access FROM public.inboxes WHERE id = 'c3a01111-0000-0000-0000-000000000003'),
  NULL, 'a personal mailbox cannot be given an everyone level');
SELECT ok(NOT has_function_privilege('authenticated', 'public.set_inbox_access(uuid, uuid, boolean, text, jsonb)', 'EXECUTE'),
  'set_inbox_access is service-role only');
SELECT ok(NOT has_function_privilege('authenticated', 'public.make_inbox_personal(uuid, uuid, uuid)', 'EXECUTE'),
  'make_inbox_personal is service-role only');
SELECT ok(NOT has_table_privilege('authenticated', 'public.inbox_access', 'INSERT'),
  'members cannot write inbox_access');

-- F becomes chosen-people (as the owner would through the dashboard).
SELECT lives_ok(
  $$SELECT public.set_inbox_access('c3a01111-0000-0000-0000-000000000002', 'c3a00000-0000-0000-0000-0000000000a1', true, NULL, '[]'::jsonb)$$,
  'owner switches finance@ to chosen people');

-- ------------------------------------------------------------
-- 2. The Viewer role is retired
-- ------------------------------------------------------------
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a4', 'viewer');
SELECT is((SELECT role FROM public.workspace_members
            WHERE workspace_id = 'c3a0aaaa-0000-0000-0000-00000000000a' AND user_id = 'c3a00000-0000-0000-0000-0000000000a4'),
  'member', 'a viewer joins as a member');
SELECT is(public.inbox_access_level('c3a01111-0000-0000-0000-000000000001', 'c3a00000-0000-0000-0000-0000000000a4'),
  'read', 'the former viewer can read support@ and not send');
SELECT is(public.inbox_access_level('c3a01111-0000-0000-0000-000000000002', 'c3a00000-0000-0000-0000-0000000000a4'),
  NULL, 'the former viewer gets nothing on a chosen-people mailbox');

-- ------------------------------------------------------------
-- 3. "Kari can read support@ but cannot send"
-- ------------------------------------------------------------
SELECT is(
  public.set_inbox_access('c3a01111-0000-0000-0000-000000000001', 'c3a00000-0000-0000-0000-0000000000a2', false, NULL,
    '[{"user_id":"c3a00000-0000-0000-0000-0000000000a3","access":"read"}]'::jsonb)->'changes',
  '[{"user_id":"c3a00000-0000-0000-0000-0000000000a3","from":null,"to":"read"}]'::jsonb,
  'admin sets Kari to can read on support@, and the change is reported for the audit log');
SELECT is(public.inbox_access_level('c3a01111-0000-0000-0000-000000000001', 'c3a00000-0000-0000-0000-0000000000a3'),
  'read', 'Kari: support@ is read');
SELECT is(public.inbox_access_level('c3a01111-0000-0000-0000-000000000001', 'c3a00000-0000-0000-0000-0000000000a5'),
  'send', 'everyone else keeps can send');
SELECT ok(NOT public.inbox_send_allowed('c3a01111-0000-0000-0000-000000000001', 'c3a00000-0000-0000-0000-0000000000a3'),
  'inbox_send_allowed: Kari cannot send from support@');
SELECT is(
  public.credential_inbox_scope('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a3', NULL),
  jsonb_build_object('restricted', true,
    'inbox_ids', jsonb_build_array('c3a01111-0000-0000-0000-000000000001'),
    'send_restricted', true, 'send_inbox_ids', '[]'::jsonb),
  'Kari''s key reads support@ and sends from nothing');
SELECT is(
  public.credential_inbox_scope('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a5', NULL),
  jsonb_build_object('restricted', true, 'inbox_ids', jsonb_build_array(
    'c3a01111-0000-0000-0000-000000000001', 'c3a01111-0000-0000-0000-000000000003')),
  'P''s key: support@ and P''s own mailbox, no send list (nothing read-only)');
SELECT is(
  public.credential_inbox_scope('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a3',
    ARRAY['c3a01111-0000-0000-0000-000000000002'::uuid])->'inbox_ids',
  '[]'::jsonb, 'a key allow-listed to finance@ reaches nothing for Kari (keys narrow, never widen)');

SELECT throws_ok(
  $$SELECT public.set_inbox_access('c3a01111-0000-0000-0000-000000000001', 'c3a00000-0000-0000-0000-0000000000a3', true, 'send', NULL)$$,
  'P0001', 'not_admin', 'a member cannot change who can use a company mailbox');
SELECT throws_ok(
  $$SELECT public.set_inbox_access('c3a01111-0000-0000-0000-000000000003', 'c3a00000-0000-0000-0000-0000000000a2', false, NULL,
      '[{"user_id":"c3a00000-0000-0000-0000-0000000000a2","access":"read"}]'::jsonb)$$,
  'P0001', 'not_found', 'an admin cannot add themselves to someone''s personal mailbox');
SELECT throws_ok(
  $$SELECT public.set_inbox_access('c3a01111-0000-0000-0000-000000000001', 'c3a00000-0000-0000-0000-0000000000a2', false, NULL,
      '[{"user_id":"c3a00000-0000-0000-0000-0000000000a6","access":"read"}]'::jsonb)$$,
  'P0001', 'not_member', 'access only goes to workspace members');

-- ------------------------------------------------------------
-- 4. Chosen people, and admins adding themselves
-- ------------------------------------------------------------
SELECT is(public.inbox_access_level('c3a01111-0000-0000-0000-000000000002', 'c3a00000-0000-0000-0000-0000000000a2'),
  NULL, 'an admin has no access to a chosen-people mailbox until added');
SELECT is(
  (public.set_inbox_access('c3a01111-0000-0000-0000-000000000002', 'c3a00000-0000-0000-0000-0000000000a2', false, NULL,
    '[{"user_id":"c3a00000-0000-0000-0000-0000000000a2","access":"send"}]'::jsonb)->>'self')::boolean,
  true, 'an admin adding themselves is flagged as self in the audit details');
SELECT is(public.inbox_access_level('c3a01111-0000-0000-0000-000000000002', 'c3a00000-0000-0000-0000-0000000000a2'),
  'send', 'the admin can now send from finance@');

-- ------------------------------------------------------------
-- 5. What each person sees (RLS and the directory)
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" TO '{"sub":"c3a00000-0000-0000-0000-0000000000a3","role":"authenticated"}';
SELECT is((SELECT array_agg(email_address ORDER BY email_address) FROM public.inboxes),
  ARRAY['support@acc.invalid'], '[Kari] sees support@ only');
SELECT is((SELECT array_agg(email_address || ':' || my_access ORDER BY email_address)
             FROM public.workspace_inbox_directory('c3a0aaaa-0000-0000-0000-00000000000a')),
  ARRAY['support@acc.invalid:read'], '[Kari] the directory shows support@ at read');
SELECT is((SELECT count(*)::int FROM public.workspace_personal_mailbox_counts('c3a0aaaa-0000-0000-0000-00000000000a')),
  0, '[Kari] no personal mailbox counts about other people');
SELECT is((SELECT count(*)::int FROM public.inbox_access), 1, '[Kari] reads only her own access row');

SET LOCAL "request.jwt.claims" TO '{"sub":"c3a00000-0000-0000-0000-0000000000a2","role":"authenticated"}';
SELECT is((SELECT array_agg(email_address ORDER BY email_address) FROM public.inboxes),
  ARRAY['finance@acc.invalid', 'support@acc.invalid'], '[admin] sees both company mailboxes, no personal one');
SELECT is(
  (SELECT array_agg(email_address || ':' || visibility ORDER BY email_address)
     FROM public.workspace_inbox_directory('c3a0aaaa-0000-0000-0000-00000000000a')),
  ARRAY['finance@acc.invalid:company', 'support@acc.invalid:company'],
  '[admin] the directory never lists anyone''s personal mailbox');
SELECT is(
  (SELECT grants FROM public.workspace_inbox_directory('c3a0aaaa-0000-0000-0000-00000000000a')
    WHERE email_address = 'support@acc.invalid') @> '[{"user_id":"c3a00000-0000-0000-0000-0000000000a3","access":"read"}]'::jsonb,
  true, '[admin] the directory carries support@''s per-person access');
SELECT is(
  (SELECT array_agg(user_id::text || ':' || personal_count ORDER BY user_id)
     FROM public.workspace_personal_mailbox_counts('c3a0aaaa-0000-0000-0000-00000000000a')),
  ARRAY['c3a00000-0000-0000-0000-0000000000a1:1', 'c3a00000-0000-0000-0000-0000000000a5:1'],
  '[admin] personal mailboxes are a count per person');

SET LOCAL "request.jwt.claims" TO '{"sub":"c3a00000-0000-0000-0000-0000000000a1","role":"authenticated"}';
SELECT is(
  (SELECT array_agg(email_address ORDER BY email_address)
     FROM public.workspace_inbox_directory('c3a0aaaa-0000-0000-0000-00000000000a')),
  ARRAY['finance@acc.invalid', 'o@acc.invalid', 'support@acc.invalid'],
  '[owner] company mailboxes and their own personal one, never P''s');
SELECT is((SELECT count(*)::int FROM public.inboxes WHERE id = 'c3a01111-0000-0000-0000-000000000003'),
  0, '[owner] cannot read P''s personal mailbox row');

-- A read-only person cannot cancel a scheduled send.
RESET ROLE;
INSERT INTO public.scheduled_sends (id, workspace_id, inbox_id, payload, payload_encrypted, send_at, status) VALUES
  ('c3a05555-0000-0000-0000-000000000001', 'c3a0aaaa-0000-0000-0000-00000000000a', 'c3a01111-0000-0000-0000-000000000001',
   '{"v":1,"data":"x"}'::jsonb, true, now() + interval '1 day', 'pending');
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" TO '{"sub":"c3a00000-0000-0000-0000-0000000000a3","role":"authenticated"}';
UPDATE public.scheduled_sends SET status = 'cancelled' WHERE id = 'c3a05555-0000-0000-0000-000000000001';
RESET ROLE;
SELECT is((SELECT status FROM public.scheduled_sends WHERE id = 'c3a05555-0000-0000-0000-000000000001'),
  'pending', 'Kari (can read) cannot cancel a scheduled send from support@');

SELECT is(public.inbox_reader_ids('c3a01111-0000-0000-0000-000000000003'),
  ARRAY['c3a00000-0000-0000-0000-0000000000a5'::uuid], 'push: a personal mailbox reaches only its owner');

-- ------------------------------------------------------------
-- 6. Changing the kind
-- ------------------------------------------------------------
SELECT throws_ok(
  $$SELECT public.make_inbox_personal('c3a01111-0000-0000-0000-000000000002', 'c3a00000-0000-0000-0000-0000000000a3', 'c3a00000-0000-0000-0000-0000000000a3')$$,
  'P0001', 'not_admin', 'a member cannot turn a company mailbox into a personal one');
SELECT lives_ok(
  $$SELECT public.make_inbox_personal('c3a01111-0000-0000-0000-000000000002', 'c3a00000-0000-0000-0000-0000000000a2', 'c3a00000-0000-0000-0000-0000000000a3')$$,
  'an admin hands finance@ to Kari as her personal mailbox');
SELECT is(
  (SELECT id::text || '|' || visibility || '|' || owner_user_id::text || '|' || COALESCE(everyone_access, '-')
     FROM public.inboxes WHERE email_address = 'finance@acc.invalid'),
  'c3a01111-0000-0000-0000-000000000002|private|c3a00000-0000-0000-0000-0000000000a3|-',
  'same id, now Kari''s personal mailbox');
SELECT is((SELECT count(*)::int FROM public.inbox_access WHERE inbox_id = 'c3a01111-0000-0000-0000-000000000002'),
  0, 'the per-person rows are gone');
SELECT is(public.inbox_access_level('c3a01111-0000-0000-0000-000000000002', 'c3a00000-0000-0000-0000-0000000000a2'),
  NULL, 'the admin lost access with it');

UPDATE public.inboxes SET visibility = 'company' WHERE id = 'c3a01111-0000-0000-0000-000000000003';
SELECT is((SELECT everyone_access FROM public.inboxes WHERE id = 'c3a01111-0000-0000-0000-000000000003'),
  'send', 'a personal mailbox handed to the company is open to everyone, can send');

-- ------------------------------------------------------------
-- 7. Leaving drops a person's rows
-- ------------------------------------------------------------
DELETE FROM public.workspace_members
 WHERE workspace_id = 'c3a0aaaa-0000-0000-0000-00000000000a' AND user_id = 'c3a00000-0000-0000-0000-0000000000a4';
SELECT is((SELECT count(*)::int FROM public.inbox_access WHERE user_id = 'c3a00000-0000-0000-0000-0000000000a4'),
  0, 'a person who leaves keeps no access rows');

INSERT INTO public.workspace_audit_events (workspace_id, actor_user_id, kind, target)
VALUES ('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a2', 'inbox_access_changed',
        'c3a01111-0000-0000-0000-000000000001');
SELECT pass('inbox_access_changed is an audit kind');
INSERT INTO public.workspace_audit_events (workspace_id, actor_user_id, kind, target)
VALUES ('c3a0aaaa-0000-0000-0000-00000000000a', 'c3a00000-0000-0000-0000-0000000000a1', 'ownership_transferred',
        'c3a00000-0000-0000-0000-0000000000a2');
SELECT pass('ownership_transferred (20261201130000) is still an audit kind');

SELECT * FROM finish();
ROLLBACK;
