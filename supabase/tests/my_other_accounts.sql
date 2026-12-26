-- ============================================================
-- public.my_other_accounts() (migration 20261226210000_other_accounts_indexed)
-- ============================================================
--   * 'identity': same verified address, by login or by identity, any case;
--   * an unverified identity proves nothing;
--   * 'mailbox': the other account signs in with a mailbox the caller owns;
--   * a colleague in the caller's workspace is never named;
--   * anon cannot call it.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(6);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
SELECT ('a9200000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', mail, '', now(), now(), now(), '{}', '{}'
FROM (VALUES (1, 'me@oa.invalid'), (2, 'second@oa.invalid'), (3, 'box@oa.invalid'),
             (4, 'unverified@oa.invalid'), (5, 'colleague@oa.invalid')) AS v(n, mail);

-- 2 holds my address as a verified identity (mixed case), 4 only claims it.
INSERT INTO auth.identities (id, provider_id, user_id, provider, identity_data, created_at, updated_at)
VALUES
  (gen_random_uuid(), 'oa-2', 'a9200000-0000-0000-0000-000000000002', 'google',
   '{"sub":"oa-2","email":"Me@OA.invalid","email_verified":true}', now(), now()),
  (gen_random_uuid(), 'oa-4', 'a9200000-0000-0000-0000-000000000004', 'github',
   '{"sub":"oa-4","email":"me@oa.invalid","email_verified":false}', now(), now());

SET LOCAL "request.jwt.claims" TO '{"sub":"a9200000-0000-0000-0000-000000000001","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT results_eq(
  $$ SELECT match, masked_email FROM public.my_other_accounts() $$,
  $$ VALUES ('identity'::text, public.mask_email_address('second@oa.invalid')) $$,
  'a verified identity with my address, whatever its case; an unverified one is ignored'
);
RESET ROLE;

INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, owner_user_id)
SELECT 'a9200000-0000-0000-0000-0000000000b1', w.id, 'imap', 'Box@oa.invalid', 'active', w.owner_id
FROM public.workspaces w WHERE w.owner_id = 'a9200000-0000-0000-0000-000000000001' LIMIT 1;
SET LOCAL ROLE authenticated;
SELECT results_eq(
  $$ SELECT match FROM public.my_other_accounts() ORDER BY match $$,
  $$ VALUES ('identity'::text), ('mailbox'::text) $$,
  'an account that signs in with a mailbox I own'
);
RESET ROLE;

INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT w.id, 'a9200000-0000-0000-0000-000000000002', 'member'
FROM public.workspaces w WHERE w.owner_id = 'a9200000-0000-0000-0000-000000000001' LIMIT 1;
SET LOCAL ROLE authenticated;
SELECT results_eq(
  $$ SELECT match FROM public.my_other_accounts() $$,
  $$ VALUES ('mailbox'::text) $$,
  'a colleague in my workspace is not my second account'
);
SET LOCAL "request.jwt.claims" TO '{"sub":"a9200000-0000-0000-0000-000000000005","role":"authenticated"}';
SELECT is_empty($$ SELECT * FROM public.my_other_accounts() $$, 'nothing for an unrelated account');
RESET ROLE;

SELECT has_index('public', 'inboxes', 'idx_inboxes_live_lower_email', 'live addresses are indexed lower-cased');

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT * FROM public.my_other_accounts() $$, '42501', NULL, 'anon cannot call it');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
