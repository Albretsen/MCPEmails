-- The dashboard's save and re-confirm: only the automation a person was shown.
BEGIN;
SELECT plan(32);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('e2000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ns-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('e2000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ns-member@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('e2000000-0000-4000-8000-000000000002', 'ns-a', 'NS', 'e2000000-0000-4000-8000-000000000001', 'solo');

INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('e2000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000006', 'member')
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'member';
INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('e2000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001', 'owner')
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner';

INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host)
VALUES ('e2000000-0000-4000-8000-000000000003', 'e2000000-0000-4000-8000-000000000002', 'imap',
        'n@ns-test.invalid', 'active', 'imap.ns-test.invalid');

INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
VALUES ('e2000000-0000-4000-8000-000000000005', 'e2000000-0000-4000-8000-000000000002',
        'e2000000-0000-4000-8000-000000000001', 'Key', 'mcpe_test', 'ns-hash', '{send:email}');

INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes)
VALUES ('e2000000-0000-4000-8000-000000000004', 'e2000000-0000-4000-8000-000000000002',
        'e2000000-0000-4000-8000-000000000003', 'e2000000-0000-4000-8000-000000000005', 'Invoices',
        '{"subject":"x"}'::jsonb, '{"type":"forward","to":["a@ns-test.invalid"]}'::jsonb, 60);


INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes)
SELECT 'e2000000-0000-4000-8000-000000000014', workspace_id, inbox_id, api_key_id, 'Receipts', '{"subject":"y"}', action, 60
  FROM public.triage_rules WHERE id = 'e2000000-0000-4000-8000-000000000004';

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', p_uid::text, true);
$$;
CREATE FUNCTION pg_temp.shown(p_subject text DEFAULT 'x') RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('filter', jsonb_build_object('subject', p_subject),
    'action', '{"type":"forward","to":["a@ns-test.invalid"]}'::jsonb,
    'inbox_id', 'e2000000-0000-4000-8000-000000000003', 'api_key_id', 'e2000000-0000-4000-8000-000000000005');
$$;
CREATE FUNCTION pg_temp.save(
  p_shown jsonb, p_rule uuid DEFAULT NULL, p_ids uuid[] DEFAULT ARRAY['e2000000-0000-4000-8000-000000000004'::uuid],
  p_scope text DEFAULT 'chosen_automations', p_enabled boolean DEFAULT true, p_workspace uuid DEFAULT 'e2000000-0000-4000-8000-000000000002'
) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.no_approval_rule_save_as_shown(p_workspace, p_rule, 'Books', '{a@ns-test.invalid}', p_scope, p_ids,
    NULL, 25, 'UTC', true, p_enabled, p_shown);
$$;
CREATE FUNCTION pg_temp.confirm(p_shown jsonb) RETURNS boolean LANGUAGE sql SECURITY INVOKER AS $$
  SELECT public.no_approval_rule_confirm_as_shown('e2000000-0000-4000-8000-000000000002', (SELECT id FROM public.no_approval_rules WHERE workspace_id = 'e2000000-0000-4000-8000-000000000002'), 'e2000000-0000-4000-8000-000000000004', p_shown);
$$;
CREATE FUNCTION pg_temp.why(p_id uuid DEFAULT 'e2000000-0000-4000-8000-000000000004') RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT CASE WHEN (r->>'covered')::boolean THEN 'covered' ELSE coalesce(r->>'reason', 'waits') END
    FROM public.no_approval_evaluate(p_id, '{a@ns-test.invalid}') AS r;
$$;
CREATE FUNCTION pg_temp.rules() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*)::int FROM public.no_approval_rules WHERE workspace_id = 'e2000000-0000-4000-8000-000000000002';
$$;
-- What an API key can do through the automation tool.
CREATE FUNCTION pg_temp.key_edits(p_filter jsonb, p_action jsonb DEFAULT '{"type":"forward","to":["a@ns-test.invalid"]}')
RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.triage_rules SET filter = p_filter, action = p_action WHERE id = 'e2000000-0000-4000-8000-000000000004';
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, service_role, anon;

-- ── Who ─────────────────────────────────────────────────────────────────────
SELECT is(has_function_privilege(r, f, 'EXECUTE'), r = 'authenticated', r || ': ' || split_part(f, '(', 1))
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r,
       unnest(ARRAY[
         'public.no_approval_rule_save_as_shown(uuid, uuid, text, text[], text, uuid[], uuid[], integer, text, boolean, boolean, jsonb)',
         'public.no_approval_rule_confirm_as_shown(uuid, uuid, uuid, jsonb)']) AS f;
SELECT is(has_function_privilege(r, 'public.no_approval_automation_as_shown(uuid, uuid, jsonb, boolean)', 'EXECUTE'), false,
  r || ' can not call the comparison itself')
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r;

SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.save(NULL)$$, '42501', 'no_approval_forbidden', 'nobody signed in: refused');
SELECT pg_temp.as_user('e2000000-0000-4000-8000-000000000006');
SELECT throws_ok($$SELECT pg_temp.save(NULL)$$, '42501', 'no_approval_forbidden', 'a member can not save');
SELECT throws_ok($$SELECT pg_temp.confirm(pg_temp.shown())$$, '42501', 'no_approval_forbidden', 'nor confirm');

-- ── Create ──────────────────────────────────────────────────────────────────
SELECT pg_temp.as_user('e2000000-0000-4000-8000-000000000001');
SELECT throws_ok(format('SELECT pg_temp.save(%L::jsonb)', s.shown), '22023', 'no_approval_automation_changed', s.what)
  FROM (VALUES
    (jsonb_build_object('e2000000-0000-4000-8000-000000000004', pg_temp.shown('z')), 'another filter'),
    (jsonb_build_object('e2000000-0000-4000-8000-000000000004', jsonb_set(pg_temp.shown(), '{action,note}', '"hi"')), 'another note'),
    (jsonb_build_object('e2000000-0000-4000-8000-000000000004', jsonb_set(pg_temp.shown(), '{action,to,1}', '"b@ns-test.invalid"')), 'another recipient'),
    (jsonb_build_object('e2000000-0000-4000-8000-000000000004', jsonb_set(pg_temp.shown(), '{inbox_id}', to_jsonb(gen_random_uuid()))), 'another inbox'),
    (jsonb_build_object('e2000000-0000-4000-8000-000000000004', jsonb_set(pg_temp.shown(), '{api_key_id}', to_jsonb(gen_random_uuid()))), 'another key'),
    ('{}'::jsonb, 'not shown'),
    (NULL::jsonb, 'nothing shown at all')
  ) AS s(shown, what);
SELECT is(pg_temp.rules(), 0, 'and none of these wrote a rule');
SELECT lives_ok(format('SELECT pg_temp.save(%L::jsonb)', jsonb_build_object('e2000000-0000-4000-8000-000000000004', pg_temp.shown())), 'exactly what was shown');
SELECT is(pg_temp.why(), 'covered', 'and it is on');

-- ── Edit: an automation being added is compared, one already there is not ───
SELECT throws_ok(format('SELECT pg_temp.save(%L::jsonb, (SELECT id FROM public.no_approval_rules WHERE workspace_id = %L), %L)',
    jsonb_build_object('e2000000-0000-4000-8000-000000000014', pg_temp.shown('z')), 'e2000000-0000-4000-8000-000000000002', ARRAY['e2000000-0000-4000-8000-000000000004', 'e2000000-0000-4000-8000-000000000014']),
  '22023', 'no_approval_automation_changed', 'adding one that changed is refused');
SELECT is(pg_temp.why('e2000000-0000-4000-8000-000000000014'), 'waits', 'and it is not added');
SELECT pg_temp.key_edits('{"subject":"everything"}');
SELECT lives_ok(format('SELECT pg_temp.save(NULL, (SELECT id FROM public.no_approval_rules WHERE workspace_id = %L))', 'e2000000-0000-4000-8000-000000000002'),
  'saving a rule never needs what it already lists');
SELECT is(pg_temp.why(), 'coverage_voided', 'nor confirms it again');

-- ── Confirm again ───────────────────────────────────────────────────────────
SELECT throws_ok($$SELECT pg_temp.confirm(pg_temp.shown('x'))$$, '22023', 'no_approval_automation_changed', 'what was there before is not what is there now');
SELECT throws_ok($$SELECT pg_temp.confirm(NULL)$$, '22023', 'no_approval_automation_changed', 'nothing shown');
SELECT is(pg_temp.why(), 'coverage_voided', 'and it still waits');
SELECT is(pg_temp.confirm(pg_temp.shown('everything')), true, 'what was shown');
SELECT is(pg_temp.why(), 'covered', 'and it is on again');

-- ── No automation named, nothing to compare ─────────────────────────────────
SELECT lives_ok(format('SELECT pg_temp.save(NULL, (SELECT id FROM public.no_approval_rules WHERE workspace_id = %L), NULL, %L, false)', 'e2000000-0000-4000-8000-000000000002', 'all_automations'),
  'a rule for all automations, and switching off, always save');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
