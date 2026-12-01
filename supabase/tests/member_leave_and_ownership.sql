-- ============================================================
-- Leaving a workspace and handing over ownership (MCPE-6)
-- ============================================================
-- Covers 20261201130000_member_leave_and_ownership_transfer.sql:
--   * a leaver's private mailboxes move to a workspace they own, same ids,
--     with their reminders, scheduled sends and activity;
--   * a workspace is created for a leaver who owns none;
--   * a private mailbox whose address they already have is disconnected;
--   * company mailboxes stay and go to the workspace owner;
--   * keys limited to a moved mailbox lose it, and a key left with none is revoked;
--   * the owner cannot be moved out; transfer swaps owner and admin roles;
--   * the owner guard still refuses a plain owner change.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(24);

-- O = owner, L = leaver with their own workspace, K = leaver with none, V = viewer.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('c6000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'lv-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('c6000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'lv-leaver@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('c6000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'lv-kari@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('c6000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'lv-viewer@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}')
ON CONFLICT DO NOTHING;

INSERT INTO public.users (id, email, display_name) VALUES
  ('c6000000-0000-0000-0000-0000000000a1', 'lv-owner@rls-test.invalid', 'Owner'),
  ('c6000000-0000-0000-0000-0000000000a2', 'lv-leaver@rls-test.invalid', 'Leaver'),
  ('c6000000-0000-0000-0000-0000000000a3', 'lv-kari@rls-test.invalid', 'Kari Test'),
  ('c6000000-0000-0000-0000-0000000000a4', 'lv-viewer@rls-test.invalid', 'Viewer')
ON CONFLICT DO NOTHING;

-- Signup may already have made default workspaces for these users; remove them
-- so the fixtures below are the only ones.
DELETE FROM public.workspace_members WHERE user_id IN (
  'c6000000-0000-0000-0000-0000000000a1', 'c6000000-0000-0000-0000-0000000000a2',
  'c6000000-0000-0000-0000-0000000000a3', 'c6000000-0000-0000-0000-0000000000a4');
DELETE FROM public.workspaces WHERE owner_id IN (
  'c6000000-0000-0000-0000-0000000000a1', 'c6000000-0000-0000-0000-0000000000a2',
  'c6000000-0000-0000-0000-0000000000a3', 'c6000000-0000-0000-0000-0000000000a4');

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('c600aaaa-0000-0000-0000-00000000000a', 'lv-ws-company', 'Company', 'c6000000-0000-0000-0000-0000000000a1', 'pro'),
  ('c600bbbb-0000-0000-0000-00000000000b', 'lv-ws-leaver', 'Leaver own', 'c6000000-0000-0000-0000-0000000000a2', 'free');

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a1', 'owner'),
  ('c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a2', 'member'),
  ('c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a3', 'admin'),
  ('c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a4', 'viewer'),
  ('c600bbbb-0000-0000-0000-00000000000b', 'c6000000-0000-0000-0000-0000000000a2', 'owner');

-- I1 L private, I2 L private but L already has that address at home,
-- I3 L company-wide, I4 K private, H1 L's home copy of I2's address.
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, owner_user_id, visibility) VALUES
  ('c6001111-0000-0000-0000-000000000001', 'c600aaaa-0000-0000-0000-00000000000a', 'imap', 'l@lv.invalid', 'active',
   'c6000000-0000-0000-0000-0000000000a2', 'private'),
  ('c6001111-0000-0000-0000-000000000002', 'c600aaaa-0000-0000-0000-00000000000a', 'imap', 'dup@lv.invalid', 'active',
   'c6000000-0000-0000-0000-0000000000a2', 'private'),
  ('c6001111-0000-0000-0000-000000000003', 'c600aaaa-0000-0000-0000-00000000000a', 'imap', 'shop@lv.invalid', 'active',
   'c6000000-0000-0000-0000-0000000000a2', 'company'),
  ('c6001111-0000-0000-0000-000000000004', 'c600aaaa-0000-0000-0000-00000000000a', 'imap', 'kari@lv.invalid', 'active',
   'c6000000-0000-0000-0000-0000000000a3', 'private'),
  ('c6002222-0000-0000-0000-000000000001', 'c600bbbb-0000-0000-0000-00000000000b', 'imap', 'dup@lv.invalid', 'active',
   'c6000000-0000-0000-0000-0000000000a2', 'private');

INSERT INTO public.reminders (workspace_id, inbox_id, kind, status, condition, due_at, next_check_at, message_digest, message_ref, folder)
VALUES ('c600aaaa-0000-0000-0000-00000000000a', 'c6001111-0000-0000-0000-000000000001', 'snooze', 'pending', 'always',
        now() + interval '1 day', now() + interval '1 day', md5('lv'), '{"v":1,"data":"x"}'::jsonb, 'Snoozed');
INSERT INTO public.scheduled_sends (workspace_id, inbox_id, payload, payload_encrypted, send_at, status)
VALUES ('c600aaaa-0000-0000-0000-00000000000a', 'c6001111-0000-0000-0000-000000000001', '{"v":1,"data":"x"}'::jsonb, true,
        now() + interval '1 day', 'pending');
INSERT INTO public.activity_log (workspace_id, inbox_id, tool_name, status)
VALUES ('c600aaaa-0000-0000-0000-00000000000a', 'c6001111-0000-0000-0000-000000000001', 'email_read', 'success');

-- Keys in the company workspace: one only for I1 (owner's), one for I1 + I3.
INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_hash, key_prefix, scopes, inbox_ids) VALUES
  ('c6003333-0000-0000-0000-000000000001', 'c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a1',
   'only-l', 'lv-hash-1', 'mcp_lv1', ARRAY['read:email'], ARRAY['c6001111-0000-0000-0000-000000000001'::uuid]),
  ('c6003333-0000-0000-0000-000000000002', 'c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a1',
   'l-and-shop', 'lv-hash-2', 'mcp_lv2', ARRAY['read:email'],
   ARRAY['c6001111-0000-0000-0000-000000000001'::uuid, 'c6001111-0000-0000-0000-000000000003'::uuid]);

-- ------------------------------------------------------------
-- 1. Owner guard still holds without the hand-over flag
-- ------------------------------------------------------------
UPDATE public.inboxes SET owner_user_id = 'c6000000-0000-0000-0000-0000000000a1'
 WHERE id = 'c6001111-0000-0000-0000-000000000003';
SELECT is((SELECT owner_user_id FROM public.inboxes WHERE id = 'c6001111-0000-0000-0000-000000000003'),
          'c6000000-0000-0000-0000-0000000000a2'::uuid, 'a plain owner change is still refused');

-- ------------------------------------------------------------
-- 2. The owner cannot be moved out
-- ------------------------------------------------------------
SELECT throws_ok(
  $$ SELECT public.move_member_mailboxes_on_leave('c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a1') $$,
  'P0001', 'owner_cannot_leave', 'the owner must transfer first');

-- ------------------------------------------------------------
-- 3. L leaves (owns another workspace)
-- ------------------------------------------------------------
CREATE TEMP TABLE r1 AS
SELECT public.move_member_mailboxes_on_leave('c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a2') AS r;

SELECT is((SELECT r->>'target_workspace_id' FROM r1), 'c600bbbb-0000-0000-0000-00000000000b', 'moves to the workspace L owns');
SELECT is((SELECT (r->>'target_created')::boolean FROM r1), false, 'no new workspace when L has one');
SELECT is((SELECT workspace_id FROM public.inboxes WHERE id = 'c6001111-0000-0000-0000-000000000001'),
          'c600bbbb-0000-0000-0000-00000000000b'::uuid, 'private mailbox moved with the same id');
SELECT is((SELECT owner_user_id FROM public.inboxes WHERE id = 'c6001111-0000-0000-0000-000000000001'),
          'c6000000-0000-0000-0000-0000000000a2'::uuid, 'moved mailbox keeps its owner');
SELECT is((SELECT workspace_id FROM public.reminders WHERE inbox_id = 'c6001111-0000-0000-0000-000000000001'),
          'c600bbbb-0000-0000-0000-00000000000b'::uuid, 'reminders follow the mailbox');
SELECT is((SELECT workspace_id FROM public.scheduled_sends WHERE inbox_id = 'c6001111-0000-0000-0000-000000000001'),
          'c600bbbb-0000-0000-0000-00000000000b'::uuid, 'scheduled sends follow the mailbox');
SELECT is((SELECT workspace_id FROM public.activity_log WHERE inbox_id = 'c6001111-0000-0000-0000-000000000001' LIMIT 1),
          'c600bbbb-0000-0000-0000-00000000000b'::uuid, 'activity follows the mailbox');
SELECT isnt((SELECT deleted_at FROM public.inboxes WHERE id = 'c6001111-0000-0000-0000-000000000002'), NULL,
            'a copy of an address L already has is disconnected');
SELECT is((SELECT workspace_id FROM public.inboxes WHERE id = 'c6001111-0000-0000-0000-000000000002'),
          'c600aaaa-0000-0000-0000-00000000000a'::uuid, 'the disconnected copy is not moved');
SELECT is((SELECT workspace_id FROM public.inboxes WHERE id = 'c6001111-0000-0000-0000-000000000003'),
          'c600aaaa-0000-0000-0000-00000000000a'::uuid, 'company mailbox stays in the workspace');
SELECT is((SELECT owner_user_id FROM public.inboxes WHERE id = 'c6001111-0000-0000-0000-000000000003'),
          'c6000000-0000-0000-0000-0000000000a1'::uuid, 'company mailbox goes to the workspace owner');
SELECT is((SELECT (r->>'company_inboxes_handed_over')::int FROM r1), 1, 'one company mailbox handed over');
SELECT isnt((SELECT deleted_at FROM public.api_keys WHERE id = 'c6003333-0000-0000-0000-000000000001'), NULL,
            'a key limited to only the moved mailbox is revoked');
SELECT is((SELECT inbox_ids FROM public.api_keys WHERE id = 'c6003333-0000-0000-0000-000000000002'),
          ARRAY['c6001111-0000-0000-0000-000000000003'::uuid], 'a key keeps its other mailboxes');
SELECT is((SELECT deleted_at FROM public.api_keys WHERE id = 'c6003333-0000-0000-0000-000000000002'), NULL,
          'and stays live');

-- ------------------------------------------------------------
-- 4. K leaves (owns no other workspace)
-- ------------------------------------------------------------
CREATE TEMP TABLE r2 AS
SELECT public.move_member_mailboxes_on_leave('c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a3') AS r;
SELECT is((SELECT (r->>'target_created')::boolean FROM r2), true, 'a workspace is created for K');
SELECT is((SELECT owner_id FROM public.workspaces WHERE id = (SELECT (r->>'target_workspace_id')::uuid FROM r2)),
          'c6000000-0000-0000-0000-0000000000a3'::uuid, 'K owns it');
SELECT is((SELECT role FROM public.workspace_members
            WHERE workspace_id = (SELECT (r->>'target_workspace_id')::uuid FROM r2)
              AND user_id = 'c6000000-0000-0000-0000-0000000000a3'), 'owner', 'K is its owner member');
SELECT is((SELECT workspace_id FROM public.inboxes WHERE id = 'c6001111-0000-0000-0000-000000000004'),
          (SELECT (r->>'target_workspace_id')::uuid FROM r2), 'K''s mailbox moved there');

-- ------------------------------------------------------------
-- 5. Ownership transfer
-- ------------------------------------------------------------
-- The Viewer role is retired (20261201170000): V joined as a viewer and is a
-- member now, with read access on the company mailboxes.
SELECT is((SELECT role FROM public.workspace_members WHERE workspace_id = 'c600aaaa-0000-0000-0000-00000000000a'
            AND user_id = 'c6000000-0000-0000-0000-0000000000a4'), 'member', 'a viewer joins as a member');

SELECT public.transfer_workspace_ownership('c600aaaa-0000-0000-0000-00000000000a', 'c6000000-0000-0000-0000-0000000000a2');
SELECT is((SELECT owner_id FROM public.workspaces WHERE id = 'c600aaaa-0000-0000-0000-00000000000a'),
          'c6000000-0000-0000-0000-0000000000a2'::uuid, 'owner_id moves to the new owner');
SELECT is((SELECT role FROM public.workspace_members WHERE workspace_id = 'c600aaaa-0000-0000-0000-00000000000a'
            AND user_id = 'c6000000-0000-0000-0000-0000000000a1'), 'admin', 'the old owner becomes an admin');

SELECT * FROM finish();
ROLLBACK;
