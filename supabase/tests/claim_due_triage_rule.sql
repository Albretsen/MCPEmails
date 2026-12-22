-- ============================================================
-- One atomic claim hands a dispatcher worker its next due rule
-- ============================================================
-- Covers migration 20261222230000_claim_due_triage_rule.sql.
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(16);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('e4000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'claim-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');
INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('e4a00000-0000-0000-0000-00000000000a', 'claim-a', 'Claim A', 'e4000000-0000-0000-0000-000000000001', 'solo');
-- Boxes 1, 2 and 3 share a host (written in two cases); box 4 is elsewhere.
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, smtp_host)
SELECT ('e4b00000-0000-0000-0000-00000000000' || n)::uuid, 'e4a00000-0000-0000-0000-00000000000a',
       'imap', 'box' || n || '@claim-test.invalid', 'active',
       CASE n WHEN 4 THEN 'imap.other.invalid' WHEN 3 THEN 'IMAP.shared.invalid' ELSE 'imap.shared.invalid' END,
       'smtp.claim-test.invalid'
  FROM generate_series(1, 4) n;
INSERT INTO public.api_keys (id, workspace_id, name, key_hash, key_prefix, scopes)
VALUES ('e4c00000-0000-0000-0000-00000000000c', 'e4a00000-0000-0000-0000-00000000000a',
        'claim key', 'claim-test-hash', 'mcpe_cl', ARRAY['read:email']);

-- name: <box>-<how overdue>. The oldest is on box 1, then 2, 1, 3, 4.
INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes)
SELECT ('e4d00000-0000-0000-0000-00000000000' || n)::uuid, 'e4a00000-0000-0000-0000-00000000000a',
       ('e4b00000-0000-0000-0000-00000000000' || box)::uuid, 'e4c00000-0000-0000-0000-00000000000c',
       'claim rule ' || n, '{"from":"a@claim-test.invalid"}'::jsonb, '{"type":"mark_read"}'::jsonb, 15
  FROM (VALUES (1, 1), (2, 2), (3, 1), (4, 3), (5, 4)) v(n, box);

CREATE FUNCTION pg_temp.reset() RETURNS void LANGUAGE sql AS $$
  UPDATE public.triage_rules
     SET enabled = true, deleted_at = NULL, running_since = NULL, paused_reason = NULL, paused_until = NULL,
         next_run_at = now() - make_interval(mins => 60 - right(name, 1)::int)
   WHERE workspace_id = 'e4a00000-0000-0000-0000-00000000000a';
$$;
-- Last digit of the claimed rule, or NULL.
CREATE FUNCTION pg_temp.claim(box int DEFAULT NULL, per_host int DEFAULT 4) RETURNS text LANGUAGE sql AS $$
  SELECT right(name, 1) FROM public.claim_due_triage_rule(
    CASE WHEN box IS NULL THEN NULL ELSE ('e4b00000-0000-0000-0000-00000000000' || box)::uuid END, per_host);
$$;
CREATE FUNCTION pg_temp.finish(n int) RETURNS void LANGUAGE sql AS $$
  UPDATE public.triage_rules SET running_since = NULL, next_run_at = now() + interval '15 minutes'
   WHERE id = ('e4d00000-0000-0000-0000-00000000000' || n)::uuid;
$$;

-- No other rule may be due.
UPDATE public.triage_rules SET enabled = false WHERE workspace_id <> 'e4a00000-0000-0000-0000-00000000000a';

SELECT pg_temp.reset();
SELECT is(pg_temp.claim(), '1', 'the oldest due rule goes first');
SELECT isnt((SELECT running_since FROM public.triage_rules WHERE name = 'claim rule 1'), NULL, 'and holds a lease');
SELECT is(pg_temp.claim(), '2', 'then the next oldest');
SELECT is(pg_temp.claim(), '4', 'rule 3 waits: its mailbox already has a run');
SELECT is(pg_temp.claim(), '5', 'then the last idle mailbox');
SELECT is(pg_temp.claim(1), NULL, 'a preference does not get past a busy mailbox');

SELECT pg_temp.finish(1);
SELECT is(pg_temp.claim(), '3', 'a finished run frees its mailbox');

SELECT pg_temp.reset();
SELECT is(pg_temp.claim(4), '5', 'the preferred mailbox goes first');
SELECT pg_temp.finish(5);
SELECT is(pg_temp.claim(4), '1', 'with nothing due there, the oldest goes');

SELECT pg_temp.reset();
SELECT pg_temp.claim(NULL, 2), pg_temp.claim(NULL, 2);
SELECT is(pg_temp.claim(3, 2), '5', 'two runs on a host capped at two: its third mailbox waits, other hosts do not');

SELECT pg_temp.reset();
UPDATE public.triage_rules SET enabled = false WHERE name = 'claim rule 1';
UPDATE public.triage_rules SET deleted_at = now() WHERE name = 'claim rule 2';
UPDATE public.triage_rules SET next_run_at = now() + interval '1 minute' WHERE name = 'claim rule 3';
UPDATE public.triage_rules SET paused_reason = 'plan_limit', paused_until = now() + interval '1 day' WHERE name = 'claim rule 4';
UPDATE public.triage_rules SET paused_reason = 'plan_limit', paused_until = now() - interval '1 minute' WHERE name = 'claim rule 5';
SELECT is(pg_temp.claim(), '5', 'off, deleted, not due and paused rules are left alone; a pause that has passed is not');
SELECT is((SELECT paused_reason FROM public.triage_rules WHERE name = 'claim rule 5'), NULL, 'and that pause is cleared');
SELECT is(pg_temp.claim(), NULL, 'nothing left');

SELECT ok(NOT has_function_privilege('authenticated', 'public.claim_due_triage_rule(uuid, integer)', 'EXECUTE'), 'members cannot claim');
SELECT ok(has_function_privilege('service_role', 'public.claim_due_triage_rule(uuid, integer)', 'EXECUTE'), 'the server can');

SELECT ok(pg_get_functiondef('public.dispatch_triage_rules()'::regprocedure) LIKE '%c_max_requests constant integer := 12;%',
          'the cron function may start twelve workers');

SELECT * FROM finish();
ROLLBACK;
