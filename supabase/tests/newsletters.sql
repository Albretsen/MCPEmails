-- ============================================================
-- Newsletters (20261227100000_newsletters.sql)
-- ============================================================
-- Proves:
--   1. Browser roles reach no newsletter table or function; the service role
--      only reads the switch.
--   2. The switch exists, off, with no platforms.
--   3. The constraints, and what deleting a key, account or workspace removes.
--   4. Expiry, stuck removals, each notice claimed exactly once, state checks
--      claimed once.
--   5. dispatch_newsletters() calls the web app only for work a claim takes, so
--      it cannot call it every minute forever.
--
-- now() is constant inside this transaction, so ages are set relative to it.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(71);

-- ── Fixtures ────────────────────────────────────────────────────────────────
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('e1700000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'nl-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}')
ON CONFLICT DO NOTHING;
INSERT INTO public.users (id, email, display_name) VALUES
  ('e1700000-0000-0000-0000-0000000000a1', 'nl-owner@rls-test.invalid', 'Owner')
ON CONFLICT DO NOTHING;
INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan) VALUES
  ('e170aaaa-0000-0000-0000-00000000000a', 'nl-ws', 'Company', 'e1700000-0000-0000-0000-0000000000a1', 'pro')
ON CONFLICT DO NOTHING;
INSERT INTO public.api_keys (id, workspace_id, name, key_prefix, key_hash) VALUES
  ('e170cccc-0000-0000-0000-00000000000a', 'e170aaaa-0000-0000-0000-00000000000a', 'app', 'nl_test', 'nl-test-hash');
INSERT INTO public.newsletter_connections (id, workspace_id, platform, account_id, account_name, secret) VALUES
  ('e170bbbb-0000-0000-0000-00000000000a', 'e170aaaa-0000-0000-0000-00000000000a', 'practice', 'acc-a', 'A', 'x'),
  ('e170bbbb-0000-0000-0000-00000000000b', 'e170aaaa-0000-0000-0000-00000000000a', 'practice', 'acc-b', 'B', 'x');

CREATE FUNCTION pg_temp.newsletter(p_status text DEFAULT 'draft', p_connection text DEFAULT 'a')
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.newsletters (workspace_id, connection_id, platform_id, status, subject, body,
    list_id, list_name, from_name, from_email, reply_to, platform_hash, send_at, created_by_key)
  VALUES ('e170aaaa-0000-0000-0000-00000000000a',
    ('e170bbbb-0000-0000-0000-00000000000' || p_connection)::uuid, gen_random_uuid()::text, p_status,
    's', 'b', 'l', 'L', 'n', 'n@x.invalid', 'n@x.invalid', 'h', now() + interval '1 day',
    'e170cccc-0000-0000-0000-00000000000a')
  RETURNING id
$$;

CREATE FUNCTION pg_temp.request(
  p_status text DEFAULT 'waiting',
  p_age interval DEFAULT '0',
  p_closes interval DEFAULT '1 day',
  p_asked boolean DEFAULT false,
  p_newsletter uuid DEFAULT NULL,
  p_kind text DEFAULT 'send'
) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.newsletter_requests (workspace_id, connection_id, kind, newsletter_id, status,
    asked_hash, list_id, list_name, send_at, expires_at, payload, created_at, updated_at, asked_notice_at,
    asked_by_key)
  SELECT 'e170aaaa-0000-0000-0000-00000000000a', 'e170bbbb-0000-0000-0000-00000000000a', p_kind, n.id,
    p_status, CASE WHEN p_kind = 'send' THEN 'h' END, 'l', 'L',
    CASE WHEN p_kind = 'send' THEN now() + p_closes END, now() + p_closes,
    CASE WHEN p_kind = 'unsubscribe' THEN 'sealed' END, now() - p_age, now(),
    CASE WHEN p_asked THEN now() - p_age END, 'e170cccc-0000-0000-0000-00000000000a'
  FROM (SELECT CASE WHEN p_kind = 'send'
                    THEN coalesce(p_newsletter, pg_temp.newsletter('waiting')) END AS id) n
  RETURNING id
$$;

CREATE FUNCTION pg_temp.clear() RETURNS void LANGUAGE sql AS $$
  DELETE FROM public.newsletter_requests;
  DELETE FROM public.newsletters;
$$;

-- How many calls to the web app one run of the dispatcher queues.
CREATE FUNCTION pg_temp.dispatched() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v_before integer; v_after integer;
BEGIN
  SELECT count(*) INTO v_before FROM net.http_request_queue WHERE url LIKE '%/api/internal/newsletters/dispatch';
  PERFORM public.dispatch_newsletters();
  SELECT count(*) INTO v_after FROM net.http_request_queue WHERE url LIKE '%/api/internal/newsletters/dispatch';
  RETURN v_after - v_before;
END $$;

DELETE FROM vault.secrets WHERE name IN ('app_base_url', 'dispatch_secret');
DO $$ BEGIN
  PERFORM vault.create_secret('https://app.vault-test.invalid', 'app_base_url');
  PERFORM vault.create_secret('test-secret', 'dispatch_secret');
END $$;

-- ── 1. Who can reach what ───────────────────────────────────────────────────
SELECT is_empty($$
  SELECT r || ' ' || p || ' ' || t
    FROM unnest(ARRAY['anon','authenticated']) r,
         unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p,
         unnest(ARRAY['newsletter_rollout','newsletter_connections','newsletter_access',
           'newsletter_list_consents','newsletters','newsletter_requests','newsletter_practice']) t
   WHERE has_table_privilege(r, 'public.' || t, p)
$$, 'anon and authenticated can neither read nor write any newsletter table');
SELECT is_empty($$
  SELECT relname FROM pg_class
   WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname LIKE 'newsletter%'
     AND NOT relrowsecurity
$$, 'every newsletter table has row level security');
SELECT ok(has_table_privilege('service_role', 'public.newsletter_rollout', 'SELECT'),
  'service_role reads the switch');
SELECT is_empty($$
  SELECT p FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE']) p
   WHERE has_table_privilege('service_role', 'public.newsletter_rollout', p)
$$, 'service_role cannot change the switch');
SELECT is_empty($$
  SELECT r || ' ' || f
    FROM unnest(ARRAY['anon','authenticated']) r,
         unnest(ARRAY['public.expire_newsletter_requests()','public.claim_newsletter_notices(integer)',
           'public.claim_newsletter_checks(integer)','public.dispatch_newsletters()']) f
   WHERE has_function_privilege(r, f, 'EXECUTE')
$$, 'browser roles cannot call the claim, expire or dispatch functions');

SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT * FROM public.newsletter_connections', '42501', NULL,
  'a signed-in browser session is refused the accounts');
SELECT throws_ok('SELECT * FROM public.claim_newsletter_notices(1)', '42501', NULL,
  'a signed-in browser session is refused the claim');
RESET ROLE;

-- ── 2. The switch ───────────────────────────────────────────────────────────
SELECT results_eq(
  $$SELECT enabled, platforms, workspace_ids, blocked_workspace_ids, scheduling, removals, chatgpt
      FROM public.newsletter_rollout$$,
  $$VALUES (false, '{}'::text[], '{}'::uuid[], '{}'::uuid[], false, false, false)$$,
  'one switch row, off, with no platforms');
SELECT throws_ok('INSERT INTO public.newsletter_rollout (id) VALUES (false)', '23514', NULL,
  'there is no second switch row');

-- ── 3. Constraints ──────────────────────────────────────────────────────────
CREATE TEMP TABLE ids AS SELECT pg_temp.newsletter('waiting') AS n;
CREATE TEMP TABLE req AS SELECT pg_temp.request(p_newsletter => (SELECT n FROM ids)) AS r;

SELECT is((SELECT asked FROM public.newsletter_requests WHERE id = (SELECT r FROM req)), '{}'::jsonb,
  'what was asked starts as an empty object');
SELECT throws_ok($$SELECT pg_temp.request(p_newsletter => (SELECT n FROM ids))$$, '23505', NULL,
  'one newsletter has only one open request');
SELECT throws_ok($$SELECT pg_temp.request('unknown', p_newsletter => (SELECT n FROM ids))$$, '23505', NULL,
  'a request with an unknown outcome still counts as open');
SELECT lives_ok($$SELECT pg_temp.request('rejected', p_newsletter => (SELECT n FROM ids))$$,
  'closed requests do not count');
SELECT throws_ok($$UPDATE public.newsletter_requests SET newsletter_id = NULL$$, '23514', NULL,
  'a send request needs a newsletter');
SELECT throws_ok($$UPDATE public.newsletter_requests SET send_at = NULL$$, '23514', NULL,
  'a send request needs a time');
SELECT throws_ok($$UPDATE public.newsletter_requests SET asked_hash = NULL$$, '23514', NULL,
  'a send request needs a fingerprint');
SELECT throws_ok($$UPDATE public.newsletter_requests SET note = repeat('x', 501)$$, '23514', NULL,
  'a note over 500 characters is refused');

SELECT lives_ok($$SELECT pg_temp.newsletter('scheduling')$$,
  'a newsletter can be in "scheduling"');
SELECT results_eq(
  $$SELECT removed, not_found, approved_hash FROM public.newsletter_requests WHERE id = (SELECT r FROM req)$$,
  $$VALUES (0, 0, NULL::text)$$, 'nothing approved and nobody removed to begin with');
SELECT throws_ok($$UPDATE public.newsletter_requests SET removed = -1$$, '23514', NULL,
  'a negative number of removed people is refused');
SELECT throws_ok($$UPDATE public.newsletter_requests SET not_found = -1$$, '23514', NULL,
  'a negative number of people not found is refused');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$UPDATE public.newsletter_requests SET approved_hash = 'h', removed = 1, not_found = 1$$,
  '42501', NULL, 'a signed-in browser session cannot write the approval or the progress');
RESET ROLE;

INSERT INTO public.newsletter_access (connection_id, api_key_id, allowed) VALUES
  ('e170bbbb-0000-0000-0000-00000000000a', 'e170cccc-0000-0000-0000-00000000000a', true),
  ('e170bbbb-0000-0000-0000-00000000000b', 'e170cccc-0000-0000-0000-00000000000a', true);
INSERT INTO public.newsletter_list_consents (connection_id, list_id) VALUES
  ('e170bbbb-0000-0000-0000-00000000000a', 'l'),
  ('e170bbbb-0000-0000-0000-00000000000b', 'l');

-- ── Audit kinds ─────────────────────────────────────────────────────────────
SELECT lives_ok($$
  INSERT INTO public.workspace_audit_events (workspace_id, kind)
  SELECT 'e170aaaa-0000-0000-0000-00000000000a', k FROM unnest(ARRAY[
    'newsletter_connected','newsletter_reconnected','newsletter_disconnected','newsletter_settings_changed',
    'newsletter_access_changed','newsletter_list_confirmed','newsletter_approved','newsletter_rejected',
    'newsletter_time_changed','newsletter_cancelled','newsletter_removal_approved','newsletter_removal_rejected'
  ]) k
$$, 'every new audit kind is accepted');
SELECT lives_ok($$
  INSERT INTO public.workspace_audit_events (workspace_id, kind)
  SELECT 'e170aaaa-0000-0000-0000-00000000000a', k FROM unnest(ARRAY[
    'address_book_connected','address_book_disconnected','approval_decided','approval_window_changed',
    'calendar_approved','calendar_connected','calendar_disconnected','calendar_event_cancelled',
    'calendar_event_created','calendar_event_rescheduled','calendar_event_updated','calendar_permissions_changed',
    'calendar_reconnected','calendar_rejected','calendar_rsvp_saved','contact_approved','contact_created',
    'contact_deleted','contact_rejected','contact_updated','fanout_limit_changed','inbox_access_changed',
    'inbox_made_personal','inbox_visibility_changed','invite_accepted','invite_cancelled','invite_sent',
    'mail_settings_changed','member_left','member_removed','ownership_transferred','recipient_rule_changed',
    'role_changed','slack_approvals_changed'
  ]) k
$$, 'every earlier audit kind is still accepted');
SELECT throws_ok($$
  INSERT INTO public.workspace_audit_events (workspace_id, kind)
  VALUES ('e170aaaa-0000-0000-0000-00000000000a', 'newsletter_sent')
$$, '23514', NULL, 'an unknown audit kind is still refused');

SELECT is((SELECT count(*)::int FROM cron.job WHERE jobname = 'dispatch-newsletters'
  AND active AND schedule = '* * * * *'), 1, 'one active cron job');

-- ── 4. Expiry ───────────────────────────────────────────────────────────────
SELECT pg_temp.clear();
CREATE TEMP TABLE ex AS SELECT
  pg_temp.newsletter('waiting') AS gone, pg_temp.newsletter('scheduled') AS scheduled;
SELECT pg_temp.request('waiting', '1 day', '-1 minute', p_newsletter => (SELECT gone FROM ex));
SELECT pg_temp.request('waiting', '1 day', '-1 minute', p_newsletter => (SELECT scheduled FROM ex));
SELECT pg_temp.request('waiting', '1 day', '-1 minute', p_kind => 'unsubscribe');
CREATE TEMP TABLE open_one AS SELECT pg_temp.request('waiting', '0', '1 hour') AS r;
SELECT pg_temp.request('scheduled', '1 day', '-1 minute');

SELECT is(public.expire_newsletter_requests(), 3, 'only waiting requests past their time are closed');
SELECT is((SELECT count(*)::int FROM public.newsletter_requests WHERE status = 'expired' AND payload IS NULL), 3,
  'closed requests are expired and their payload is emptied');
SELECT results_eq(
  $$SELECT status, send_at IS NULL FROM public.newsletters WHERE id = (SELECT gone FROM ex)$$,
  $$VALUES ('draft'::text, true)$$, 'its newsletter is a draft again');
SELECT results_eq(
  $$SELECT status, send_at IS NULL FROM public.newsletters WHERE id = (SELECT scheduled FROM ex)$$,
  $$VALUES ('scheduled'::text, false)$$, 'a scheduled newsletter is left alone');
SELECT is((SELECT status FROM public.newsletter_requests WHERE id = (SELECT r FROM open_one)), 'waiting',
  'a request still in time stays open');

-- ── Removals whose function was killed ──────────────────────────────────────
SELECT pg_temp.clear();
CREATE TEMP TABLE st AS SELECT
  pg_temp.request('scheduling', p_kind => 'unsubscribe') AS stuck,
  pg_temp.request('scheduling', '1 day', '-1 minute', p_kind => 'unsubscribe') AS overdue,
  pg_temp.request('scheduling', p_kind => 'unsubscribe') AS young,
  pg_temp.request('scheduling') AS send;
UPDATE public.newsletter_requests
   SET decided_by = 'e1700000-0000-0000-0000-0000000000a1', decided_at = now(), removed = 2,
       updated_at = now() - CASE WHEN id = (SELECT young FROM st)
                                 THEN interval '2 minutes' ELSE interval '11 minutes' END;
SELECT public.expire_newsletter_requests();

SELECT results_eq(
  $$SELECT status, payload, decided_by, decided_at, removed
      FROM public.newsletter_requests WHERE id = (SELECT stuck FROM st)$$,
  $$VALUES ('waiting'::text, 'sealed'::text, NULL::uuid, NULL::timestamptz, 2)$$,
  'a stuck removal waits again, undecided, with the people left and the progress');
SELECT results_eq(
  $$SELECT status, payload FROM public.newsletter_requests WHERE id = (SELECT overdue FROM st)$$,
  $$VALUES ('expired'::text, NULL::text)$$,
  'a stuck removal past its time expires with an empty payload');
SELECT set_eq(
  $$SELECT id FROM public.newsletter_requests WHERE status = 'scheduling' AND decided_at IS NOT NULL$$,
  $$SELECT young FROM st UNION ALL SELECT send FROM st$$,
  'a removal two minutes in and a send request are left alone');

-- ── Notices ─────────────────────────────────────────────────────────────────
SELECT pg_temp.clear();
SELECT is(pg_temp.dispatched(), 0, 'nothing due: no call to the web app');

CREATE TEMP TABLE r1 AS SELECT pg_temp.request('waiting', '0', '3 days') AS r;
SELECT is(pg_temp.dispatched(), 1, 'a new request: one call');
SELECT results_eq('SELECT request_id, notice FROM public.claim_newsletter_notices()',
  $$SELECT r, 'asked' FROM r1$$, '"asked" is claimed');
SELECT is_empty('SELECT * FROM public.claim_newsletter_notices()', '"asked" is claimed once');
SELECT is(pg_temp.dispatched(), 0, 'after the claim: no further call');

SELECT pg_temp.clear();
SELECT pg_temp.request('rejected', '0', '1 day');
SELECT pg_temp.request('withdrawn', '0', '1 day');
SELECT pg_temp.request('waiting', '1 minute', '-1 second', p_kind => 'unsubscribe');
SELECT is_empty('SELECT * FROM public.claim_newsletter_notices() WHERE notice = ''asked''',
  'a closed request is never "asked"');

SELECT pg_temp.clear();
SELECT pg_temp.request('waiting', '90 minutes', '30 minutes', true);
SELECT pg_temp.request('waiting', '3 hours', '10 hours', true);
SELECT pg_temp.request('waiting', '1 day', '47 hours', true);
SELECT is_empty('SELECT * FROM public.claim_newsletter_notices()',
  'no reminder for a young request, or one not close to closing');
SELECT is(pg_temp.dispatched(), 0, 'and no call while that reminder is not due');

SELECT pg_temp.clear();
SELECT pg_temp.request('waiting', '2 days', '1 day');
SELECT is_empty('SELECT * FROM public.claim_newsletter_notices()',
  'a request never announced within a day is left to the dashboard');
SELECT is(pg_temp.dispatched(), 0, 'and causes no call');

SELECT pg_temp.clear();
CREATE TEMP TABLE r2 AS SELECT
  pg_temp.request('waiting', '3 hours', '90 minutes', true) AS short,
  pg_temp.request('waiting', '3 days', '23 hours', true) AS long;
SELECT is(pg_temp.dispatched(), 1, 'reminders due: one call');
SELECT set_eq('SELECT request_id, notice FROM public.claim_newsletter_notices()',
  $$SELECT short, 'reminder' FROM r2 UNION ALL SELECT long, 'reminder' FROM r2$$,
  'two hours before closing, or a day for one asked more than two days ahead');
SELECT is_empty('SELECT * FROM public.claim_newsletter_notices()', 'a reminder is claimed once');
SELECT is(pg_temp.dispatched(), 0, 'after the reminders: no further call');

SELECT pg_temp.clear();
CREATE TEMP TABLE r3 AS SELECT
  pg_temp.request('waiting', '1 day', '-1 minute', true) AS expired,
  pg_temp.request('scheduled', '1 hour', '1 day', true) AS scheduled;
SELECT is(pg_temp.dispatched(), 1, 'an expired and a scheduled request: one call');
SELECT set_eq('SELECT request_id, notice FROM public.claim_newsletter_notices()',
  $$SELECT expired, 'expired' FROM r3 UNION ALL SELECT scheduled, 'scheduled' FROM r3$$,
  '"expired" and "scheduled" are claimed');
SELECT is_empty('SELECT * FROM public.claim_newsletter_notices()', '"expired" and "scheduled" come once');
SELECT is(pg_temp.dispatched(), 0, 'after them: no further call');

-- ── Approved, and then not going out ─────────────────────────────────────────
-- The usual case: they were told it was scheduled, and later it was dropped.
SELECT pg_temp.clear();
CREATE TEMP TABLE d AS SELECT pg_temp.request('scheduled', '1 hour', '1 day', true) AS r;
UPDATE public.newsletter_requests SET ended_notice_at = now(), dropped_at = now() - interval '1 minute';
SELECT is(pg_temp.dispatched(), 1, 'something approved was dropped: one call');
SELECT set_eq('SELECT request_id, notice FROM public.claim_newsletter_notices()',
  $$SELECT r, 'dropped' FROM d$$, '"dropped" is claimed');
SELECT is_empty('SELECT * FROM public.claim_newsletter_notices()', '"dropped" is claimed once');
SELECT is(pg_temp.dispatched(), 0, 'after it: no further call');

-- Its "scheduled" notice was never handed out: only "dropped" may go out.
SELECT pg_temp.clear();
CREATE TEMP TABLE d2 AS SELECT pg_temp.request('scheduled', '1 hour', '1 day', true) AS r;
UPDATE public.newsletter_requests SET dropped_at = now() - interval '1 minute';
SELECT set_eq('SELECT request_id, notice FROM public.claim_newsletter_notices()',
  $$SELECT r, 'dropped' FROM d2$$, 'only "dropped" is claimed, not a late "scheduled" as well');
SELECT is(pg_temp.dispatched(), 0, 'and the late "scheduled" causes no call');

SELECT pg_temp.clear();
SELECT pg_temp.request('scheduled', '3 days', '1 day', true);
SELECT pg_temp.request('done', '1 hour', '1 day', true, p_kind => 'unsubscribe');
UPDATE public.newsletter_requests
   SET dropped_at = now() - CASE WHEN kind = 'send' THEN interval '25 hours' ELSE interval '1 minute' END;
SELECT is(pg_temp.dispatched(), 0, 'dropped more than a day ago, or a removal: no call');
SELECT is_empty('SELECT * FROM public.claim_newsletter_notices()', 'and nothing is claimed');

-- ── State checks ────────────────────────────────────────────────────────────
SELECT pg_temp.clear();
CREATE TEMP TABLE c AS SELECT pg_temp.newsletter('scheduled') AS due, pg_temp.newsletter('scheduled') AS later;
UPDATE public.newsletters SET next_check_at = now() - interval '1 minute' WHERE id = (SELECT due FROM c);
UPDATE public.newsletters SET next_check_at = now() + interval '1 hour' WHERE id = (SELECT later FROM c);
SELECT is(pg_temp.dispatched(), 1, 'a check is due: one call');
SELECT results_eq('SELECT newsletter_id FROM public.claim_newsletter_checks()', 'SELECT due FROM c',
  'only what is due is claimed');
SELECT is((SELECT next_check_at FROM public.newsletters WHERE id = (SELECT due FROM c)),
  now() + interval '10 minutes', 'the claim moves the next check ahead');
SELECT is(pg_temp.dispatched(), 0, 'after the claim: no further call');

SELECT pg_temp.clear();
CREATE TEMP TABLE s AS SELECT pg_temp.newsletter('scheduling') AS due;
UPDATE public.newsletters SET next_check_at = now() - interval '1 minute';
SELECT is(pg_temp.dispatched(), 1, 'a newsletter left in "scheduling" is due: one call');
SELECT results_eq('SELECT newsletter_id FROM public.claim_newsletter_checks()', 'SELECT due FROM s',
  'and it is claimed');

-- ── 5. Every combination: once the claims run dry, the dispatcher is quiet ──
SELECT pg_temp.clear();
DO $$
BEGIN
  PERFORM pg_temp.request(s, age, closes, asked, NULL, k)
    FROM unnest(ARRAY['waiting','scheduling','scheduled','expired','rejected','unknown']) s,
         unnest(ARRAY['0','3 hours','23 hours','25 hours','5 days']::interval[]) age,
         unnest(ARRAY['-1 minute','1 minute','90 minutes','3 hours','23 hours','25 hours','5 days']::interval[]) closes,
         unnest(ARRAY[false, true]) asked,
         unnest(ARRAY['send','unsubscribe']) k;
  -- Half of them dropped, at every age.
  UPDATE public.newsletter_requests SET dropped_at = created_at WHERE asked_notice_at IS NOT NULL;
  FOR i IN 1..50 LOOP
    PERFORM * FROM public.claim_newsletter_notices(100);
    EXIT WHEN NOT FOUND;
  END LOOP;
END $$;
SELECT is(pg_temp.dispatched(), 0, 'no state is due for the dispatcher that no claim takes');

-- ── Deleting ────────────────────────────────────────────────────────────────
SELECT pg_temp.clear();
SELECT pg_temp.request();
SELECT pg_temp.newsletter('draft', 'b');
DELETE FROM public.api_keys WHERE id = 'e170cccc-0000-0000-0000-00000000000a';
SELECT is((SELECT count(*)::int FROM public.newsletters WHERE created_by_key IS NULL), 2,
  'deleting an AI app key keeps its newsletters');
SELECT is((SELECT count(*)::int FROM public.newsletter_access), 0, 'and removes its access rows');

INSERT INTO public.api_keys (id, workspace_id, name, key_prefix, key_hash) VALUES
  ('e170cccc-0000-0000-0000-00000000000a', 'e170aaaa-0000-0000-0000-00000000000a', 'app', 'nl_test2', 'nl-test-hash-2');
INSERT INTO public.newsletter_access (connection_id, api_key_id, allowed) VALUES
  ('e170bbbb-0000-0000-0000-00000000000a', 'e170cccc-0000-0000-0000-00000000000a', true),
  ('e170bbbb-0000-0000-0000-00000000000b', 'e170cccc-0000-0000-0000-00000000000a', true);

DELETE FROM public.newsletter_connections WHERE id = 'e170bbbb-0000-0000-0000-00000000000a';
SELECT results_eq($$
  SELECT (SELECT count(*)::int FROM public.newsletters), (SELECT count(*)::int FROM public.newsletter_requests),
         (SELECT count(*)::int FROM public.newsletter_access), (SELECT count(*)::int FROM public.newsletter_list_consents)
$$, 'VALUES (1, 0, 1, 1)',
  'removing an account removes its newsletters, requests, access and consents, and nothing else');

CREATE TEMP TABLE last_one AS SELECT pg_temp.newsletter('waiting', 'b') AS n;
INSERT INTO public.newsletter_requests (workspace_id, connection_id, newsletter_id, asked_hash,
  list_id, list_name, send_at, expires_at)
SELECT 'e170aaaa-0000-0000-0000-00000000000a', 'e170bbbb-0000-0000-0000-00000000000b', n,
  'h', 'l', 'L', now() + interval '1 day', now() + interval '1 day' FROM last_one;
DELETE FROM public.workspaces WHERE id = 'e170aaaa-0000-0000-0000-00000000000a';
SELECT results_eq($$
  SELECT (SELECT count(*)::int FROM public.newsletter_connections), (SELECT count(*)::int FROM public.newsletters),
         (SELECT count(*)::int FROM public.newsletter_requests), (SELECT count(*)::int FROM public.newsletter_access),
         (SELECT count(*)::int FROM public.newsletter_list_consents)
$$, 'VALUES (0, 0, 0, 0, 0)', 'removing a workspace removes everything');

SELECT * FROM finish();
ROLLBACK;
