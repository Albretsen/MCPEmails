-- ============================================================
-- Phone notice for a broken inbox (20261223110000_connection_notices.sql)
-- ============================================================
-- What counts as broken, the 2 to 12 hour window, one notice per break,
-- reconnecting in between, who is told, and staying out of the way of the
-- emails and the inbox_broken_alert experiment.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;
SELECT plan(36);

SELECT ok(NOT has_function_privilege('anon', 'public.queue_connection_notices()', 'EXECUTE'), 'anon cannot run the sweep');
SELECT ok(NOT has_function_privilege('authenticated', 'public.queue_connection_notices()', 'EXECUTE'), 'a signed-in user cannot run the sweep');
SELECT ok(NOT has_table_privilege('authenticated', 'public.connection_breaks', 'SELECT'), 'breaks are not readable by users');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.connection_breaks'::regclass), 'RLS on');
SELECT is((SELECT count(*) FROM cron.job WHERE jobname = 'connection-notices'), 1::bigint, 'one scheduled job');

-- Definition of broken
SELECT ok(public.connection_refused('active', 'The mail server refused this mailbox''s password. Reconnect this inbox to restore access. (Checked 2026-12-20T10:00:00.000Z)'), 'refused password');
SELECT ok(public.connection_refused('error', 'Gmail refresh token revoked'), 'refused token');
SELECT ok(NOT public.connection_refused('active', 'timeout'), 'a timeout is not a break');
SELECT ok(NOT public.connection_refused('active', NULL), 'healthy');
SELECT ok(NOT public.connection_refused('error', NULL), 'an error nobody explained is not a break');
SELECT ok(NOT public.connection_refused('pending', 'x'), 'never connected');
SELECT ok(NOT public.connection_refused('error', 'Microsoft accepted the sign-in but refused access to this mailbox. Ask an admin.'), 'a reconnect would not help');

-- Fixtures: a owns a free workspace with member b; c owns a paid one.
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
SELECT ('cb100000-0000-0000-0000-0000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'notice-' || n || '@connection-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'
  FROM unnest(ARRAY['a1', 'b1', 'c1']) n;
INSERT INTO public.users (id, email, display_name)
SELECT ('cb100000-0000-0000-0000-0000000000' || n)::uuid, 'notice-' || n || '@connection-test.invalid', n
  FROM unnest(ARRAY['a1', 'b1', 'c1']) n ON CONFLICT DO NOTHING;
DELETE FROM public.workspaces WHERE owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@connection-test.invalid');
INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('cb10aaaa-0000-0000-0000-00000000000a', 'notice-ws-a', 'Free', 'cb100000-0000-0000-0000-0000000000a1', 'free'),
  ('cb10aaaa-0000-0000-0000-00000000000c', 'notice-ws-c', 'Paid', 'cb100000-0000-0000-0000-0000000000c1', 'personal');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('cb10aaaa-0000-0000-0000-00000000000a', 'cb100000-0000-0000-0000-0000000000a1', 'owner'),
  ('cb10aaaa-0000-0000-0000-00000000000a', 'cb100000-0000-0000-0000-0000000000b1', 'member'),
  ('cb10aaaa-0000-0000-0000-00000000000c', 'cb100000-0000-0000-0000-0000000000c1', 'owner')
ON CONFLICT DO NOTHING;
INSERT INTO public.inboxes (id, workspace_id, owner_user_id, visibility, provider, email_address, status) VALUES
  ('cb1b0000-0000-0000-0000-000000000001', 'cb10aaaa-0000-0000-0000-00000000000a', 'cb100000-0000-0000-0000-0000000000a1', 'private', 'gmail', 'one@connection-test.invalid', 'active'),
  ('cb1b0000-0000-0000-0000-000000000002', 'cb10aaaa-0000-0000-0000-00000000000a', 'cb100000-0000-0000-0000-0000000000b1', 'private', 'gmail', 'two@connection-test.invalid', 'active'),
  ('cb1b0000-0000-0000-0000-000000000003', 'cb10aaaa-0000-0000-0000-00000000000c', 'cb100000-0000-0000-0000-0000000000c1', 'private', 'gmail', 'three@connection-test.invalid', 'active');
UPDATE public.experiments SET status = 'running' WHERE key = 'inbox_broken_alert';

CREATE TEMP TABLE queued (seq serial, kind text, usr uuid, ws uuid, inbox uuid, dedupe text UNIQUE);
CREATE FUNCTION pg_temp.break_inbox(n int, age interval) RETURNS void LANGUAGE plpgsql AS $$
DECLARE box uuid := ('cb1b0000-0000-0000-0000-00000000000' || n)::uuid;
BEGIN
  UPDATE public.inboxes SET status = 'active', last_error = NULL WHERE id = box;
  PERFORM public.queue_connection_notices();
  UPDATE public.inboxes SET status = 'error', last_error = 'token revoked' WHERE id = box;
  PERFORM public.queue_connection_notices();
  UPDATE public.connection_breaks SET started_at = now() - age WHERE inbox_id = box;
END $$;
CREATE FUNCTION pg_temp.told(n int) RETURNS bigint LANGUAGE sql AS
  $$SELECT count(*) FROM queued WHERE inbox = ('cb1b0000-0000-0000-0000-00000000000' || n)::uuid$$;

-- Delivery not installed yet
DROP FUNCTION IF EXISTS public.enqueue_mobile_notice(text, uuid, uuid, uuid, text);
SELECT pg_temp.break_inbox(1, interval '3 hours');
SELECT is(public.queue_connection_notices(), 0, 'without delivery the sweep queues nothing and does not fail');
SELECT is((SELECT notified_at FROM public.connection_breaks WHERE inbox_id = 'cb1b0000-0000-0000-0000-000000000001'), NULL, 'and does not claim a notice');

CREATE FUNCTION public.enqueue_mobile_notice(p_kind text, p_user uuid, p_workspace uuid, p_inbox uuid, p_dedupe text)
RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('test.delivery', true) = 'raise' THEN RAISE EXCEPTION 'down'; END IF;
  IF current_setting('test.delivery', true) = 'no_phone' THEN RETURN false; END IF;
  INSERT INTO pg_temp.queued (kind, usr, ws, inbox, dedupe) VALUES (p_kind, p_user, p_workspace, p_inbox, p_dedupe) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;

-- Window and repeats
SELECT pg_temp.break_inbox(1, interval '1 hour 50 minutes');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(1), 0::bigint, 'nothing before two hours');
UPDATE public.connection_breaks SET started_at = now() - interval '2 hours' WHERE inbox_id = 'cb1b0000-0000-0000-0000-000000000001';
SELECT public.queue_connection_notices();
SELECT is((SELECT (kind, usr, ws)::text FROM queued WHERE inbox = 'cb1b0000-0000-0000-0000-000000000001'),
  '(connection,cb100000-0000-0000-0000-0000000000a1,cb10aaaa-0000-0000-0000-00000000000a)', 'one connection notice to the person who connected it');
UPDATE public.inboxes SET display_name = 'Renamed', last_error = 'token revoked again' WHERE id = 'cb1b0000-0000-0000-0000-000000000001';
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(1), 1::bigint, 'later failures and edits are the same break');
UPDATE public.connection_breaks SET notified_at = NULL WHERE inbox_id = 'cb1b0000-0000-0000-0000-000000000001';
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(1), 1::bigint, 'the key alone also stops a second notice');

-- Reconnect in between, then a new break
UPDATE public.inboxes SET status = 'active', last_error = NULL WHERE id = 'cb1b0000-0000-0000-0000-000000000001';
SELECT public.queue_connection_notices();
SELECT is((SELECT count(*) FROM public.connection_breaks WHERE inbox_id = 'cb1b0000-0000-0000-0000-000000000001'), 0::bigint, 'a working inbox has no break');
SELECT pg_temp.break_inbox(1, interval '3 hours');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(1), 2::bigint, 'a new break gets its own notice');
SELECT pg_temp.break_inbox(2, interval '1 hour');
UPDATE public.inboxes SET status = 'active', last_error = NULL WHERE id = 'cb1b0000-0000-0000-0000-000000000002';
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(2), 0::bigint, 'reconnected before two hours: never told');

SELECT pg_temp.break_inbox(2, interval '12 hours');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(2), 0::bigint, 'nothing after twelve hours');

-- Undelivered
SET LOCAL test.delivery = 'no_phone';
SELECT pg_temp.break_inbox(2, interval '3 hours');
SELECT public.queue_connection_notices();
SELECT is((SELECT notified_at FROM public.connection_breaks WHERE inbox_id = 'cb1b0000-0000-0000-0000-000000000002'), NULL, 'no phone: not recorded as told');
SET LOCAL test.delivery = 'raise';
SELECT is(public.queue_connection_notices(), 0, 'a delivery error does not fail the sweep');
SET LOCAL test.delivery = '';
SELECT public.queue_connection_notices();
SELECT is((SELECT usr FROM queued WHERE inbox = 'cb1b0000-0000-0000-0000-000000000002'), 'cb100000-0000-0000-0000-0000000000b1'::uuid, 'asked again, and a private inbox tells its own member');

-- A company inbox its connector cannot manage goes to the workspace owner
UPDATE public.inboxes SET visibility = 'company' WHERE id = 'cb1b0000-0000-0000-0000-000000000002';
SELECT pg_temp.break_inbox(2, interval '3 hours 5 minutes');
SELECT public.queue_connection_notices();
SELECT is((SELECT usr FROM queued WHERE inbox = 'cb1b0000-0000-0000-0000-000000000002' ORDER BY seq DESC LIMIT 1), 'cb100000-0000-0000-0000-0000000000a1'::uuid, 'company inbox: workspace owner');

-- Automation email
INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_hash, key_prefix, scopes) VALUES
  ('cb1c0000-0000-0000-0000-000000000001', 'cb10aaaa-0000-0000-0000-00000000000a', 'cb100000-0000-0000-0000-0000000000a1', 'k', 'connection-test-hash', 'mcp_test', ARRAY['email:read']);
INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, enabled, filter, action, interval_minutes) VALUES
  ('cb1d0000-0000-0000-0000-000000000001', 'cb10aaaa-0000-0000-0000-00000000000a', 'cb1b0000-0000-0000-0000-000000000001', 'cb1c0000-0000-0000-0000-000000000001', 'Hourly', true, '{"from":"a@example.org"}', '{"type":"mark_read"}', 60);
DELETE FROM queued;
SELECT pg_temp.break_inbox(1, interval '4 hours');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(1), 0::bigint, 'an automation about to stop has its own email');
UPDATE public.triage_rules SET enabled = false, disabled_reason = 'Automatically disabled after 5 consecutive failed runs. Last error: inbox_unavailable.' WHERE id = 'cb1d0000-0000-0000-0000-000000000001';
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(1), 0::bigint, 'so does one that just stopped');
UPDATE public.triage_rules SET enabled = true, disabled_reason = NULL, interval_minutes = 1440 WHERE id = 'cb1d0000-0000-0000-0000-000000000001';
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(1), 1::bigint, 'a daily automation stops days later: the notice goes out');

-- Experiment
SELECT pg_temp.break_inbox(3, interval '3 hours');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(3), 0::bigint, 'a paid workspace is in the experiment: no notice in either arm');
INSERT INTO public.experiment_assignments (experiment_key, subject_id, variant_id) VALUES ('inbox_broken_alert', 'cb10aaaa00000000000000000000000a', 'holdout');
DELETE FROM queued;
SELECT pg_temp.break_inbox(1, interval '5 hours');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(1), 0::bigint, 'an assigned workspace stays out after a downgrade');
UPDATE public.experiments SET status = 'draft' WHERE key = 'inbox_broken_alert';
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(3), 0::bigint, 'only a concluded experiment opens paid workspaces');
UPDATE public.experiments SET status = 'concluded', winner_variant_id = 'alert' WHERE key = 'inbox_broken_alert';

-- After it: notice first, emails later, never both at once
INSERT INTO public.inbox_alert_sends (inbox_id, workspace_id, break_started_at, phase, arm, status, provider)
VALUES ('cb1b0000-0000-0000-0000-000000000003', 'cb10aaaa-0000-0000-0000-00000000000c', now() - interval '1 day', 1, 'alert', 'sent', 'gmail');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(3), 0::bigint, 'an alert email is already on record');
DELETE FROM public.inbox_alert_sends WHERE inbox_id = 'cb1b0000-0000-0000-0000-000000000003';
INSERT INTO public.activity_log (workspace_id, inbox_id, tool_name, status, error_code, created_at)
VALUES ('cb10aaaa-0000-0000-0000-00000000000c', 'cb1b0000-0000-0000-0000-000000000003', 'email_read', 'error', 'auth_failed', now() - interval '20 hours');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(3), 0::bigint, 'the email clock started long before ours: the email goes alone');
INSERT INTO public.activity_log (workspace_id, inbox_id, tool_name, status, created_at)
VALUES ('cb10aaaa-0000-0000-0000-00000000000c', 'cb1b0000-0000-0000-0000-000000000003', 'email_read', 'success', now() - interval '6 hours');
SELECT public.queue_connection_notices();
SELECT is(pg_temp.told(3), 1::bigint, 'otherwise a paid workspace is told on the phone first');
SELECT is((SELECT count(*) FROM public.inbox_alert_sends WHERE inbox_id = 'cb1b0000-0000-0000-0000-000000000003'), 0::bigint, 'and the email ledger is untouched');

SELECT * FROM finish();
ROLLBACK;
