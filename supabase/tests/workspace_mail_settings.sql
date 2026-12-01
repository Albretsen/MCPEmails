-- ============================================================
-- Workspace AI instructions and company signature
-- (20261201190000_workspace_instructions_and_company_signature.sql)
-- ============================================================
-- Proves:
--   1. Every member of the workspace reads its row; an outsider reads nothing.
--   2. No browser session writes the row, owner included: the owner/admin
--      check and the signature sanitizer live in the service-role route.
--   3. The CHECKs refuse untrimmed or too long instructions.
--   4. A user sets their own signature title and phone, within the limits,
--      and members read inboxes.workspace_instructions_opt_in.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(12);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('c1300000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'wms-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('c1300000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'wms-member@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('c1300000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'wms-outsider@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}')
ON CONFLICT DO NOTHING;

INSERT INTO public.users (id, email, display_name) VALUES
  ('c1300000-0000-0000-0000-0000000000a1', 'wms-owner@rls-test.invalid', 'Owner'),
  ('c1300000-0000-0000-0000-0000000000a2', 'wms-member@rls-test.invalid', 'Member'),
  ('c1300000-0000-0000-0000-0000000000a3', 'wms-outsider@rls-test.invalid', 'Outsider')
ON CONFLICT DO NOTHING;

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('c130aaaa-0000-0000-0000-00000000000a', 'wms-ws', 'Company', 'c1300000-0000-0000-0000-0000000000a1', 'pro')
ON CONFLICT DO NOTHING;

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('c130aaaa-0000-0000-0000-00000000000a', 'c1300000-0000-0000-0000-0000000000a1', 'owner'),
  ('c130aaaa-0000-0000-0000-00000000000a', 'c1300000-0000-0000-0000-0000000000a2', 'member')
ON CONFLICT DO NOTHING;

INSERT INTO public.workspace_mail_settings (workspace_id, ai_instructions, signature_text)
VALUES ('c130aaaa-0000-0000-0000-00000000000a', 'Sign off as the team.', E'{name}\n{title}');

-- ── 3. CHECKs (as the migration owner) ──────────────────────────────────────
SELECT throws_ok(
  $$UPDATE public.workspace_mail_settings SET ai_instructions = ' padded '
     WHERE workspace_id = 'c130aaaa-0000-0000-0000-00000000000a'$$,
  '23514', NULL, 'untrimmed instructions are refused');
SELECT throws_ok(
  $$UPDATE public.workspace_mail_settings SET ai_instructions = repeat('x', 2001)
     WHERE workspace_id = 'c130aaaa-0000-0000-0000-00000000000a'$$,
  '23514', NULL, 'instructions over 2000 characters are refused');

-- ── 1/2. Member ─────────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" TO
  '{"sub":"c1300000-0000-0000-0000-0000000000a2","role":"authenticated"}';

SELECT is(
  (SELECT ai_instructions FROM public.workspace_mail_settings
    WHERE workspace_id = 'c130aaaa-0000-0000-0000-00000000000a'),
  'Sign off as the team.', '[member] reads the workspace instructions');
SELECT throws_ok(
  $$UPDATE public.workspace_mail_settings SET ai_instructions = 'changed'
     WHERE workspace_id = 'c130aaaa-0000-0000-0000-00000000000a'$$,
  '42501', NULL, '[member] cannot update the row');
SELECT lives_ok(
  $$SELECT workspace_instructions_opt_in FROM public.inboxes LIMIT 1$$,
  '[member] may select inboxes.workspace_instructions_opt_in');

-- ── 4. Own title and phone ──────────────────────────────────────────────────
SELECT lives_ok(
  $$UPDATE public.users SET signature_title = 'Support lead', signature_phone = '+47 400 00 000'
     WHERE id = 'c1300000-0000-0000-0000-0000000000a2'$$,
  '[member] sets their own title and phone');
SELECT is(
  (SELECT signature_title FROM public.users WHERE id = 'c1300000-0000-0000-0000-0000000000a2'),
  'Support lead', '[member] reads their own title back');
SELECT throws_ok(
  $$UPDATE public.users SET signature_phone = repeat('1', 41)
     WHERE id = 'c1300000-0000-0000-0000-0000000000a2'$$,
  '23514', NULL, 'a phone over 40 characters is refused');

-- ── 2. Owner cannot write directly either ───────────────────────────────────
SET LOCAL "request.jwt.claims" TO
  '{"sub":"c1300000-0000-0000-0000-0000000000a1","role":"authenticated"}';
SELECT throws_ok(
  $$UPDATE public.workspace_mail_settings SET signature_html = '<img src=x onerror=alert(1)>'
     WHERE workspace_id = 'c130aaaa-0000-0000-0000-00000000000a'$$,
  '42501', NULL, '[owner] cannot update the row directly (sanitizer is server-side)');
SELECT throws_ok(
  $$INSERT INTO public.workspace_mail_settings (workspace_id, ai_instructions)
    VALUES ('c130aaaa-0000-0000-0000-00000000000a', 'x')$$,
  '42501', NULL, '[owner] cannot insert directly');

-- ── 1. Outsider ─────────────────────────────────────────────────────────────
SET LOCAL "request.jwt.claims" TO
  '{"sub":"c1300000-0000-0000-0000-0000000000a3","role":"authenticated"}';
SELECT is(
  (SELECT count(*)::int FROM public.workspace_mail_settings
    WHERE workspace_id = 'c130aaaa-0000-0000-0000-00000000000a'),
  0, '[outsider] reads nothing');

RESET ROLE;
SELECT is(
  (SELECT signature_text FROM public.workspace_mail_settings
    WHERE workspace_id = 'c130aaaa-0000-0000-0000-00000000000a'),
  E'{name}\n{title}', 'the row is unchanged by the refused writes');

SELECT * FROM finish();
ROLLBACK;
