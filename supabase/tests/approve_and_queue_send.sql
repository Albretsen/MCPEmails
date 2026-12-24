-- ============================================================
-- approve_and_queue_send / queued_rule_forwards (20261223120000)
-- ============================================================
-- An approval and its queued send are written together or not at all, for exactly
-- the version, mailbox and workspace named, once. Forwards on their way are counted.
-- Run with: supabase test db
-- ============================================================
BEGIN;
SELECT plan(20);

INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
VALUES ('e2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'queue-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');
INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('ea200000-0000-0000-0000-00000000000a', 'queue-a', 'Queue A', 'e2000000-0000-0000-0000-000000000001', 'solo'),
  ('ea200000-0000-0000-0000-00000000000b', 'queue-b', 'Queue B', 'e2000000-0000-0000-0000-000000000001', 'solo');
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host) VALUES
  ('e0200000-0000-0000-0000-0000000000a1', 'ea200000-0000-0000-0000-00000000000a', 'imap', 'a1@queue-test.invalid', 'active', 'imap.queue-test.invalid');
INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
VALUES ('eb200000-0000-0000-0000-0000000000a1', 'ea200000-0000-0000-0000-00000000000a',
  'e2000000-0000-0000-0000-000000000001', 'Key A', 'mcpe_test', 'queue-hash-a', '{send:email}');
INSERT INTO public.send_approvals (id, workspace_id, inbox_id, api_key_id, operation, payload, summary, status, send_at, expires_at, triage_rule_name)
SELECT ('ec200000-0000-0000-0000-00000000000' || n)::uuid, 'ea200000-0000-0000-0000-00000000000a',
  'e0200000-0000-0000-0000-0000000000a1', 'eb200000-0000-0000-0000-0000000000a1',
  CASE WHEN n IN (4, 5) THEN 'email_forward' ELSE 'email_send' END, '{"v":1,"data":"cipher"}', '{"subject":"Hello"}', 'pending',
  CASE WHEN n = 2 THEN '2099-01-01T00:00:00Z'::timestamptz END,
  CASE WHEN n = 3 THEN now() - interval '1 minute' ELSE now() + interval '1 day' END,
  CASE WHEN n = 4 THEN 'Receipts' END
FROM generate_series(1, 6) n;

CREATE FUNCTION pg_temp.go(n int, revision int DEFAULT 1, workspace uuid DEFAULT 'ea200000-0000-0000-0000-00000000000a',
  inbox uuid DEFAULT NULL, created timestamptz DEFAULT NULL) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.approve_and_queue_send(('ec200000-0000-0000-0000-00000000000' || n)::uuid, workspace, revision,
    'e2000000-0000-0000-0000-000000000001', 'review_page', '2026-12-22T10:00:00.123Z', '2026-12-22T10:00:00.123Z', inbox, created) $$;
CREATE FUNCTION pg_temp.sends(n int) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.scheduled_sends WHERE payload = jsonb_build_object('approval_id', 'ec200000-0000-0000-0000-00000000000' || n) $$;

SELECT is(pg_temp.go(1, 2), false, 'another version is not approved');
SELECT is(pg_temp.go(1, 1, 'ea200000-0000-0000-0000-00000000000b'), false, 'another workspace is not approved');
SELECT is(pg_temp.go(1, 1, inbox => 'e0200000-0000-0000-0000-0000000000a2'), false, 'another mailbox is not approved');
SELECT is(pg_temp.go(1, 1, created => '2020-01-01Z'), false, 'another incarnation is not approved');
SELECT is(pg_temp.go(3), false, 'an expired request is not approved');
SELECT is((SELECT count(*) FROM public.scheduled_sends WHERE workspace_id = 'ea200000-0000-0000-0000-00000000000a'), 0::bigint, 'none of those queued anything');

SELECT is(pg_temp.go(1, 1, 'ea200000-0000-0000-0000-00000000000a', 'e0200000-0000-0000-0000-0000000000a1',
  (SELECT created_at FROM public.send_approvals WHERE id = 'ec200000-0000-0000-0000-000000000001')), true, 'the exact request is approved');
SELECT is((SELECT status || ' ' || decided_via || ' ' || (decided_at = '2026-12-22T10:00:00.123Z') FROM public.send_approvals
  WHERE id = 'ec200000-0000-0000-0000-000000000001'), 'approved review_page true', 'the decision is recorded');
SELECT is((SELECT status || ' ' || payload_encrypted || ' ' || (send_at = '2026-12-22T10:00:00.123Z') FROM public.scheduled_sends
  WHERE payload->>'approval_id' = 'ec200000-0000-0000-0000-000000000001'), 'pending false true', 'its marker is queued for now');
SELECT is(pg_temp.go(1), false, 'a repeat approves nothing');
SELECT is(pg_temp.sends(1), 1::bigint, 'and queues nothing more');
SELECT is(pg_temp.go(2), true, 'a scheduled request is approved');
SELECT is((SELECT send_at FROM public.scheduled_sends WHERE payload->>'approval_id' = 'ec200000-0000-0000-0000-000000000002'),
  '2099-01-01T00:00:00Z'::timestamptz, 'and keeps its own time');

-- The queue refuses the row: the approval must not survive on its own.
CREATE FUNCTION pg_temp.refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'queue down'; END $$;
CREATE TRIGGER zz_refuse BEFORE INSERT ON public.scheduled_sends FOR EACH ROW EXECUTE FUNCTION pg_temp.refuse();
SELECT throws_ok('SELECT pg_temp.go(6)', 'queue down', 'a queue that fails fails the approval');
DROP TRIGGER zz_refuse ON public.scheduled_sends;
SELECT is((SELECT status FROM public.send_approvals WHERE id = 'ec200000-0000-0000-0000-000000000006'), 'pending', 'which still waits');

SELECT ok(pg_temp.go(4) AND pg_temp.go(5), 'a rule forward and an ordinary forward are approved');
SELECT is(public.queued_rule_forwards('ea200000-0000-0000-0000-00000000000a'), 1, 'only the rule forward on its way counts');
UPDATE public.scheduled_sends SET status = 'sent' WHERE payload->>'approval_id' = 'ec200000-0000-0000-0000-000000000004';
SELECT is(public.queued_rule_forwards('ea200000-0000-0000-0000-00000000000a'), 0, 'a sent one is counted by the allowance instead');

SELECT ok(NOT has_function_privilege(r, 'public.approve_and_queue_send(uuid,uuid,integer,uuid,text,timestamptz,timestamptz,uuid,timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege(r, 'public.queued_rule_forwards(uuid)', 'EXECUTE'), r || ' can call neither')
FROM unnest(ARRAY['anon', 'authenticated']) r;

SELECT * FROM finish();
ROLLBACK;
