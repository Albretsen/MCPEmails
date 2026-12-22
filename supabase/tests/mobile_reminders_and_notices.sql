-- ============================================================
-- Phone reminders, icon counts and connection notices
-- ============================================================
-- Covers 20261223090000_mobile_reminders_and_notices.sql. The push queue only
-- installs on staging and production, so this test pins the staging origins in
-- Vault and replays the three staging migrations, exactly as recorded, inside
-- its own transaction. Nothing leaves the database: pg_net only sends after a
-- commit, and this rolls back.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(55);

SELECT is(public.enqueue_mobile_notice('connection', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x'),
  false, 'without the push queue a notice is refused quietly');

DELETE FROM vault.secrets WHERE name IN ('app_base_url','functions_base_url','mobile_push_wake_secret','mobile_production_push');
SELECT vault.create_secret('https://staging.mcpemails.com', 'app_base_url');
SELECT vault.create_secret('https://wwsstwvvkjfqmuuasecu.supabase.co/functions/v1', 'functions_base_url');
SELECT vault.create_secret(repeat('a', 64), 'mobile_push_wake_secret');

DO $$
DECLARE v text; s text;
BEGIN
  -- The last one twice: it must be safe to replay.
  FOREACH v IN ARRAY ARRAY['20261217162000','20261218150000','20261223090000','20261223090000'] LOOP
    FOR s IN SELECT unnest(statements) FROM supabase_migrations.schema_migrations WHERE version = v LOOP
      EXECUTE s;
    END LOOP;
  END LOOP;
END $$;
SELECT has_table('mobile_push_private', 'notice', 'the replay installed the queue');

-- ------------------------------------------------------------
-- Access
-- ------------------------------------------------------------
SELECT ok(NOT has_function_privilege(r, f, 'execute'), r || ' cannot call ' || f)
FROM unnest(ARRAY['anon','authenticated']) r,
  unnest(ARRAY['public.enqueue_mobile_notice(text,uuid,uuid,uuid,text)','public.mobile_notice(text,jsonb)','public.mobile_push(text,jsonb)']) f;
SELECT ok(has_function_privilege('service_role', 'public.enqueue_mobile_notice(text,uuid,uuid,uuid,text)', 'execute'), 'the service role can enqueue');
SELECT ok(NOT has_schema_privilege('service_role', 'mobile_push_private', 'usage'), 'the queue itself stays private');
SELECT is((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='mobile_push_private' AND c.relkind='r' AND NOT c.relrowsecurity), 0::bigint, 'RLS is on for every queue table');

-- ------------------------------------------------------------
-- Two people, one shared mailbox. Alice has a current phone, Bob build 11.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data) VALUES
  ('e1000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','phone-alice@rls-test.invalid','x',now(),now(),now(),'{"provider":"email"}','{}'),
  ('e2000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','phone-bob@rls-test.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');
INSERT INTO auth.sessions(id,user_id,created_at,updated_at) VALUES
  ('e1000000-0000-4000-8000-0000000000aa','e1000000-0000-4000-8000-000000000001',now(),now()),
  ('e2000000-0000-4000-8000-0000000000bb','e2000000-0000-4000-8000-000000000002',now(),now());
INSERT INTO public.workspaces (id,slug,display_name,owner_id,plan)
  VALUES ('ea000000-0000-4000-8000-00000000000a','phone-a','Phone A','e1000000-0000-4000-8000-000000000001','pro');
INSERT INTO public.workspace_members (workspace_id,user_id,role) VALUES
  ('ea000000-0000-4000-8000-00000000000a','e1000000-0000-4000-8000-000000000001','owner'),
  ('ea000000-0000-4000-8000-00000000000a','e2000000-0000-4000-8000-000000000002','admin') ON CONFLICT DO NOTHING;
INSERT INTO public.inboxes (id,workspace_id,provider,email_address,status,imap_host,visibility)
  VALUES ('e0000000-0000-4000-8000-0000000000a1','ea000000-0000-4000-8000-00000000000a','imap','a1@phone-test.invalid','active','imap.phone-test.invalid','company');

CREATE TEMP TABLE phone(name text PRIMARY KEY, data jsonb);
INSERT INTO phone VALUES
 ('alice', '{"installation":"e1000000-0000-4000-8000-0000000000d1","user":"e1000000-0000-4000-8000-000000000001","session":"e1000000-0000-4000-8000-0000000000aa","workspace":"ea000000-0000-4000-8000-00000000000a","platform":"ios","fingerprint":"alice-1","ciphertext":"sealed-alice","capabilities":["expiring","connection","badge"]}'),
 ('bob', '{"installation":"e2000000-0000-4000-8000-0000000000d2","user":"e2000000-0000-4000-8000-000000000002","session":"e2000000-0000-4000-8000-0000000000bb","workspace":"ea000000-0000-4000-8000-00000000000a","platform":"android","fingerprint":"bob-1","ciphertext":"sealed-bob"}');
SELECT is(public.mobile_push('register', data), 'true'::jsonb, name || ' registers') FROM phone ORDER BY name;
SELECT is((SELECT capabilities FROM mobile_push_private.device WHERE platform='android'), '{}'::text[], 'build 11 states no capabilities');

CREATE FUNCTION pg_temp.hold(p_id uuid, p_age interval, p_left interval) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.send_approvals(id,workspace_id,inbox_id,operation,status,revision,payload,summary,created_at,expires_at)
  VALUES (p_id,'ea000000-0000-4000-8000-00000000000a','e0000000-0000-4000-8000-0000000000a1','email_send','pending',1,'{}','{}',now()-p_age,now()+p_left) $$;
CREATE FUNCTION pg_temp.reset() RETURNS void LANGUAGE sql AS $$
  DELETE FROM public.send_approvals WHERE workspace_id='ea000000-0000-4000-8000-00000000000a';
  DELETE FROM mobile_push_private.notice; DELETE FROM mobile_push_private.notice_log;
  DELETE FROM mobile_push_private.outbox; DELETE FROM mobile_push_private.quiet $$;
CREATE FUNCTION pg_temp.quiet(p_from interval, p_to interval, p_zone text DEFAULT 'UTC') RETURNS void LANGUAGE sql AS $$
  DELETE FROM mobile_push_private.quiet;
  INSERT INTO mobile_push_private.quiet SELECT 'e1000000-0000-4000-8000-0000000000d1','e0000000-0000-4000-8000-0000000000a1',
    extract(hour from a)*60+extract(minute from a), extract(hour from b)*60+extract(minute from b), p_zone
  FROM (SELECT (now() at time zone 'UTC')+p_from a, (now() at time zone 'UTC')+p_to b) t $$;
CREATE FUNCTION pg_temp.expiring() RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM mobile_push_private.notice WHERE kind='expiring' $$;
CREATE FUNCTION pg_temp.claim() RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.mobile_notice('claim','{"platforms":["ios","android"]}') $$;

-- ------------------------------------------------------------
-- When to remind (no quiet hours for a random mailbox)
-- ------------------------------------------------------------
CREATE FUNCTION pg_temp.at(p_left text, p_zone_from int DEFAULT NULL, p_zone_to int DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE created timestamptz := '2026-12-01 12:00+00';
BEGIN
  DELETE FROM mobile_push_private.quiet;
  IF p_zone_from IS NOT NULL THEN INSERT INTO mobile_push_private.quiet VALUES
    ('e1000000-0000-4000-8000-0000000000d1','e0000000-0000-4000-8000-0000000000a1',p_zone_from,p_zone_to,'Europe/Oslo'); END IF;
  RETURN to_char(mobile_push_private.remind_at('e1000000-0000-4000-8000-0000000000d1','e0000000-0000-4000-8000-0000000000a1',
    created, created+p_left::interval) at time zone 'UTC','DD HH24:MI');
END $$;
SELECT is(pg_temp.at('24 hours'), '02 10:00', '24 hours: two hours before');
SELECT is(pg_temp.at('72 hours'), '03 12:00', '3 days: a day before');
SELECT is(pg_temp.at('336 hours'), '14 12:00', '14 days: a day before');
SELECT is(pg_temp.at('1 hour'), '01 12:45', 'a short window: a quarter of it');
SELECT is(pg_temp.at('10 minutes'), NULL, 'a very short window: none');
-- Oslo is UTC+1 in December. 10:00 UTC is 11:00 there.
SELECT is(pg_temp.at('24 hours', 1320, 690), '02 10:30', 'quiet until 11:30: sent when it ends');
SELECT is(pg_temp.at('24 hours', 1320, 840), '01 20:50', 'quiet past the deadline: sent before it starts');
SELECT is(pg_temp.at('24 hours', 780, 770), NULL, 'quiet right from the start: none');
SELECT is(pg_temp.at('24 hours', 540, 600), '02 10:00', 'quiet hours elsewhere in the day change nothing');

-- ------------------------------------------------------------
-- Reminders
-- ------------------------------------------------------------
SELECT pg_temp.reset();
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000001', '1 minute', '30 minutes');
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000002', '10 hours', '14 hours');
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 0::bigint, 'nothing for a new request or a distant deadline');

SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000003', '22 hours 5 minutes', '1 hour 55 minutes');
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000004', '21 hours 20 minutes', '2 hours 40 minutes');
SELECT mobile_push_private.queue_reminders();
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 1::bigint, 'one push for requests expiring together, also after a second run, none for build 11');
CREATE TEMP TABLE job AS SELECT pg_temp.claim() j;
SELECT is((SELECT jsonb_path_query_array(j,'$.approvals[*].id') FROM job),
  '["ec000000-0000-4000-8000-000000000003","ec000000-0000-4000-8000-000000000004"]'::jsonb, 'grouped, first to expire first');
SELECT is(pg_temp.claim(), NULL, 'a claimed reminder is leased to one worker');
CREATE FUNCTION pg_temp.verify() RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.mobile_notice('verify', j || coalesce(j->'approvals'->0,'{}')) FROM job $$;
SELECT is(pg_temp.verify(), '"sealed-alice"'::jsonb, 'still pending: the token is released');
UPDATE public.send_approvals SET summary='{"subject":"Edited"}' WHERE id='ec000000-0000-4000-8000-000000000003';
SELECT is(pg_temp.verify(), NULL, 'edited after the claim: not sent');
UPDATE job SET j=jsonb_set(j,'{approvals,0,revision}','2');
SELECT is(pg_temp.verify(), '"sealed-alice"'::jsonb, 'the current revision is accepted');
UPDATE public.send_approvals SET status='rejected' WHERE id='ec000000-0000-4000-8000-000000000003';
SELECT is(pg_temp.verify(), NULL, 'decided after the claim: not sent');
DELETE FROM mobile_push_private.notice WHERE kind='badge';
UPDATE mobile_push_private.notice SET due=now();
UPDATE job SET j=pg_temp.claim();
SELECT is((SELECT jsonb_path_query_array(j,'$.approvals[*].id') FROM job),
  '["ec000000-0000-4000-8000-000000000004"]'::jsonb, 'the retry names only what is still pending');
SELECT is(public.mobile_notice('finish', jsonb_build_object('job',j->'job','lease',gen_random_uuid())), 'true'::jsonb, 'an old lease finishes nothing') FROM job;
SELECT is(pg_temp.expiring(), 1::bigint, 'and the job is still there');
SELECT public.mobile_notice('finish', j) FROM job;
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 0::bigint, 'never announced twice');

UPDATE phone SET data=data || '{"installation":"e1000000-0000-4000-8000-0000000000d9","fingerprint":"alice-2"}' WHERE name='alice';
SELECT public.mobile_push('remove', '{"installation":"e1000000-0000-4000-8000-0000000000d1","user":"e1000000-0000-4000-8000-000000000001","session":"e1000000-0000-4000-8000-0000000000aa"}');
SELECT public.mobile_push('register', data) FROM phone WHERE name='alice';
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 0::bigint, 'signing in again does not repeat it');
SELECT public.mobile_push('remove', data) FROM phone WHERE name='alice';
UPDATE phone SET data=data || '{"installation":"e1000000-0000-4000-8000-0000000000d1","fingerprint":"alice-1"}' WHERE name='alice';
SELECT public.mobile_push('register', data) FROM phone WHERE name='alice';

SELECT pg_temp.reset();
SELECT pg_temp.quiet('-1 hour', '30 minutes');
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000005', '22 hours 5 minutes', '1 hour 55 minutes');
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 0::bigint, 'silent during quiet hours');
DELETE FROM mobile_push_private.quiet;
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 1::bigint, 'sent once they are over');
SELECT pg_temp.quiet('-1 minute', '30 minutes');
SELECT is(pg_temp.claim(), NULL, 'quiet hours that began since stop delivery');
DELETE FROM mobile_push_private.quiet;
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 1::bigint, 'and the reminder is planned again, not lost');

-- ------------------------------------------------------------
-- Icon count
-- ------------------------------------------------------------
SELECT pg_temp.reset();
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000006', '1 minute', '1 day');
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000007', '1 minute', '1 day');
SELECT is((SELECT jsonb_object_agg(d->>'platform',d->'badge') FROM (SELECT public.mobile_push('claim','{"platforms":["ios","android"]}') d FROM generate_series(1,2)) c),
  '{"ios":true,"android":false}'::jsonb, 'an approval push says whether the phone shows a count');
UPDATE public.send_approvals SET status='approved' WHERE id='ec000000-0000-4000-8000-000000000006';
UPDATE public.send_approvals SET status='rejected' WHERE id='ec000000-0000-4000-8000-000000000007';
SELECT is((SELECT count(*) FROM mobile_push_private.notice WHERE kind='badge'), 1::bigint, 'two decisions share one silent count push');
UPDATE job SET j=pg_temp.claim();
SELECT is((SELECT j->>'kind' FROM job), 'badge', 'the count is claimed');
SELECT mobile_push_private.sync_badge('ea000000-0000-4000-8000-00000000000a');
SELECT public.mobile_notice('finish', j) FROM job;
SELECT is((SELECT count(*) FROM mobile_push_private.notice WHERE kind='badge' AND due<=now()), 1::bigint, 'a change during delivery sends the count again');

-- ------------------------------------------------------------
-- Connection notices
-- ------------------------------------------------------------
SELECT pg_temp.reset();
CREATE FUNCTION pg_temp.notify(p_user text, p_key text) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.enqueue_mobile_notice('connection', p_user::uuid, 'ea000000-0000-4000-8000-00000000000a','e0000000-0000-4000-8000-0000000000a1',p_key) $$;
SELECT is(pg_temp.notify('e2000000-0000-4000-8000-000000000002','k1'), false, 'build 11 only: refused');
SELECT is((SELECT count(*) FROM mobile_push_private.notice_log), 0::bigint, 'and the key is not used up');
SELECT is(pg_temp.notify('e1000000-0000-4000-8000-000000000001','k1'), true, 'queued');
SELECT is(pg_temp.notify('e1000000-0000-4000-8000-000000000001','k1'), false, 'the same key again: refused');
SELECT throws_ok($$SELECT public.enqueue_mobile_notice('other', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x')$$, '22023', NULL, 'unknown kinds are an error');
SELECT pg_temp.quiet('-1 hour', '30 minutes');
SELECT is(pg_temp.claim(), NULL, 'quiet hours hold a connection notice back');
SELECT ok((SELECT due BETWEEN now()+interval '28 minutes' AND now()+interval '30 minutes' FROM mobile_push_private.notice), 'until they end');
UPDATE phone SET data=data || '{"fingerprint":"alice-3","ciphertext":"sealed-new"}' WHERE name='alice';
SELECT public.mobile_push('register', data) FROM phone WHERE name='alice';
SELECT is((SELECT count(*) FROM mobile_push_private.notice), 1::bigint, 'a new push token keeps the waiting notice');
DELETE FROM mobile_push_private.quiet;
UPDATE mobile_push_private.notice SET due=now();
UPDATE job SET j=pg_temp.claim();
SELECT is(pg_temp.verify(), '"sealed-new"'::jsonb, 'delivered with the new token');
UPDATE auth.sessions SET not_after=now()-interval '1 minute' WHERE user_id='e1000000-0000-4000-8000-000000000001';
SELECT is(pg_temp.verify(), NULL, 'a revoked session gets nothing');
UPDATE auth.sessions SET not_after=NULL WHERE user_id='e1000000-0000-4000-8000-000000000001';
SELECT public.mobile_push('register', data - 'capabilities') FROM phone WHERE name='alice';
SELECT is(pg_temp.verify(), NULL, 'an app downgraded to an older build gets nothing');

SELECT * FROM finish();
ROLLBACK;
