-- ============================================================
-- Reply collision check: shared mailboxes, recent replies by others, access
-- ============================================================
-- Covers 20261201160000_reply_thread_sends.sql (mcp-server/reply-collision.ts).
--
--   - a company-wide mailbox in a two-member workspace is shared; a private
--     one, or one in a one-member workspace, is not
--   - a reply recorded by one member is reported to another, with their name
--   - the sender's own replies, and replies before p_since, are not
--   - members can neither read the table nor call the functions
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(11);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('c0110000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'collide-a@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('c0110000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'collide-b@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('c0110000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'collide-c@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}')
ON CONFLICT DO NOTHING;

INSERT INTO public.users (id, email, display_name) VALUES
  ('c0110000-0000-0000-0000-0000000000a1', 'collide-a@rls-test.invalid', 'Ola'),
  ('c0110000-0000-0000-0000-0000000000b1', 'collide-b@rls-test.invalid', 'Kari'),
  ('c0110000-0000-0000-0000-0000000000c1', 'collide-c@rls-test.invalid', 'Solo')
ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name;

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('c011aaaa-0000-0000-0000-00000000000a', 'collide-ws-team', 'Team', 'c0110000-0000-0000-0000-0000000000a1', 'pro'),
  ('c011aaaa-0000-0000-0000-00000000000c', 'collide-ws-solo', 'Solo', 'c0110000-0000-0000-0000-0000000000c1', 'pro')
ON CONFLICT DO NOTHING;

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('c011aaaa-0000-0000-0000-00000000000a', 'c0110000-0000-0000-0000-0000000000a1', 'owner'),
  ('c011aaaa-0000-0000-0000-00000000000a', 'c0110000-0000-0000-0000-0000000000b1', 'member'),
  ('c011aaaa-0000-0000-0000-00000000000c', 'c0110000-0000-0000-0000-0000000000c1', 'owner')
ON CONFLICT DO NOTHING;

INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, smtp_host, owner_user_id, visibility) VALUES
  ('c0111111-0000-0000-0000-000000000001', 'c011aaaa-0000-0000-0000-00000000000a',
   'imap', 'support@collide-test.invalid', 'active', 'imap.collide-test.invalid', 'smtp.collide-test.invalid',
   'c0110000-0000-0000-0000-0000000000a1', 'company'),
  ('c0111111-0000-0000-0000-000000000002', 'c011aaaa-0000-0000-0000-00000000000a',
   'imap', 'ola@collide-test.invalid', 'active', 'imap.collide-test.invalid', 'smtp.collide-test.invalid',
   'c0110000-0000-0000-0000-0000000000a1', 'private'),
  ('c0111111-0000-0000-0000-000000000003', 'c011aaaa-0000-0000-0000-00000000000c',
   'imap', 'solo@collide-test.invalid', 'active', 'imap.collide-test.invalid', 'smtp.collide-test.invalid',
   'c0110000-0000-0000-0000-0000000000c1', 'company');

SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reply_thread_sends'::regclass),
  'reply_thread_sends has RLS on');

SELECT is(public.inbox_reply_shared('c0111111-0000-0000-0000-000000000001'), true,
  'a company-wide mailbox in a two-member workspace is shared');
SELECT is(public.inbox_reply_shared('c0111111-0000-0000-0000-000000000002'), false,
  'a private mailbox is not shared');
SELECT is(public.inbox_reply_shared('c0111111-0000-0000-0000-000000000003'), false,
  'a one-member workspace is not shared');

-- Ola replies in the thread.
SELECT public.reply_thread_record(
  'c011aaaa-0000-0000-0000-00000000000a', 'c0111111-0000-0000-0000-000000000001',
  repeat('a', 64), 'c0110000-0000-0000-0000-0000000000a1', NULL);

SELECT is(
  public.reply_thread_recent('c0111111-0000-0000-0000-000000000001', repeat('a', 64), NULL,
    'c0110000-0000-0000-0000-0000000000b1', NULL)->0->>'name',
  'Ola',
  'Kari sees that Ola replied');
SELECT is(
  jsonb_array_length(public.reply_thread_recent('c0111111-0000-0000-0000-000000000001', repeat('a', 64), NULL,
    'c0110000-0000-0000-0000-0000000000a1', NULL)),
  0,
  'Ola is not warned about her own reply');
SELECT is(
  jsonb_array_length(public.reply_thread_recent('c0111111-0000-0000-0000-000000000001', repeat('a', 64),
    now() + interval '1 minute', 'c0110000-0000-0000-0000-0000000000b1', NULL)),
  0,
  'a reply before p_since does not count');
SELECT is(
  jsonb_array_length(public.reply_thread_recent('c0111111-0000-0000-0000-000000000001', repeat('b', 64), NULL,
    'c0110000-0000-0000-0000-0000000000b1', NULL)),
  0,
  'another thread does not count');

-- Older than the 24-hour window: history, not a collision; older than 7 days: pruned.
UPDATE public.reply_thread_sends SET sent_at = now() - interval '2 days'
 WHERE inbox_id = 'c0111111-0000-0000-0000-000000000001';
SELECT is(
  jsonb_array_length(public.reply_thread_recent('c0111111-0000-0000-0000-000000000001', repeat('a', 64), NULL,
    'c0110000-0000-0000-0000-0000000000b1', NULL)),
  0,
  'a reply older than 24 hours does not count');

-- Members: no table, no functions.
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT count(*) FROM public.reply_thread_sends $$, '42501', NULL,
  'members cannot read reply_thread_sends');
SELECT throws_ok($$ SELECT public.inbox_reply_shared('c0111111-0000-0000-0000-000000000001') $$, '42501', NULL,
  'members cannot call inbox_reply_shared');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
