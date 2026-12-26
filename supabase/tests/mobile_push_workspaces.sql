-- ============================================================
-- One phone that follows several workspaces
-- ============================================================
-- Covers 20261224160000_mobile_push_workspaces.sql, with the functions that
-- 20261226170000_mobile_push_preview.sql replaced since. Installs the push queue
-- the way mobile_reminders_and_notices.sql does: pinned staging origins, recorded
-- migrations replayed inside this transaction, everything rolled back.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(37);

SELECT throws_ok($$SELECT public.mobile_push_follow('{}')$$, '42501', NULL, 'refused without the push queue');

DELETE FROM vault.secrets WHERE name IN ('app_base_url','functions_base_url','mobile_push_wake_secret','mobile_production_push');
SELECT vault.create_secret('https://staging.mcpemails.com', 'app_base_url');
SELECT vault.create_secret('https://wwsstwvvkjfqmuuasecu.supabase.co/functions/v1', 'functions_base_url');
SELECT vault.create_secret(repeat('a', 64), 'mobile_push_wake_secret');

DO $$
DECLARE v text; s text;
BEGIN
  -- The one tested here twice: it must be safe to replay.
  FOREACH v IN ARRAY ARRAY['20261217162000','20261218150000','20261223090000','20261224160000','20261224160000','20261226170000'] LOOP
    FOR s IN SELECT unnest(statements) FROM supabase_migrations.schema_migrations WHERE version = v LOOP
      EXECUTE s;
    END LOOP;
  END LOOP;
END $$;
SELECT has_column('mobile_push_private', 'device', 'phone', 'the replay added the phone');

SELECT ok(NOT has_function_privilege(r, 'public.mobile_push_follow(jsonb)', 'execute'), r || ' cannot register a phone')
FROM unnest(ARRAY['anon','authenticated']) r;
SELECT ok(has_function_privilege('service_role', 'public.mobile_push_follow(jsonb)', 'execute'), 'the service role can');

-- Alice owns A, belongs to B and never to C. Bob owns B and C.
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data) VALUES
  ('e1000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','follow-alice@rls-test.invalid','x',now(),now(),now(),'{"provider":"email"}','{}'),
  ('e2000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','follow-bob@rls-test.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');
INSERT INTO auth.sessions(id,user_id,created_at,updated_at) VALUES
  ('e1000000-0000-4000-8000-0000000000aa','e1000000-0000-4000-8000-000000000001',now(),now()),
  ('e1000000-0000-4000-8000-0000000000ab','e1000000-0000-4000-8000-000000000001',now(),now()),
  ('e2000000-0000-4000-8000-0000000000bb','e2000000-0000-4000-8000-000000000002',now(),now());
INSERT INTO public.workspaces (id,slug,display_name,owner_id,plan) VALUES
  ('ea000000-0000-4000-8000-00000000000a','follow-a','A','e1000000-0000-4000-8000-000000000001','free'),
  ('eb000000-0000-4000-8000-00000000000b','follow-b','B','e2000000-0000-4000-8000-000000000002','free'),
  ('ec000000-0000-4000-8000-00000000000c','follow-c','C','e2000000-0000-4000-8000-000000000002','free');
INSERT INTO public.workspace_members (workspace_id,user_id,role) VALUES
  ('ea000000-0000-4000-8000-00000000000a','e1000000-0000-4000-8000-000000000001','owner'),
  ('eb000000-0000-4000-8000-00000000000b','e1000000-0000-4000-8000-000000000001','member'),
  ('eb000000-0000-4000-8000-00000000000b','e2000000-0000-4000-8000-000000000002','owner'),
  ('ec000000-0000-4000-8000-00000000000c','e2000000-0000-4000-8000-000000000002','owner') ON CONFLICT DO NOTHING;

-- installation, person, session, workspace letter
CREATE FUNCTION pg_temp.phone(p_inst int, p_user int, p_session text, p_ws text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('installation', 'd0000000-0000-4000-8000-00000000000' || p_inst,
    'user', 'e' || p_user || '000000-0000-4000-8000-00000000000' || p_user, 'session', 'e' || p_user || '000000-0000-4000-8000-0000000000' || p_session,
    'workspace', 'e' || p_ws || '000000-0000-4000-8000-00000000000' || p_ws, 'platform', 'ios', 'ciphertext', 'sealed',
    'phone', repeat('f', 64), 'fingerprint', repeat(p_ws, 64), 'capabilities', '["expiring"]'::jsonb)
$$;
CREATE FUNCTION pg_temp.rows() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(right(installation::text, 1) || left(right(workspace::text, 1), 1), ',' ORDER BY installation) FROM mobile_push_private.device
$$;

-- A phone from build 14 registers the plain fingerprint, then updates.
SELECT is(public.mobile_push('register', (pg_temp.phone(1, 1, 'aa', 'a') - 'phone') || jsonb_build_object('fingerprint', repeat('f', 64))),
  'true'::jsonb, 'an older build registers as before');
SELECT is((SELECT phone FROM mobile_push_private.device), NULL, 'without a phone');
SELECT ok(public.mobile_push_follow(pg_temp.phone(1, 1, 'aa', 'a')), 'the updated app takes its row over');
SELECT is(pg_temp.rows(), '1a', 'and leaves no second one');
SELECT ok(public.mobile_push_follow(pg_temp.phone(2, 1, 'aa', 'b')), 'the same phone follows a second workspace');
SELECT is(pg_temp.rows(), '1a,2b', 'and keeps the first');
SELECT ok(public.mobile_push_follow(pg_temp.phone(2, 1, 'aa', 'b')), 'a renewal');
SELECT is(pg_temp.rows(), '1a,2b', 'changes nothing');
SELECT is((SELECT count(DISTINCT phone) FROM mobile_push_private.device WHERE capabilities = '{expiring}'), 1::bigint, 'both rows carry the phone and what it can show');

-- Guards
SELECT throws_ok($$SELECT public.mobile_push_follow(pg_temp.phone(3, 1, 'aa', 'c'))$$, NULL, NULL, 'no registration without membership');
SELECT throws_ok($$SELECT public.mobile_push_follow(pg_temp.phone(3, 1, 'bb', 'a'))$$, NULL, NULL, 'nor with a session that does not exist');
SELECT throws_ok($$SELECT public.mobile_push_follow(pg_temp.phone(3, 1, 'aa', 'a') - 'phone')$$, '22023', NULL, 'nor without the phone');
SELECT throws_ok($$SELECT public.mobile_push_follow(pg_temp.phone(3, 1, 'aa', 'a') || jsonb_build_object('phone', repeat('a', 64)))$$, '22023', NULL, 'nor with the phone as its own fingerprint');
SELECT is(pg_temp.rows(), '1a,2b', 'a refusal removes nothing');

SELECT public.mobile_push('remove', pg_temp.phone(1, 1, 'aa', 'a') - 'workspace' - 'platform' - 'ciphertext' - 'phone' - 'fingerprint' - 'capabilities');
SELECT is(pg_temp.rows(), '2b', 'turning one workspace off keeps the other');
SELECT public.mobile_push_follow(pg_temp.phone(1, 1, 'aa', 'a'));

-- A new sign-in, then another person, on the same phone.
SELECT ok(public.mobile_push_follow(pg_temp.phone(4, 1, 'ab', 'a')), 'a new session registers');
SELECT is(pg_temp.rows(), '4a', 'and ends every row of the old one');
SELECT public.mobile_push_follow(pg_temp.phone(5, 1, 'ab', 'b'));
SELECT ok(public.mobile_push_follow(pg_temp.phone(6, 2, 'bb', 'c')), 'another person registers');
SELECT is(pg_temp.rows(), '6c', 'and the phone stops getting the first one''s alerts, in every workspace');

-- An older build signing in on this phone still clears it.
SELECT ok(public.mobile_push('register', (pg_temp.phone(7, 1, 'aa', 'a') - 'phone') || jsonb_build_object('fingerprint', repeat('f', 64))) = 'true'
  AND public.mobile_push_follow(pg_temp.phone(8, 2, 'bb', 'b')), 'a plain row and a followed one meet');
SELECT is(pg_temp.rows(), '8b', 'the newest sign-in owns the phone');

-- The other order: an older build signs in after a newer one followed here.
CREATE FUNCTION pg_temp.plain(p_inst int, p_user int, p_session text, p_ws text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT (pg_temp.phone(p_inst, p_user, p_session, p_ws) - 'phone') || jsonb_build_object('fingerprint', repeat('f', 64))
$$;
SELECT is(public.mobile_push('register', pg_temp.plain(7, 1, 'ab', 'a')), 'true'::jsonb, 'an older build registers for another person');
SELECT is(pg_temp.rows(), '7a', 'and ends every workspace the first one followed');
DELETE FROM mobile_push_private.device;
SELECT public.mobile_push_follow(pg_temp.phone(1, 1, 'aa', 'a'));
SELECT public.mobile_push_follow(pg_temp.phone(2, 1, 'aa', 'b'));
SELECT throws_ok($$SELECT public.mobile_push('register', pg_temp.plain(7, 1, 'bb', 'a'))$$, NULL, NULL, 'a refused registration');
SELECT is(pg_temp.rows(), '1a,2b', 'ends nothing');
SELECT public.mobile_push('register', pg_temp.plain(7, 2, 'bb', 'b') || jsonb_build_object('fingerprint', repeat('0', 64)));
SELECT is(pg_temp.rows(), '1a,2b,7b', 'nor does one on another phone');
SELECT public.mobile_push('register', pg_temp.plain(8, 1, 'ab', 'a'));
SELECT is(pg_temp.rows(), '7b,8a', 'a new session of the same person does');

-- Claims tell an older build's row from a followed one. Installation 7 is the
-- older build here, 2 the newer. Both are asked about workspace B.
DELETE FROM mobile_push_private.device WHERE installation = 'd0000000-0000-4000-8000-000000000008';
SELECT public.mobile_push_follow(pg_temp.phone(2, 1, 'aa', 'b'));
UPDATE mobile_push_private.device SET capabilities = '{expiring,badge}' WHERE phone IS NOT NULL;
INSERT INTO public.inboxes (id,workspace_id,provider,email_address,status,imap_host,visibility)
  VALUES ('e0000000-0000-4000-8000-0000000000b1','eb000000-0000-4000-8000-00000000000b','imap','b1@follow-test.invalid','active','imap.follow-test.invalid','company');
INSERT INTO public.send_approvals(id,workspace_id,inbox_id,operation,status,revision,payload,summary,created_at,expires_at)
  VALUES ('ec000000-0000-4000-8000-000000000001','eb000000-0000-4000-8000-00000000000b','e0000000-0000-4000-8000-0000000000b1','email_send','pending',1,'{}','{}',now(),now()+interval '1 day');
CREATE FUNCTION pg_temp.claims(p_fn text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE c jsonb; seen text[] := '{}';
BEGIN
  LOOP
    EXECUTE format('SELECT public.%I(''claim'',''{"platforms":["ios"]}'')', p_fn) INTO c;
    EXIT WHEN c IS NULL;
    seen := seen || ((c->>'userId' = 'e1000000-0000-4000-8000-000000000001')::text || ' ' || (c->>'followed') || ' ' || (c->>'badge'));
  END LOOP;
  RETURN (SELECT string_agg(x, ', ' ORDER BY x) FROM unnest(seen) x);
END $$;
SELECT is(pg_temp.claims('mobile_push'), 'false false false, true true true', 'an approval claim says whether the phone follows workspaces');
DELETE FROM mobile_push_private.notice;
INSERT INTO mobile_push_private.notice(installation,kind,expires)
  SELECT installation, 'badge', now()+interval '1 hour' FROM mobile_push_private.device;
SELECT is(pg_temp.claims('mobile_notice'), 'false false false, true true true', 'and so does a notice');
SELECT ok(NOT has_function_privilege(r, 'public.mobile_notice(text,jsonb)', 'execute'), r || ' cannot claim one') FROM unnest(ARRAY['anon','authenticated']) r;
SELECT ok(has_function_privilege('service_role', 'public.mobile_notice(text,jsonb)', 'execute')
  AND NOT has_function_privilege('service_role', 'mobile_push_private.mobile_notice(text,jsonb)', 'execute'), 'the service role can, through the public one only');

SELECT * FROM finish();
ROLLBACK;
