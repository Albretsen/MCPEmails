-- ============================================================
-- Renewing an expired request (20261224140000)
-- ============================================================
-- One new request per expired one, never decided by a no-approval rule, not
-- announced to the phones of the person who asked for it, and allowed for a
-- reviewed schedule. The push queue only installs on staging and production, so
-- its production migrations are replayed here, as in mobile_reminders_and_notices.
-- Nothing leaves the database: pg_net only sends after a commit.
--
-- Run with: supabase test db
-- ============================================================
BEGIN;
SELECT plan(33);

SELECT has_column('public', 'send_approvals', 'renewed_by', 'who renewed it is recorded');
SELECT ok(NOT has_function_privilege(r, 'public.mobile_skip_renewer()', 'execute'), r || ' cannot call the trigger function')
FROM unnest(ARRAY['anon', 'authenticated']) r;

INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data) VALUES
  ('e5000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','renew-alice@rls-test.invalid','x',now(),now(),now(),'{"provider":"email"}','{}'),
  ('e5000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','renew-bob@rls-test.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');
INSERT INTO auth.sessions (id, user_id, created_at, updated_at) VALUES
  ('e5000000-0000-4000-8000-0000000000aa','e5000000-0000-4000-8000-000000000001',now(),now()),
  ('e5000000-0000-4000-8000-0000000000bb','e5000000-0000-4000-8000-000000000002',now(),now());
INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
  VALUES ('e5000000-0000-4000-8000-00000000000a','renew-a','Renew A','e5000000-0000-4000-8000-000000000001','solo');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-000000000001','owner'),
  ('e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-000000000002','admin') ON CONFLICT DO NOTHING;
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, visibility)
  VALUES ('e5000000-0000-4000-8000-0000000000a1','e5000000-0000-4000-8000-00000000000a','imap','a1@renew-test.invalid','active','imap.renew-test.invalid','company');
INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
  VALUES ('e5000000-0000-4000-8000-000000000005','e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-000000000001','Key','mcpe_test','renew-hash','{send:email}');
INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes)
  VALUES ('e5000000-0000-4000-8000-000000000004','e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-0000000000a1',
    'e5000000-0000-4000-8000-000000000005','Invoices','{"subject":"x"}','{"type":"forward","to":["a@renew-test.invalid"]}',60);

CREATE FUNCTION pg_temp.old(n int) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.send_approvals (id, workspace_id, inbox_id, operation, status, payload, summary, created_at, expires_at)
  VALUES (('e5000000-0000-4000-8000-00000000010' || n)::uuid,'e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-0000000000a1',
    'email_send','expired','{}','{}',now()-interval '2 days',now()-interval '1 day') RETURNING id $$;
CREATE FUNCTION pg_temp.renew(n int, p_by uuid) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.send_approvals (workspace_id, inbox_id, operation, status, payload, summary, expires_at, reforward_of, renewed_by)
  VALUES ('e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-0000000000a1','email_send','pending','{}','{}',
    now()+interval '1 day',('e5000000-0000-4000-8000-00000000010' || n)::uuid,p_by) RETURNING id $$;

-- ── Without the push queue, and at most once ────────────────────────────────
SELECT ok(pg_temp.old(1) IS NOT NULL, 'an expired request');
SELECT ok(pg_temp.renew(1,'e5000000-0000-4000-8000-000000000001') IS NOT NULL, 'is renewed where no push queue is installed');
SELECT throws_ok($$SELECT pg_temp.renew(1,'e5000000-0000-4000-8000-000000000002')$$, '23505', NULL, 'and only once, whoever asks');

-- ── The retry key follows the email ─────────────────────────────────────────
CREATE FUNCTION pg_temp.key(n int, p_status text, p_expires timestamptz) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.outbound_idempotency (api_key_id, operation, key_digest, request_digest, status, approval_id, expires_at)
  VALUES ('e5000000-0000-4000-8000-000000000005','email_send','k' || n,'r',p_status,
    CASE WHEN p_status <> 'processing' THEN ('e5000000-0000-4000-8000-00000000010' || n)::uuid END, p_expires) $$;
CREATE FUNCTION pg_temp.points(n int) RETURNS uuid LANGUAGE sql AS $$
  SELECT approval_id FROM public.outbound_idempotency WHERE key_digest = 'k' || n $$;
CREATE TEMP TABLE moved (n int, id uuid);

SELECT ok(pg_temp.old(5) IS NOT NULL AND pg_temp.old(6) IS NOT NULL AND pg_temp.old(7) IS NOT NULL AND pg_temp.old(8) IS NOT NULL, 'more expired requests');
SELECT pg_temp.key(5,'pending_approval',now()-interval '1 day'), pg_temp.key(6,'pending_approval',now()+interval '9 days'),
  pg_temp.key(7,'processing',now()+interval '1 day'), pg_temp.key(8,'failed',now()+interval '1 day') \g /dev/null
INSERT INTO moved SELECT n, pg_temp.renew(n,'e5000000-0000-4000-8000-000000000001') FROM generate_series(5,8) n;
SELECT is(pg_temp.points(5), (SELECT id FROM moved WHERE n=5), 'the key points at the new request');
SELECT is((SELECT expires_at FROM public.outbound_idempotency WHERE key_digest='k5'), now()+interval '1 day', 'and lives as long as it does');
SELECT is((SELECT expires_at FROM public.outbound_idempotency WHERE key_digest='k6'), now()+interval '9 days', 'it is never shortened');
SELECT is(pg_temp.points(7), NULL, 'a key a retry has claimed again is not taken over');
SELECT is(pg_temp.points(8), 'e5000000-0000-4000-8000-000000000108', 'a settled key stays');
-- A retry queued its own request before the renewal.
UPDATE public.outbound_idempotency SET status='pending_approval', approval_id=(SELECT id FROM moved WHERE n=8) WHERE key_digest='k7';
SELECT ok(pg_temp.old(9) IS NOT NULL AND pg_temp.renew(9,'e5000000-0000-4000-8000-000000000001') IS NOT NULL, 'renewing another request');
SELECT is(pg_temp.points(7), (SELECT id FROM moved WHERE n=8), 'leaves a newer request its key');
-- Renewed, expired and renewed again.
UPDATE public.send_approvals SET status='expired', expires_at=now()-interval '1 minute' WHERE id=(SELECT id FROM moved WHERE n=5);
CREATE FUNCTION pg_temp.renew_of(p_of uuid, p_by uuid) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.send_approvals (workspace_id, inbox_id, operation, status, payload, summary, expires_at, reforward_of, renewed_by)
  VALUES ('e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-0000000000a1','email_send','pending','{}','{}',
    now()+interval '1 day',p_of,p_by) RETURNING id $$;
INSERT INTO moved SELECT 50, pg_temp.renew_of(id,'e5000000-0000-4000-8000-000000000001') FROM moved WHERE n=5;
SELECT is(pg_temp.points(5), (SELECT id FROM moved WHERE n=50), 'the key follows every renewal');

-- ── The database has the last word on the deadline ──────────────────────────
SELECT throws_ok($$SELECT pg_temp.renew_of((SELECT id FROM moved WHERE n=50),'e5000000-0000-4000-8000-000000000001')$$,
  'P0001', 'request_not_expired', 'a request that can still be approved is not renewed');
SELECT is((SELECT status FROM public.send_approvals WHERE id=(SELECT id FROM moved WHERE n=50)), 'pending', 'and stays open');
UPDATE public.send_approvals SET expires_at=now()-interval '1 minute' WHERE id=(SELECT id FROM moved WHERE n=50);
INSERT INTO moved SELECT 51, pg_temp.renew_of(id,'e5000000-0000-4000-8000-000000000001') FROM moved WHERE n=50;
SELECT is((SELECT status || ' ' || (decided_at = now()-interval '1 minute') FROM public.send_approvals WHERE id=(SELECT id FROM moved WHERE n=50)),
  'expired true', 'one past its deadline is closed at that deadline');
UPDATE public.send_approvals SET status='approved' WHERE id=(SELECT id FROM moved WHERE n=51);
SELECT throws_ok($$SELECT pg_temp.renew_of((SELECT id FROM moved WHERE n=51),'e5000000-0000-4000-8000-000000000001')$$,
  'P0001', 'request_not_expired', 'an approval that came first wins');
SELECT ok(pg_temp.renew_of((SELECT id FROM moved WHERE n=51), NULL) IS NOT NULL, 'Forward again may replace an approved one that failed');
SELECT ok(NOT has_function_privilege('authenticated', f, 'execute'), 'a browser cannot call ' || f)
FROM unnest(ARRAY['public.close_replaced_approval()','public.move_idempotency_to_replacement()']) f;

-- ── No rule decides it ──────────────────────────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"e5000000-0000-4000-8000-000000000001","role":"authenticated"}', true),
  set_config('request.jwt.claim.sub', 'e5000000-0000-4000-8000-000000000001', true) \g /dev/null
SET LOCAL ROLE authenticated;
SELECT ok(public.no_approval_rule_save('e5000000-0000-4000-8000-00000000000a', NULL, 'Books', '{a@renew-test.invalid}',
  'all_automations', '{}', NULL, 25, 'UTC', true, true) IS NOT NULL, 'a no-approval rule covers this address');
RESET ROLE;
CREATE FUNCTION pg_temp.forward(p_of uuid) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.send_approvals (workspace_id, inbox_id, api_key_id, operation, summary, payload, status, expires_at, triage_rule_id, triage_rule_name, reforward_of)
  VALUES ('e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-0000000000a1','e5000000-0000-4000-8000-000000000005','email_forward',
    '{}','{}','pending',now()+interval '7 days','e5000000-0000-4000-8000-000000000004','Invoices',p_of) RETURNING id $$;
CREATE TEMP TABLE fwd AS SELECT pg_temp.forward(NULL) AS first;
SELECT is(public.no_approval_auto_decide((SELECT first FROM fwd), 1, '{a@renew-test.invalid}', 'verified', now()+interval '1 minute')->>'decided',
  'true', 'it decides a new forward');
CREATE TEMP TABLE again AS SELECT pg_temp.forward(pg_temp.old(2)) AS id;
SELECT is(public.no_approval_auto_decide((SELECT id FROM again), 1, '{a@renew-test.invalid}', 'verified', now()+interval '1 minute')->>'decided',
  'false', 'but never a renewed one');
SELECT is((SELECT status FROM public.send_approvals WHERE id = (SELECT id FROM again)), 'pending', 'which waits for a person');

-- ── A reviewed schedule ─────────────────────────────────────────────────────
CREATE FUNCTION pg_temp.schedule(p_of uuid) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.send_approvals (workspace_id, inbox_id, operation, status, payload, summary, send_at, expires_at, requested_by, hold_reason, reforward_of)
  VALUES ('e5000000-0000-4000-8000-00000000000a','e5000000-0000-4000-8000-0000000000a1','schedule_create','pending','{}','{}',
    now()+interval '2 days',now()+interval '1 day','e5000000-0000-4000-8000-000000000001','schedule_review',p_of) RETURNING id $$;
SELECT throws_ok($$SELECT pg_temp.schedule(NULL)$$, 'P0001', 'Schedule no longer available for review', 'a review still needs its original send');
SELECT ok(pg_temp.schedule(pg_temp.old(3)) IS NOT NULL, 'a renewal of one has none left to close');

-- ── Phones ──────────────────────────────────────────────────────────────────
DELETE FROM vault.secrets WHERE name IN ('app_base_url','functions_base_url','mobile_push_wake_secret','mobile_production_push');
SELECT vault.create_secret('https://mcpemails.com', 'app_base_url'),
  vault.create_secret('https://swvaxorwumispmjaaszb.supabase.co/functions/v1', 'functions_base_url'),
  vault.create_secret('enabled', 'mobile_production_push'),
  vault.create_secret(repeat('a', 64), 'mobile_push_wake_secret') \g /dev/null
DO $$
DECLARE v text; s text;
BEGIN
  FOREACH v IN ARRAY ARRAY['20261217203000','20261218150000','20261223090000','20261224160000'] LOOP
    FOR s IN SELECT unnest(statements) FROM supabase_migrations.schema_migrations WHERE version = v LOOP EXECUTE s; END LOOP;
  END LOOP;
END $$;
SELECT is(public.mobile_push('register', jsonb_build_object('installation', 'e5000000-0000-4000-8000-0000000000d' || n,
  'user', 'e5000000-0000-4000-8000-00000000000' || n, 'session', 'e5000000-0000-4000-8000-0000000000' || CASE n WHEN 1 THEN 'aa' ELSE 'bb' END,
  'workspace', 'e5000000-0000-4000-8000-00000000000a', 'platform', 'ios', 'fingerprint', 'f' || n, 'ciphertext', 'sealed')),
  'true'::jsonb, 'phone ' || n || ' registers') FROM generate_series(1, 2) n;

CREATE FUNCTION pg_temp.told(p_id uuid) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(right(installation::text, 2), ',' ORDER BY installation) FROM mobile_push_private.outbox WHERE approval = p_id $$;
CREATE TEMP TABLE pushed AS SELECT pg_temp.old(4) AS of;
SELECT is(pg_temp.told(pg_temp.renew(4, 'e5000000-0000-4000-8000-000000000001')), 'd2', 'the other reviewer is told, the renewer is not');
SELECT is(pg_temp.told(pg_temp.forward(NULL)), 'd1,d2', 'an ordinary request still reaches both');

DELETE FROM public.users WHERE id = 'e5000000-0000-4000-8000-000000000002';
SELECT ok(EXISTS (SELECT FROM public.send_approvals WHERE reforward_of = (SELECT of FROM pushed)), 'erasing an account keeps the request');

SELECT * FROM finish();
ROLLBACK;
