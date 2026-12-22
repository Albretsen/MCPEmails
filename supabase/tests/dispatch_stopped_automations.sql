-- ============================================================
-- The lifecycle cron wakes the route for stopped automations
-- ============================================================
-- Covers migration 20261222210000_wake_lifecycle_for_stopped_automations.sql.
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(8);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('e3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'stopped-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');
INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('e3a00000-0000-0000-0000-00000000000a', 'stopped-a', 'Stopped A', 'e3000000-0000-0000-0000-000000000001', 'solo');
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, smtp_host)
VALUES ('e3b00000-0000-0000-0000-00000000000b', 'e3a00000-0000-0000-0000-00000000000a',
        'imap', 'one@stopped-test.invalid', 'active', 'imap.stopped-test.invalid', 'smtp.stopped-test.invalid');
INSERT INTO public.api_keys (id, workspace_id, name, key_hash, key_prefix, scopes)
VALUES ('e3c00000-0000-0000-0000-00000000000c', 'e3a00000-0000-0000-0000-00000000000a',
        'stopped key', 'stopped-test-hash', 'mcpe_st', ARRAY['read:email']);
INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes, disabled_reason)
VALUES ('e3d00000-0000-0000-0000-000000000001', 'e3a00000-0000-0000-0000-00000000000a',
        'e3b00000-0000-0000-0000-00000000000b', 'e3c00000-0000-0000-0000-00000000000c',
        'stopped rule', '{"from":"a@stopped-test.invalid"}'::jsonb, '{"type":"mark_read"}'::jsonb, 60,
        'Automatically disabled after 5 consecutive failed runs. Last error: search_failed.');

DELETE FROM public.billing_email_sends;
DELETE FROM public.system_events WHERE event_type = 'automation.auto_disabled';
DELETE FROM vault.secrets WHERE name IN ('app_base_url', 'dispatch_secret');
SELECT vault.create_secret('https://stopped.vault-test.invalid', 'app_base_url');
SELECT vault.create_secret('vault-test-dispatch-secret', 'dispatch_secret');

-- Requests one cron tick queues.
CREATE FUNCTION pg_temp.tick() RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE before_n bigint; after_n bigint;
BEGIN
  SELECT count(*) INTO before_n FROM net.http_request_queue WHERE url LIKE 'https://stopped.vault-test.invalid/%';
  PERFORM public.dispatch_billing_lifecycle('send');
  SELECT count(*) INTO after_n FROM net.http_request_queue WHERE url LIKE 'https://stopped.vault-test.invalid/%';
  RETURN after_n - before_n;
END $$;

SELECT is(pg_temp.tick(), 0::bigint, 'nothing waiting and nothing stopped: no request');

INSERT INTO public.system_events (event_type, payload, created_at)
VALUES ('automation.auto_disabled',
        '{"rule_id":"e3d00000-0000-0000-0000-000000000001","workspace_id":"e3a00000-0000-0000-0000-00000000000a"}',
        now() - interval '10 minutes');
SELECT is(pg_temp.tick(), 0::bigint, 'stopped 10 minutes ago: still settling');

UPDATE public.system_events SET created_at = now() - interval '45 minutes' WHERE event_type = 'automation.auto_disabled';
SELECT is(pg_temp.tick(), 1::bigint, 'stopped 45 minutes ago with no email waiting: the route is called');

UPDATE public.triage_rules SET enabled = true WHERE id = 'e3d00000-0000-0000-0000-000000000001';
SELECT is(pg_temp.tick(), 0::bigint, 'switched back on: no request');
UPDATE public.triage_rules SET enabled = false,
       disabled_reason = 'Automatically disabled after 5 consecutive failed runs. Last error: search_failed.'
 WHERE id = 'e3d00000-0000-0000-0000-000000000001';

INSERT INTO public.billing_email_sends (workspace_id, user_id, recipient, template, scope_key, period_start, send_after, sent_at, created_at)
VALUES ('e3a00000-0000-0000-0000-00000000000a', 'e3000000-0000-0000-0000-000000000001', 'stopped-owner@rls-test.invalid',
        'automation_switched_off', 'stopped-test', now(), now(), now(), now() - interval '5 minutes');
SELECT is(pg_temp.tick(), 0::bigint, 'already told: no request');

UPDATE public.billing_email_sends SET created_at = now() - interval '3 hours' WHERE scope_key = 'stopped-test';
SELECT is(pg_temp.tick(), 0::bigint, 'told less than a day ago: a later stop waits');

UPDATE public.billing_email_sends SET created_at = now() - interval '25 hours' WHERE scope_key = 'stopped-test';
SELECT is(pg_temp.tick(), 1::bigint, 'told over a day ago: a later stop is due');

UPDATE public.inboxes SET deleted_at = now() WHERE id = 'e3b00000-0000-0000-0000-00000000000b';
SELECT is(pg_temp.tick(), 0::bigint, 'inbox removed: no request');

SELECT * FROM finish();
ROLLBACK;
