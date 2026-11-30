-- ============================================================
-- Invoice email recipients (20261130180000_invoice_recipients.sql)
-- ============================================================
-- Proves:
--   1. The owner inserts, reads and updates their own row; another user sees
--      nothing and cannot write a row for them.
--   2. The CHECKs refuse more than 3 addresses, upper case, malformed and
--      duplicate addresses.
--   3. invoice_copy_sends is service-role only, and its primary key refuses a
--      second claim for the same invoice.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(13);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('9e000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'invoice-a@rls-test.invalid', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{}'),
  ('9e000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'invoice-b@rls-test.invalid', 'x', now(), now(), now(),
   '{"provider":"email","providers":["email"]}', '{}');

-- ── 1. Owner A ──────────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" TO
  '{"sub":"9e000000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT lives_ok(
  $$INSERT INTO public.billing_invoice_recipients (user_id, emails)
    VALUES ('9e000000-0000-0000-0000-000000000001', ARRAY['books@example.com'])$$,
  '[owner] inserts their own row');
SELECT lives_ok(
  $$UPDATE public.billing_invoice_recipients
       SET emails = ARRAY['books@example.com', 'cfo@example.co.uk']
     WHERE user_id = '9e000000-0000-0000-0000-000000000001'$$,
  '[owner] updates their own row');
SELECT is(
  (SELECT cardinality(emails) FROM public.billing_invoice_recipients
    WHERE user_id = '9e000000-0000-0000-0000-000000000001'),
  2, '[owner] reads their own row');
SELECT throws_ok(
  $$INSERT INTO public.billing_invoice_recipients (user_id, emails)
    VALUES ('9e000000-0000-0000-0000-000000000002', ARRAY['x@example.com'])$$,
  '42501', NULL, '[owner] cannot write a row for another user');

-- ── 2. CHECKs ───────────────────────────────────────────────────────────────
SELECT throws_ok(
  $$UPDATE public.billing_invoice_recipients
       SET emails = ARRAY['a@example.com','b@example.com','c@example.com','d@example.com']
     WHERE user_id = '9e000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'more than 3 addresses is refused');
SELECT throws_ok(
  $$UPDATE public.billing_invoice_recipients SET emails = ARRAY['Books@Example.com']
     WHERE user_id = '9e000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'upper case is refused (the route lower-cases)');
SELECT throws_ok(
  $$UPDATE public.billing_invoice_recipients SET emails = ARRAY['not-an-address']
     WHERE user_id = '9e000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'a malformed address is refused');
SELECT throws_ok(
  $$UPDATE public.billing_invoice_recipients SET emails = ARRAY['a@example.com','a@example.com']
     WHERE user_id = '9e000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'a duplicate address is refused');

-- ── 1b. Owner B sees nothing of A ───────────────────────────────────────────
SET LOCAL "request.jwt.claims" TO
  '{"sub":"9e000000-0000-0000-0000-000000000002","role":"authenticated"}';
SELECT is(
  (SELECT count(*)::int FROM public.billing_invoice_recipients),
  0, '[other user] reads no row of another user');
UPDATE public.billing_invoice_recipients SET emails = '{}'
 WHERE user_id = '9e000000-0000-0000-0000-000000000001';

-- ── 3. invoice_copy_sends ───────────────────────────────────────────────────
SELECT throws_ok(
  $$SELECT * FROM public.invoice_copy_sends$$,
  '42501', NULL, '[authenticated] cannot read invoice_copy_sends');
RESET ROLE;

SELECT is(
  (SELECT cardinality(emails) FROM public.billing_invoice_recipients
    WHERE user_id = '9e000000-0000-0000-0000-000000000001'),
  2, '[other user] an update of another user''s row changed nothing');

SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$INSERT INTO public.invoice_copy_sends (invoice_id, recipient_count) VALUES ('in_pgtap_1', 1)$$,
  '[service] claims an invoice');
SELECT throws_ok(
  $$INSERT INTO public.invoice_copy_sends (invoice_id, recipient_count) VALUES ('in_pgtap_1', 1)$$,
  '23505', NULL, '[service] a second claim for the same invoice is refused');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
