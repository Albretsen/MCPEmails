-- ============================================================
-- Invites never fail silently (MCPE-8)
-- ============================================================
-- Covers 20261201160000_invite_delivery_and_tombstones.sql:
--   1. email_status accepts the five outcomes and refuses anything else.
--   2. Cancelling a pending invite leaves a 'revoked' tombstone, deleting an
--      expired one an 'expired' tombstone, re-tokening a 'replaced' one.
--   3. Deleting an accepted invite, or a workspace, leaves none, and never
--      fails the delete.
--   4. Tombstones are invisible to authenticated users.
--   5. expire_workspace_invites() ages out tombstones after 90 days.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(13);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('d8000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'inv-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}')
ON CONFLICT DO NOTHING;

INSERT INTO public.users (id, email, display_name) VALUES
  ('d8000000-0000-0000-0000-0000000000a1', 'inv-owner@rls-test.invalid', 'Owner')
ON CONFLICT DO NOTHING;

DELETE FROM public.workspace_members WHERE user_id = 'd8000000-0000-0000-0000-0000000000a1';
DELETE FROM public.workspaces WHERE owner_id = 'd8000000-0000-0000-0000-0000000000a1';

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('d800aaaa-0000-0000-0000-00000000000a', 'inv-ws-a', 'Team A', 'd8000000-0000-0000-0000-0000000000a1', 'pro'),
  ('d800bbbb-0000-0000-0000-00000000000b', 'inv-ws-b', 'Team B', 'd8000000-0000-0000-0000-0000000000a1', 'pro');

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('d800aaaa-0000-0000-0000-00000000000a', 'd8000000-0000-0000-0000-0000000000a1', 'owner'),
  ('d800bbbb-0000-0000-0000-00000000000b', 'd8000000-0000-0000-0000-0000000000a1', 'owner');

INSERT INTO public.workspace_invites (workspace_id, invited_by, email, role, token_hash, expires_at, accepted_at) VALUES
  ('d800aaaa-0000-0000-0000-00000000000a', 'd8000000-0000-0000-0000-0000000000a1', 'p@x.invalid', 'member', 'hash-pending',  now() + interval '7 days', NULL),
  ('d800aaaa-0000-0000-0000-00000000000a', 'd8000000-0000-0000-0000-0000000000a1', 'e@x.invalid', 'member', 'hash-expired',  now() - interval '2 days', NULL),
  ('d800aaaa-0000-0000-0000-00000000000a', 'd8000000-0000-0000-0000-0000000000a1', 'r@x.invalid', 'member', 'hash-resent',   now() + interval '7 days', NULL),
  ('d800aaaa-0000-0000-0000-00000000000a', 'd8000000-0000-0000-0000-0000000000a1', 'a@x.invalid', 'member', 'hash-accepted', now() + interval '7 days', now()),
  ('d800bbbb-0000-0000-0000-00000000000b', 'd8000000-0000-0000-0000-0000000000a1', 'b@x.invalid', 'member', 'hash-ws-b',     now() + interval '7 days', NULL);

-- ── 1. email_status ─────────────────────────────────────────────────────────
SELECT lives_ok(
  $$UPDATE public.workspace_invites
       SET email_status = 'skipped', email_error = 'not_allowlisted', email_attempted_at = now()
     WHERE token_hash = 'hash-pending'$$,
  'email_status accepts skipped with a short error code');
SELECT throws_ok(
  $$UPDATE public.workspace_invites SET email_status = 'delivered' WHERE token_hash = 'hash-pending'$$,
  '23514', NULL, 'email_status refuses an unknown value');
SELECT throws_ok(
  $$UPDATE public.workspace_invites SET email_error = 'Resend said: domain not verified' WHERE token_hash = 'hash-pending'$$,
  '23514', NULL, 'email_error only takes short codes, never a provider message');

-- ── 2. Tombstones ───────────────────────────────────────────────────────────
DELETE FROM public.workspace_invites WHERE token_hash = 'hash-pending';
SELECT is(
  (SELECT reason FROM public.workspace_invite_tombstones WHERE token_hash = 'hash-pending'),
  'revoked', 'cancelling a pending invite leaves a revoked tombstone');

SELECT public.expire_workspace_invites();
SELECT is(
  (SELECT reason FROM public.workspace_invite_tombstones WHERE token_hash = 'hash-expired'),
  'expired', 'the expiry job leaves an expired tombstone');
SELECT is(
  (SELECT invited_by FROM public.workspace_invite_tombstones WHERE token_hash = 'hash-expired'),
  'd8000000-0000-0000-0000-0000000000a1'::uuid, 'the tombstone keeps who invited');

UPDATE public.workspace_invites SET token_hash = 'hash-resent-2' WHERE token_hash = 'hash-resent';
SELECT is(
  (SELECT reason FROM public.workspace_invite_tombstones WHERE token_hash = 'hash-resent'),
  'replaced', 'a new token leaves a replaced tombstone for the old one');
UPDATE public.workspace_invites SET email_status = 'sent' WHERE token_hash = 'hash-resent-2';
SELECT is(
  (SELECT count(*)::int FROM public.workspace_invite_tombstones WHERE token_hash = 'hash-resent-2'),
  0, 'an update that keeps the token writes no tombstone');

-- ── 3. No tombstone for accepted invites or deleted workspaces ──────────────
DELETE FROM public.workspace_invites WHERE token_hash = 'hash-accepted';
SELECT is(
  (SELECT count(*)::int FROM public.workspace_invite_tombstones WHERE token_hash = 'hash-accepted'),
  0, 'deleting an accepted invite leaves no tombstone');

SELECT lives_ok(
  $$DELETE FROM public.workspaces WHERE id = 'd800bbbb-0000-0000-0000-00000000000b'$$,
  'deleting a workspace with a pending invite still works');
SELECT is(
  (SELECT count(*)::int FROM public.workspace_invite_tombstones WHERE token_hash = 'hash-ws-b'),
  0, 'a workspace delete leaves no tombstone');

-- ── 4. Service role only ────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" TO
  '{"sub":"d8000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT * FROM public.workspace_invite_tombstones$$,
  '42501', NULL, 'authenticated users cannot read tombstones');
RESET ROLE;

-- ── 5. Retention ────────────────────────────────────────────────────────────
UPDATE public.workspace_invite_tombstones SET created_at = now() - interval '91 days' WHERE token_hash = 'hash-pending';
SELECT public.expire_workspace_invites();
SELECT is(
  (SELECT count(*)::int FROM public.workspace_invite_tombstones WHERE token_hash IN ('hash-pending', 'hash-expired')),
  1, 'tombstones older than 90 days are purged, newer ones kept');

SELECT * FROM finish();
ROLLBACK;
