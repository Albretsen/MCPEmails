-- A no-approval rule made from one held forward: only for the automation the person read.
BEGIN;
SELECT plan(32);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('e1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'nf-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('e1000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'nf-member@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('e1000000-0000-4000-8000-000000000002', 'nf-a', 'NA', 'e1000000-0000-4000-8000-000000000001', 'solo');

INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('e1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000006', 'member')
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'member';
INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('e1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 'owner')
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner';

INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host)
VALUES ('e1000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000002', 'imap',
        'n@nf-test.invalid', 'active', 'imap.nf-test.invalid');

INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
VALUES ('e1000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000002',
        'e1000000-0000-4000-8000-000000000001', 'Key', 'mcpe_test', 'nf-hash', '{send:email}');

INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes)
VALUES ('e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000002',
        'e1000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000005', 'Invoices',
        '{"subject":"x"}'::jsonb, '{"type":"forward","to":["a@nf-test.invalid"]}'::jsonb, 60);


INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('e1000000-0000-4000-8000-000000000012', 'nf-b', 'NF B', 'e1000000-0000-4000-8000-000000000001', 'solo');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('e1000000-0000-4000-8000-000000000012', 'e1000000-0000-4000-8000-000000000001', 'owner')
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner';

-- The member's personal mailbox, with the same automation.
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, owner_user_id, visibility)
VALUES ('e1000000-0000-4000-8000-000000000013', 'e1000000-0000-4000-8000-000000000002', 'imap',
        'm@nf-test.invalid', 'active', 'imap.nf-test.invalid', 'e1000000-0000-4000-8000-000000000006', 'private');
INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes)
SELECT 'e1000000-0000-4000-8000-000000000014', workspace_id, 'e1000000-0000-4000-8000-000000000013', api_key_id, 'Theirs', filter, action, 60
  FROM public.triage_rules WHERE id = 'e1000000-0000-4000-8000-000000000004';

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', p_uid::text, true);
$$;
-- What the person was shown, unless a test says otherwise.
CREATE FUNCTION pg_temp.shown() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT '{"filter":{"subject":"x"},"action":{"type":"forward","to":["a@nf-test.invalid"]},
           "inbox_id":"e1000000-0000-4000-8000-000000000003","api_key_id":"e1000000-0000-4000-8000-000000000005"}'::jsonb;
$$;
CREATE FUNCTION pg_temp.make(
  p_check boolean DEFAULT false, p_expected jsonb DEFAULT pg_temp.shown(), p_to text[] DEFAULT '{a@nf-test.invalid}',
  p_workspace uuid DEFAULT 'e1000000-0000-4000-8000-000000000002', p_zone text DEFAULT 'Europe/Oslo'
) RETURNS text LANGUAGE sql AS $$
  SELECT public.no_approval_rule_from_forward(p_workspace, 'e1000000-0000-4000-8000-000000000004', p_expected, p_to,
    'a@nf-test.invalid', 25, p_zone, p_check)->>'result';
$$;
CREATE FUNCTION pg_temp.rules() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*)::int FROM public.no_approval_rules WHERE workspace_id = 'e1000000-0000-4000-8000-000000000002';
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, service_role, anon;

-- ── Who ─────────────────────────────────────────────────────────────────────
SELECT is(has_function_privilege(r, 'public.no_approval_rule_from_forward(uuid, uuid, jsonb, text[], text, integer, text, boolean)', 'EXECUTE'),
  r = 'authenticated', r || ' may call it only with a session of its own')
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r;
SELECT is((SELECT count(*)::int FROM pg_proc WHERE proname = 'no_approval_rule_save' AND pronamespace = 'public'::regnamespace), 1,
  'the ordinary save keeps its one signature');
SELECT is((SELECT count(*)::int FROM pg_proc WHERE proname = 'no_approval_rule_from_forward' AND pronamespace = 'public'::regnamespace), 1,
  'and this one has one');

SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.make()$$, '42501', 'no_approval_forbidden', 'nobody signed in: refused');
SELECT pg_temp.as_user('e1000000-0000-4000-8000-000000000006');
SELECT throws_ok($$SELECT pg_temp.make()$$, '42501', 'no_approval_forbidden', 'a member is refused');
SELECT throws_ok($$SELECT pg_temp.make(true)$$, '42501', 'no_approval_forbidden', 'and can not ask either');

-- ── Only what was shown ─────────────────────────────────────────────────────
SELECT pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
SELECT is(pg_temp.make(true), 'open', 'an owner can be offered one');
SELECT is(pg_temp.make(NULL), 'open', 'no answer about checking only never writes');
SELECT is(pg_temp.make(false, jsonb_set(pg_temp.shown(), '{filter}', '{"from":"@"}')), 'changed', 'another filter');
SELECT is(pg_temp.make(false, jsonb_set(pg_temp.shown(), '{action,note}', '"hi"')), 'changed', 'another note');
SELECT is(pg_temp.make(false, jsonb_set(pg_temp.shown(), '{action,to,1}', '"b@nf-test.invalid"')), 'changed', 'another recipient');
SELECT is(pg_temp.make(false, jsonb_set(pg_temp.shown(), '{api_key_id}', to_jsonb(gen_random_uuid()))), 'changed', 'another key');
SELECT is(pg_temp.make(false, NULL), 'changed', 'nothing shown');
SELECT is(pg_temp.make(false, pg_temp.shown(), '{b@nf-test.invalid}'), 'changed', 'an address the automation does not name');
SELECT is(pg_temp.make(false, pg_temp.shown(), '{a@nf-test.invalid}', 'e1000000-0000-4000-8000-000000000012'), 'changed', 'another workspace''s automation');
SELECT is(pg_temp.rules(), 0, 'and none of these wrote a rule');

-- ── A personal mailbox ──────────────────────────────────────────────────────
SELECT is(public.no_approval_rule_from_forward('e1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000014',
    jsonb_set(pg_temp.shown(), '{inbox_id}', '"e1000000-0000-4000-8000-000000000013"'), '{a@nf-test.invalid}', 'x', 25, 'UTC', false)->>'result',
  'changed', 'an owner can not make one for somebody else''s personal mailbox');

-- ── Pause all ───────────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT public.no_approval_pause_all('e1000000-0000-4000-8000-000000000002', true);
SELECT is(pg_temp.make(), 'blocked', 'nothing is made during Pause all');
SELECT public.no_approval_pause_all('e1000000-0000-4000-8000-000000000002', false);

-- ── One narrow rule, once ───────────────────────────────────────────────────
SELECT is(pg_temp.make(false, pg_temp.shown(), '{a@nf-test.invalid}', 'e1000000-0000-4000-8000-000000000002', 'Not/AZone'), 'saved', 'saved, with a zone the database does not know');
SELECT is(pg_temp.make(), 'covered', 'a repeat finds the first');
SELECT is(pg_temp.make(true), 'covered', 'and nothing more is offered');
RESET ROLE;
SELECT results_eq(
  $$SELECT recipients, scope, inbox_ids, daily_limit, time_zone, verified_senders_only, enabled, created_by
      FROM public.no_approval_rules WHERE workspace_id = 'e1000000-0000-4000-8000-000000000002'$$,
  $$VALUES ('{a@nf-test.invalid}'::text[], 'chosen_automations'::text, ARRAY['e1000000-0000-4000-8000-000000000003'::uuid], 25, 'UTC'::text, true, true,
            'e1000000-0000-4000-8000-000000000001'::uuid)$$,
  'one rule: this automation, this inbox, these addresses, verified senders');
SELECT is((SELECT count(*)::int FROM public.system_events WHERE event_type = 'no_approval_rule.created'
            AND payload->>'workspace_id' = 'e1000000-0000-4000-8000-000000000002'), 1, 'logged once');

-- ── The filter is flipped and flipped back ──────────────────────────────────
-- The ordinary save records whatever is there. This is why it is not enough.
DELETE FROM public.no_approval_rules WHERE workspace_id = 'e1000000-0000-4000-8000-000000000002';
UPDATE public.triage_rules SET filter = '{"from":"@"}' WHERE id = 'e1000000-0000-4000-8000-000000000004';
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.make(), 'changed', 'flipped: refused');
RESET ROLE;
SELECT is(pg_temp.rules(), 0, 'and nothing is left to confirm the flipped filter');
UPDATE public.triage_rules SET filter = '{"subject":"x"}' WHERE id = 'e1000000-0000-4000-8000-000000000004';
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.make(), 'saved', 'flipped back: what was shown is what is saved');
RESET ROLE;
UPDATE public.triage_rules SET filter = '{"from":"@"}' WHERE id = 'e1000000-0000-4000-8000-000000000004';
SELECT is(public.no_approval_evaluate('e1000000-0000-4000-8000-000000000004', '{a@nf-test.invalid}')->>'reason', 'coverage_voided',
  'a later flip is not covered');
UPDATE public.triage_rules SET filter = '{"subject":"x"}' WHERE id = 'e1000000-0000-4000-8000-000000000004';

-- ── A rule a person stopped ─────────────────────────────────────────────────
UPDATE public.no_approval_rules SET paused_at = now() WHERE workspace_id = 'e1000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.make(), 'blocked', 'paused after failures: not worked around');
RESET ROLE;
UPDATE public.no_approval_rules SET paused_at = NULL, enabled = false WHERE workspace_id = 'e1000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.make(), 'blocked', 'switched off: not worked around');
RESET ROLE;
UPDATE public.triage_rules SET deleted_at = now() WHERE id = 'e1000000-0000-4000-8000-000000000004';
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.make(), 'changed', 'a removed automation');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
