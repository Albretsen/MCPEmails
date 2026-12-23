-- ============================================================
-- Phone reminders, icon counts and connection notices
-- ============================================================
-- Covers 20261223090000_mobile_reminders_and_notices.sql, and where it meets
-- 20261223110000_connection_notices.sql. The push queue only
-- installs on staging and production, so this test pins the production origins
-- in Vault and replays the three production migrations, exactly as recorded, inside
-- its own transaction. Nothing leaves the database: pg_net only sends after a
-- commit, and this rolls back.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(92);

SELECT is(public.enqueue_mobile_notice('connection', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'x'),
  false, 'without the push queue a notice is refused quietly');

DELETE FROM vault.secrets WHERE name IN ('app_base_url','functions_base_url','mobile_push_wake_secret','mobile_production_push');
SELECT vault.create_secret('https://mcpemails.com', 'app_base_url');
SELECT vault.create_secret('https://swvaxorwumispmjaaszb.supabase.co/functions/v1', 'functions_base_url');
SELECT vault.create_secret('enabled', 'mobile_production_push');
SELECT vault.create_secret(repeat('a', 64), 'mobile_push_wake_secret');

DO $$
DECLARE v text; s text;
BEGIN
  -- The last one twice: it must be safe to replay.
  FOREACH v IN ARRAY ARRAY['20261217203000','20261218150000','20261223090000','20261223090000'] LOOP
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
  VALUES ('ea000000-0000-4000-8000-00000000000a','phone-a','Phone A','e1000000-0000-4000-8000-000000000001','free');
INSERT INTO public.workspace_members (workspace_id,user_id,role) VALUES
  ('ea000000-0000-4000-8000-00000000000a','e1000000-0000-4000-8000-000000000001','owner'),
  ('ea000000-0000-4000-8000-00000000000a','e2000000-0000-4000-8000-000000000002','admin') ON CONFLICT DO NOTHING;
INSERT INTO public.inboxes (id,workspace_id,provider,email_address,status,imap_host,visibility)
  VALUES ('e0000000-0000-4000-8000-0000000000a1','ea000000-0000-4000-8000-00000000000a','imap','a1@phone-test.invalid','active','imap.phone-test.invalid','company'),
  ('e0000000-0000-4000-8000-0000000000a2','ea000000-0000-4000-8000-00000000000a','imap','a2@phone-test.invalid','active','imap.phone-test.invalid','company');

CREATE TEMP TABLE phone(name text PRIMARY KEY, data jsonb);
INSERT INTO phone VALUES
 ('alice', '{"installation":"e1000000-0000-4000-8000-0000000000d1","user":"e1000000-0000-4000-8000-000000000001","session":"e1000000-0000-4000-8000-0000000000aa","workspace":"ea000000-0000-4000-8000-00000000000a","platform":"ios","fingerprint":"alice-1","ciphertext":"sealed-alice","capabilities":["expiring","connection","badge"]}'),
 ('bob', '{"installation":"e2000000-0000-4000-8000-0000000000d2","user":"e2000000-0000-4000-8000-000000000002","session":"e2000000-0000-4000-8000-0000000000bb","workspace":"ea000000-0000-4000-8000-00000000000a","platform":"android","fingerprint":"bob-1","ciphertext":"sealed-bob"}');
SELECT is(public.mobile_push('register', data), 'true'::jsonb, name || ' registers') FROM phone ORDER BY name;
SELECT is((SELECT capabilities FROM mobile_push_private.device WHERE platform='android'), '{}'::text[], 'build 11 states no capabilities');

CREATE FUNCTION pg_temp.hold(p_id uuid, p_age interval, p_left interval, p_box uuid DEFAULT 'e0000000-0000-4000-8000-0000000000a1') RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.send_approvals(id,workspace_id,inbox_id,operation,status,revision,payload,summary,created_at,expires_at)
  VALUES (p_id,'ea000000-0000-4000-8000-00000000000a',p_box,'email_send','pending',1,'{}','{}',now()-p_age,now()+p_left) $$;
-- What the app's Quiet hours editor saves.
CREATE FUNCTION pg_temp.save(p_from int, p_to int, p_zone text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.push_preferences(user_id,inbox_id,enabled,quiet_start,quiet_end,quiet_timezone)
    VALUES ('e1000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-0000000000a1',false,p_from,p_to,p_zone)
  ON CONFLICT (user_id,inbox_id) DO UPDATE SET quiet_start=p_from, quiet_end=p_to, quiet_timezone=p_zone $$;
CREATE FUNCTION pg_temp.reset() RETURNS void LANGUAGE sql AS $$
  DELETE FROM public.send_approvals WHERE workspace_id='ea000000-0000-4000-8000-00000000000a';
  DELETE FROM mobile_push_private.notice; DELETE FROM mobile_push_private.notice_log;
  DELETE FROM mobile_push_private.outbox; SELECT pg_temp.save(NULL,NULL,NULL) $$;
CREATE FUNCTION pg_temp.quiet(p_from interval, p_to interval) RETURNS void LANGUAGE sql AS $$
  SELECT pg_temp.save((extract(hour from a)*60+extract(minute from a))::int, (extract(hour from b)*60+extract(minute from b))::int, 'UTC')
  FROM (SELECT (now() at time zone 'UTC')+p_from a, (now() at time zone 'UTC')+p_to b) t $$;
CREATE FUNCTION pg_temp.hush(p_from int, p_to int, p_zone text, p_at text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.save(p_from,p_to,p_zone);
  SELECT to_char(lower(h) at time zone 'UTC','DD HH24:MI')||' - '||to_char(upper(h) at time zone 'UTC','DD HH24:MI')
  FROM mobile_push_private.quiet_at('e1000000-0000-4000-8000-0000000000d1','e0000000-0000-4000-8000-0000000000a1',p_at::timestamptz) h $$;
CREATE FUNCTION pg_temp.expiring() RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM mobile_push_private.notice WHERE kind='expiring' $$;
CREATE FUNCTION pg_temp.claim() RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.mobile_notice('claim','{"platforms":["ios","android"]}') $$;

-- ------------------------------------------------------------
-- Quiet hours saved in the app. Oslo is UTC+1 in winter, UTC+2 in summer.
-- ------------------------------------------------------------
SELECT is(pg_temp.hush(540,1020,'Europe/Oslo','2026-12-01 08:00+00'), '01 08:00 - 01 16:00', 'a daytime period starts on the minute');
SELECT is(pg_temp.hush(540,1020,'Europe/Oslo','2026-12-01 16:00+00'), NULL, 'and is over on the minute');
SELECT is(pg_temp.hush(1320,420,'Europe/Oslo','2026-12-01 22:30+00'), '01 21:00 - 02 06:00', 'overnight, before midnight');
SELECT is(pg_temp.hush(1320,420,'Europe/Oslo','2026-12-02 05:59+00'), '01 21:00 - 02 06:00', 'overnight, after midnight');
SELECT is(pg_temp.hush(1320,420,'Europe/Oslo','2026-12-02 06:00+00'), NULL, 'overnight, over');
SELECT is(pg_temp.hush(1320,420,'America/New_York','2026-12-02 06:00+00'), '02 03:00 - 02 12:00', 'the saved zone decides');
SELECT is(pg_temp.hush(1320,420,'Europe/Oslo','2027-03-27 22:00+00'), '27 21:00 - 28 05:00', 'the night clocks go forward is an hour shorter');
SELECT is(pg_temp.hush(1320,420,'Europe/Oslo','2027-10-30 21:00+00'), '30 20:00 - 31 06:00', 'the night they go back is an hour longer');
SELECT isnt(pg_temp.hush(165,190,'Europe/Oslo','2027-03-28 01:05+00'), NULL, 'a start in the missing hour still works');
SELECT isnt(pg_temp.hush(1320,150,'Europe/Oslo','2027-10-31 01:10+00'), NULL, 'an end in the repeated hour covers its second pass');
SELECT is(pg_temp.hush(1320,420,'CET','2027-07-01 20:30+00'), '01 20:00 - 02 05:00', 'an old zone name has summer time, as in browsers');
SELECT is(pg_temp.hush(600,600,'UTC','2026-12-01 10:00+00'), NULL, 'start = end is no period');
SELECT is(pg_temp.hush(0,1439,'Not/AZone','2026-12-01 10:00+00'), NULL, 'an unreadable zone never silences for good');
INSERT INTO mobile_push_private.quiet VALUES ('e1000000-0000-4000-8000-0000000000d1','e0000000-0000-4000-8000-0000000000a1',0,1439,'UTC');
SELECT is(pg_temp.hush(NULL,NULL,NULL,'2026-12-01 10:00+00'), NULL, 'switched off in the app is off, whatever the phone table says');
DELETE FROM mobile_push_private.quiet WHERE true;

-- ------------------------------------------------------------
-- When to remind (no quiet hours for a random mailbox)
-- ------------------------------------------------------------
CREATE FUNCTION pg_temp.at(p_left text, p_zone_from int DEFAULT NULL, p_zone_to int DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE created timestamptz := '2026-12-01 12:00+00';
BEGIN
  PERFORM pg_temp.save(p_zone_from,p_zone_to,CASE WHEN p_zone_from IS NOT NULL THEN 'Europe/Oslo' END);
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
SELECT pg_temp.save(NULL,NULL,NULL);
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 1::bigint, 'sent once they are over');
SELECT pg_temp.quiet('-1 minute', '30 minutes');
SELECT is(pg_temp.claim(), NULL, 'quiet hours that began since stop delivery');
SELECT pg_temp.save(NULL,NULL,NULL);
SELECT mobile_push_private.queue_reminders();
SELECT is(pg_temp.expiring(), 1::bigint, 'and the reminder is planned again, not lost');

-- Two mailboxes, one of them quiet.
SELECT pg_temp.reset();
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000011', '22 hours 5 minutes', '1 hour 55 minutes');
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000012', '22 hours 5 minutes', '1 hour 55 minutes', 'e0000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.quiet('-1 hour', '30 minutes');
SELECT mobile_push_private.queue_reminders();
SELECT is((SELECT approvals FROM mobile_push_private.notice WHERE kind='expiring'),
  ARRAY['ec000000-0000-4000-8000-000000000012']::uuid[], 'only the mailbox that is not quiet is mentioned');
SELECT pg_temp.save(NULL,NULL,NULL);
DELETE FROM mobile_push_private.notice; DELETE FROM mobile_push_private.notice_log;
SELECT mobile_push_private.queue_reminders();
SELECT pg_temp.quiet('-1 minute', '30 minutes');
UPDATE job SET j=pg_temp.claim();
SELECT is((SELECT approvals FROM mobile_push_private.notice WHERE kind='expiring'),
  ARRAY['ec000000-0000-4000-8000-000000000012']::uuid[], 'a mailbox that turned quiet leaves the group');
SELECT public.mobile_notice('finish', j) FROM job;
SELECT pg_temp.save(NULL,NULL,NULL);
SELECT mobile_push_private.queue_reminders();
SELECT is((SELECT approvals FROM mobile_push_private.notice WHERE kind='expiring'),
  ARRAY['ec000000-0000-4000-8000-000000000011']::uuid[], 'and gets its own reminder when its quiet hours end');

-- ------------------------------------------------------------
-- New requests, every build
-- ------------------------------------------------------------
SELECT pg_temp.reset();
CREATE FUNCTION pg_temp.silenced(p_platform text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.mobile_device_alert(jsonb_build_object('action','quiet','job',c->'job','lease',c->'lease','mailbox',c->'mailbox'))
  FROM public.mobile_push('claim',jsonb_build_object('platforms',jsonb_build_array(p_platform))) c $$;
SELECT pg_temp.quiet('-1 hour', '30 minutes');
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000021', '1 minute', '1 day');
SELECT is(pg_temp.silenced('ios'), 'true'::jsonb, 'quiet hours from the app silence a new request');
SELECT is((SELECT count(*) FROM mobile_push_private.notice WHERE kind='badge'), 1::bigint, 'the icon count still moves');
SELECT is((SELECT status FROM public.send_approvals WHERE id='ec000000-0000-4000-8000-000000000021'), 'pending', 'the request stays');
SELECT is(pg_temp.silenced('android'), 'false'::jsonb, 'another person sharing the mailbox is not silenced');
INSERT INTO public.push_preferences(user_id,inbox_id,quiet_start,quiet_end,quiet_timezone)
  SELECT 'e2000000-0000-4000-8000-000000000002',inbox_id,quiet_start,quiet_end,quiet_timezone FROM public.push_preferences
  WHERE user_id='e1000000-0000-4000-8000-000000000001';
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000022', '1 minute', '1 day');
SELECT is(pg_temp.silenced('android'), 'true'::jsonb, 'build 11 follows its own quiet hours too');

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
SELECT pg_temp.save(NULL,NULL,NULL);
UPDATE mobile_push_private.notice SET due=now();
UPDATE job SET j=pg_temp.claim();
SELECT is(pg_temp.verify(), '"sealed-new"'::jsonb, 'delivered with the new token');
UPDATE auth.sessions SET not_after=now()-interval '1 minute' WHERE user_id='e1000000-0000-4000-8000-000000000001';
SELECT is(pg_temp.verify(), NULL, 'a revoked session gets nothing');
UPDATE auth.sessions SET not_after=NULL WHERE user_id='e1000000-0000-4000-8000-000000000001';
SELECT public.mobile_push('register', data - 'capabilities') FROM phone WHERE name='alice';
SELECT is(pg_temp.verify(), NULL, 'an app downgraded to an older build gets nothing');

SELECT public.mobile_push('register', data) FROM phone WHERE name='alice';

-- Never near the broken-inbox emails.
CREATE FUNCTION pg_temp.waiting(p_key text) RETURNS void LANGUAGE sql AS $$
  DELETE FROM mobile_push_private.notice;
  SELECT pg_temp.notify('e1000000-0000-4000-8000-000000000001', p_key);
  UPDATE job SET j=pg_temp.claim() $$;
SELECT pg_temp.save(NULL,NULL,NULL);
SELECT pg_temp.waiting('k2');
SELECT is((SELECT expires FROM mobile_push_private.notice), now()+interval '10 hours', 'a notice lives ten hours');
SELECT is((SELECT j->'ttl' FROM job), '3600'::jsonb, 'the provider may hold it an hour');
UPDATE mobile_push_private.notice SET expires=now()+interval '10 minutes', due=now();
UPDATE job SET j=pg_temp.claim();
SELECT is((SELECT j->'ttl' FROM job), '600'::jsonb, 'but never past those ten hours');
SELECT pg_temp.quiet('-1 hour', '9 hours');
UPDATE mobile_push_private.notice SET expires=now()+interval '10 hours', due=now();
SELECT is(pg_temp.claim(), NULL, 'a long night');
SELECT is((SELECT count(*) FROM mobile_push_private.notice), 1::bigint, 'that ends in time: it waits');
SELECT pg_temp.quiet('-1 hour', '10 hours 5 minutes');
UPDATE mobile_push_private.notice SET due=now();
SELECT is(pg_temp.claim(), NULL, 'one that ends too late');
SELECT is((SELECT count(*) FROM mobile_push_private.notice), 0::bigint, 'drops it');
SELECT pg_temp.save(NULL,NULL,NULL);

UPDATE public.experiments SET status='running' WHERE key='inbox_broken_alert';
SELECT pg_temp.waiting('k3');
SELECT is(pg_temp.verify(), '"sealed-new"'::jsonb, 'free workspace, no email: sent');
INSERT INTO public.inbox_alert_sends(inbox_id,workspace_id,break_started_at,phase,arm,status,provider)
  VALUES ('e0000000-0000-4000-8000-0000000000a1','ea000000-0000-4000-8000-00000000000a',now()-interval '1 day',1,'alert','claimed','imap');
SELECT is(pg_temp.verify(), NULL, 'an email on record since the claim: not sent');
DELETE FROM public.inbox_alert_sends WHERE inbox_id='e0000000-0000-4000-8000-0000000000a1';
UPDATE public.workspaces SET plan='personal' WHERE id='ea000000-0000-4000-8000-00000000000a';
SELECT is(pg_temp.verify(), NULL, 'upgraded while it waited, experiment running: not sent');
UPDATE public.experiments SET status='concluded', winner_variant_id='alert' WHERE key='inbox_broken_alert';
INSERT INTO public.activity_log(workspace_id,inbox_id,tool_name,status,error_code,created_at)
  VALUES ('ea000000-0000-4000-8000-00000000000a','e0000000-0000-4000-8000-0000000000a1','email_read','error','auth_failed',now()-interval '21 hours 50 minutes');
SELECT is(pg_temp.verify(), '"sealed-new"'::jsonb, 'experiment over, held ten hours, two left before the email: sent');
INSERT INTO public.activity_log(workspace_id,inbox_id,tool_name,status,error_code,created_at)
  VALUES ('ea000000-0000-4000-8000-00000000000a','e0000000-0000-4000-8000-0000000000a1','email_read','error','auth_failed',now()-interval '22 hours 10 minutes');
SELECT is(pg_temp.verify(), NULL, 'upgraded with an older break, so the email is close: not sent');

-- The real sender and the real delivery together.
DELETE FROM public.activity_log WHERE inbox_id='e0000000-0000-4000-8000-0000000000a1';
DELETE FROM mobile_push_private.notice;
UPDATE public.inboxes SET status='error', last_error='token revoked', owner_user_id='e1000000-0000-4000-8000-000000000001' WHERE id='e0000000-0000-4000-8000-0000000000a1';
SELECT public.queue_connection_notices();
UPDATE public.connection_breaks SET started_at=now()-interval '3 hours' WHERE inbox_id='e0000000-0000-4000-8000-0000000000a1';
SELECT public.queue_connection_notices();
UPDATE job SET j=pg_temp.claim();
SELECT is((SELECT j->>'kind' FROM job), 'connection', 'the sweep queues it for the phone');
SELECT is(pg_temp.verify(), '"sealed-new"'::jsonb, 'and it is released');
DROP FUNCTION public.connection_notice_clear(uuid,uuid,interval);
SELECT is(pg_temp.verify(), NULL, 'without the sender''s rule nothing is sent');

SELECT * FROM finish();
ROLLBACK;
