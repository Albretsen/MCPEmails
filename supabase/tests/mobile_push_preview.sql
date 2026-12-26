-- ============================================================
-- A phone's key for the subject, the widget's count, and who asks
-- ============================================================
-- Covers 20261226170000_mobile_push_preview.sql. Installs the push queue the
-- way mobile_push_workspaces.sql does: pinned staging origins, recorded
-- migrations replayed inside this transaction, everything rolled back.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(41);

DELETE FROM vault.secrets WHERE name IN ('app_base_url','functions_base_url','mobile_push_wake_secret','mobile_production_push');
SELECT vault.create_secret('https://staging.mcpemails.com', 'app_base_url');
-- The address that the first migration is pinned to.
SELECT vault.create_secret((SELECT substring(s from 'https://[a-z]+\.supabase\.co/functions/v1') FROM supabase_migrations.schema_migrations, unnest(statements) s
  WHERE version = '20261217162000' AND s ~ 'supabase\.co/functions/v1' LIMIT 1), 'functions_base_url');
SELECT vault.create_secret(repeat('a', 64), 'mobile_push_wake_secret');

DO $$
DECLARE v text; s text;
BEGIN
  -- The last one twice: it must be safe to replay.
  FOREACH v IN ARRAY ARRAY['20261217162000','20261218150000','20261223090000','20261224160000','20261226170000','20261226170000'] LOOP
    FOR s IN SELECT unnest(statements) FROM supabase_migrations.schema_migrations WHERE version = v LOOP
      EXECUTE s;
    END LOOP;
  END LOOP;
END $$;
SELECT has_column('mobile_push_private', 'device', 'preview_key', 'the replay added the key');

-- ------------------------------------------------------------
-- Access
-- ------------------------------------------------------------
SELECT ok(NOT has_function_privilege(r, f, 'execute'), r || ' cannot call ' || f)
FROM unnest(ARRAY['anon','authenticated']) r,
  unnest(ARRAY['public.mobile_push(text,jsonb)','public.mobile_notice(text,jsonb)','public.mobile_push_follow(jsonb)','public.mobile_assistants(uuid,uuid[])']) f;
SELECT ok(has_function_privilege('service_role', f, 'execute'), 'the service role can call ' || f)
FROM unnest(ARRAY['public.mobile_push(text,jsonb)','public.mobile_notice(text,jsonb)','public.mobile_assistants(uuid,uuid[])']) f;
SELECT ok(NOT has_table_privilege('service_role', 'mobile_push_private.device', 'select'), 'nobody reads the stored key directly');

-- Bob's workspace. Alice is a member with a phone.
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data) VALUES
  ('e1000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','preview-alice@rls-test.invalid','x',now(),now(),now(),'{"provider":"email"}','{}'),
  ('e2000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','preview-bob@rls-test.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');
INSERT INTO auth.sessions(id,user_id,created_at,updated_at) VALUES
  ('e1000000-0000-4000-8000-0000000000aa','e1000000-0000-4000-8000-000000000001',now(),now());
INSERT INTO public.workspaces (id,slug,display_name,owner_id,plan) VALUES
  ('ea000000-0000-4000-8000-00000000000a','preview-a','A','e2000000-0000-4000-8000-000000000002','free'),
  ('eb000000-0000-4000-8000-00000000000b','preview-b','B','e2000000-0000-4000-8000-000000000002','free');
INSERT INTO public.workspace_members (workspace_id,user_id,role) VALUES
  ('ea000000-0000-4000-8000-00000000000a','e2000000-0000-4000-8000-000000000002','owner'),
  ('ea000000-0000-4000-8000-00000000000a','e1000000-0000-4000-8000-000000000001','member') ON CONFLICT DO NOTHING;
INSERT INTO public.inboxes (id,workspace_id,provider,email_address,status,imap_host,visibility)
  VALUES ('e0000000-0000-4000-8000-0000000000a1','ea000000-0000-4000-8000-00000000000a','imap','a1@preview-test.invalid','active','imap.preview-test.invalid','company');

-- What the server stores for one phone. p_more replaces or adds fields.
CREATE FUNCTION pg_temp.phone(p_inst int, p_more jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('installation', 'd0000000-0000-4000-8000-00000000000' || p_inst,
    'user', 'e1000000-0000-4000-8000-000000000001', 'session', 'e1000000-0000-4000-8000-0000000000aa',
    'workspace', 'ea000000-0000-4000-8000-00000000000a', 'platform', 'ios', 'ciphertext', 'sealed-token',
    'fingerprint', repeat(p_inst::text, 64), 'capabilities', '["expiring","badge"]'::jsonb) || p_more
$$;
CREATE FUNCTION pg_temp.key(p_inst int) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(preview_key, 'none') FROM mobile_push_private.device WHERE installation = ('d0000000-0000-4000-8000-00000000000' || p_inst)::uuid
$$;

-- ------------------------------------------------------------
-- The key lives and dies with the registration
-- ------------------------------------------------------------
SELECT public.mobile_push('register', pg_temp.phone(1));
SELECT is(pg_temp.key(1), 'none', 'a phone that sends no key has none');
SELECT public.mobile_push('register', pg_temp.phone(1, '{"previewKey":"sealed-key"}'));
SELECT is(pg_temp.key(1), 'sealed-key', 'a renewal adds it');
SELECT public.mobile_push('register', pg_temp.phone(1));
SELECT is(pg_temp.key(1), 'none', 'a registration without a key clears it');
SELECT public.mobile_push('register', pg_temp.phone(1, '{"previewKey":"sealed-key"}'));
SELECT public.mobile_push('register', pg_temp.phone(1, jsonb_build_object('fingerprint', repeat('a', 64))));
SELECT is(pg_temp.key(1), 'none', 'and so does a new push token that comes without one');
SELECT public.mobile_push_follow(pg_temp.phone(1, jsonb_build_object('previewKey', 'sealed-key', 'phone', repeat('f', 64))));
SELECT is(pg_temp.key(1), 'sealed-key', 'a phone that follows workspaces has one per registration');
SELECT public.mobile_push('remove', pg_temp.phone(1));
SELECT is(pg_temp.key(1), NULL, 'signing out removes it with the row');

-- ------------------------------------------------------------
-- A new request: three phones
-- ------------------------------------------------------------
SELECT public.mobile_push('register', pg_temp.phone(1, '{"previewKey":"sealed-key","capabilities":["expiring","badge","preview","widget"]}'));
SELECT public.mobile_push('register', pg_temp.phone(2, '{"capabilities":["widget"]}'));
SELECT public.mobile_push('register', pg_temp.phone(3, '{"platform":"android","previewKey":"sealed-other","capabilities":["badge","preview","widget"]}'));
CREATE FUNCTION pg_temp.hold(p_id uuid, p_age interval, p_left interval) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.send_approvals(id,workspace_id,inbox_id,operation,status,revision,payload,summary,created_at,expires_at)
  VALUES (p_id,'ea000000-0000-4000-8000-00000000000a','e0000000-0000-4000-8000-0000000000a1','email_send','pending',1,'{}','{}',now()-p_age,now()+p_left) $$;
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000001', '1 minute', '1 day');
CREATE TEMP TABLE job(j jsonb);
INSERT INTO job SELECT public.mobile_push('claim', '{"platforms":["ios","android"]}') FROM generate_series(1,3);
SELECT is((SELECT string_agg(concat_ws(' ', j->>'platform', j->>'badge', j->>'preview', j->>'widget'), ', ' ORDER BY j->>'platform', j->>'badge') FROM job),
  'android true true false, ios false false false, ios true true true', 'a claim says what the phone can show, a widget only on an iPhone that has the count');
SELECT ok(NOT EXISTS (SELECT FROM job WHERE j::text LIKE '%sealed%'), 'and nothing about the token or the key');

CREATE FUNCTION pg_temp.verify(p_more jsonb, p_platform text DEFAULT 'ios', p_badge text DEFAULT 'true') RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.mobile_push('verify', j || p_more) FROM job WHERE j->>'platform'=p_platform AND j->>'badge'=p_badge $$;
SELECT is(pg_temp.verify('{}'), '"sealed-token"'::jsonb, 'server code from before this, with the whole claim, still gets the plain token');
SELECT is(pg_temp.verify('{"withPreview":true}'), '{"token":"sealed-token","previewKey":"sealed-key"}'::jsonb, 'the worker with the lease gets both');
SELECT is(pg_temp.verify('{"withPreview":true}', 'android'), '{"token":"sealed-token","previewKey":"sealed-other"}'::jsonb, 'each phone its own');
INSERT INTO public.push_preferences(user_id,inbox_id,payload_mode)
  VALUES ('e1000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-0000000000a1','private');
SELECT is(pg_temp.verify('{"withPreview":true}'), '"sealed-token"'::jsonb, 'a mailbox whose details this person keeps private: the token alone');
UPDATE public.push_preferences SET payload_mode='rich';
SELECT is(pg_temp.verify('{"withPreview":true}'), '{"token":"sealed-token","previewKey":"sealed-key"}'::jsonb, 'and both again once details are on');
SELECT is(pg_temp.verify('{"withPreview":true}', 'ios', 'false'), '"sealed-token"'::jsonb, 'a phone without a key: the token alone');
SELECT is(pg_temp.verify(jsonb_build_object('withPreview', true, 'lease', gen_random_uuid())), NULL, 'another lease gets nothing');
SELECT public.mobile_push('register', pg_temp.phone(1));
SELECT is(pg_temp.verify('{"withPreview":true}'), '"sealed-token"'::jsonb, 'turned off after the claim: no key');
SELECT public.mobile_push('register', pg_temp.phone(1, '{"previewKey":"sealed-key","capabilities":["expiring","badge","preview","widget"]}'));
UPDATE public.send_approvals SET summary='{"subject":"Edited"}' WHERE id='ec000000-0000-4000-8000-000000000001';
SELECT is(pg_temp.verify('{"withPreview":true}'), NULL, 'edited after the claim: neither');

-- ------------------------------------------------------------
-- Notices
-- ------------------------------------------------------------
DELETE FROM public.send_approvals WHERE workspace_id='ea000000-0000-4000-8000-00000000000a';
DELETE FROM mobile_push_private.notice;
SELECT pg_temp.hold('ec000000-0000-4000-8000-000000000002', '22 hours 5 minutes', '1 hour 55 minutes');
SELECT mobile_push_private.queue_reminders();
DELETE FROM job;
INSERT INTO job SELECT public.mobile_notice('claim', '{"platforms":["ios"]}');
SELECT is((SELECT concat_ws(' ', j->>'kind', j->>'preview', j->>'widget') FROM job), 'expiring true true', 'a claimed reminder says the same');
CREATE FUNCTION pg_temp.release(p_more jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.mobile_notice('verify', j || coalesce(j->'approvals'->0,'{}') || p_more) FROM job $$;
SELECT is(pg_temp.release('{}'), '"sealed-token"'::jsonb, 'the plain token without asking');
SELECT is(pg_temp.release('{"withPreview":true}'), '{"token":"sealed-token","previewKey":"sealed-key"}'::jsonb, 'and both when asked');
UPDATE public.push_preferences SET payload_mode='private';
SELECT is(pg_temp.release('{"withPreview":true}'), '"sealed-token"'::jsonb, 'but not for a mailbox whose details are private');
UPDATE public.push_preferences SET payload_mode='rich';
SELECT is(pg_temp.release('{"withPreview":true,"revision":2}'), NULL, 'another version: neither');
SELECT is(pg_temp.release(jsonb_build_object('withPreview', true, 'lease', gen_random_uuid())), NULL, 'another lease: neither');
DELETE FROM mobile_push_private.notice;
SELECT mobile_push_private.sync_badge('ea000000-0000-4000-8000-00000000000a');
UPDATE job SET j=public.mobile_notice('claim', '{"platforms":["ios"]}');
SELECT is((SELECT concat_ws(' ', j->>'kind', j->>'widget') FROM job), 'badge true', 'a silent count says whether there may be a widget');
SELECT is(pg_temp.release('{"withPreview":true}'), '"sealed-token"'::jsonb, 'and never releases the key: it is about no email');

DELETE FROM public.workspace_members WHERE workspace_id='ea000000-0000-4000-8000-00000000000a' AND user_id='e1000000-0000-4000-8000-000000000001';
SELECT is(pg_temp.release('{"withPreview":true}'), NULL, 'nothing for somebody who left the workspace');
SELECT mobile_push_private.maintain();
SELECT is((SELECT count(*) FROM mobile_push_private.device), 0::bigint, 'and the keys go with the rows');

-- ------------------------------------------------------------
-- Who asks
-- ------------------------------------------------------------
INSERT INTO public.api_keys (id,workspace_id,created_by,name,key_prefix,key_hash,scopes,kind,deleted_at) VALUES
  ('ed000000-0000-4000-8000-000000000001','ea000000-0000-4000-8000-00000000000a','e2000000-0000-4000-8000-000000000002','Invoice robot','mcpe_1','preview-1','{read:email}',NULL,NULL),
  ('ed000000-0000-4000-8000-000000000002','ea000000-0000-4000-8000-00000000000a','e2000000-0000-4000-8000-000000000002','OAuth: Work','mcpe_2','preview-2','{read:email}',NULL,now()),
  ('ed000000-0000-4000-8000-000000000003','ea000000-0000-4000-8000-00000000000a',NULL,'Web client','mcpe_3','preview-3','{read:email}','web_client',NULL),
  ('ed000000-0000-4000-8000-000000000004','eb000000-0000-4000-8000-00000000000b','e2000000-0000-4000-8000-000000000002','Another workspace','mcpe_4','preview-4','{read:email}',NULL,NULL),
  ('ed000000-0000-4000-8000-000000000005','ea000000-0000-4000-8000-00000000000a','e2000000-0000-4000-8000-000000000002','Not asked for','mcpe_5','preview-5','{read:email}',NULL,NULL);
INSERT INTO public.oauth_clients (client_id,client_name,redirect_uris) VALUES ('dyn_preview','Work now','{https://assistant.example.com/callback}');
INSERT INTO public.oauth_refresh_tokens (refresh_hash,client_id,client_name,workspace_id,user_id,api_key_id,expires_at,created_at,revoked_at) VALUES
  ('preview-old','dyn_before','Before','ea000000-0000-4000-8000-00000000000a','e2000000-0000-4000-8000-000000000002','ed000000-0000-4000-8000-000000000002',now(),now()-interval '2 days',now()-interval '1 day'),
  ('preview-new','dyn_preview','Work','ea000000-0000-4000-8000-00000000000a','e2000000-0000-4000-8000-000000000002','ed000000-0000-4000-8000-000000000002',now(),now()-interval '1 day',now());
SET LOCAL ROLE service_role;
SELECT is((SELECT string_agg(concat_ws('|', right(id::text, 1), name, client_id, client_name, redirect_uris::text), ', ' ORDER BY id)
  FROM public.mobile_assistants('ea000000-0000-4000-8000-00000000000a', ARRAY(SELECT ('ed000000-0000-4000-8000-00000000000' || n)::uuid FROM generate_series(1,4) n))),
  '1|Invoice robot, 2|OAuth: Work|dyn_preview|Work now|{https://assistant.example.com/callback}',
  'the name of a key, and the latest app of a connection, also once it is revoked, in this workspace only');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
