-- ============================================================
-- Held sends on chosen-people mailboxes never go to Slack
-- ============================================================
-- Covers 20261201230000_approval_slack_chosen_people.sql:
--   * approval_slack_shareable(): everyone-shared company mailboxes yes;
--     chosen-people company and personal mailboxes and unknown sends no;
--   * a Slack link cannot be minted for a send that is not shareable, an
--     email link still can;
--   * only the service role may call the helper.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(12);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('e1400000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'slackcp-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('e1400000-0000-4000-8000-000000000002', 'slackcp-a', 'Slack chosen', 'e1400000-0000-4000-8000-000000000001', 'solo');

-- 10 everyone-shared company, 11 chosen-people company, 12 personal.
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, owner_user_id, visibility) VALUES
  ('e1400000-0000-4000-8000-000000000010', 'e1400000-0000-4000-8000-000000000002', 'imap', 'all@slackcp-test.invalid',
   'active', 'imap.slackcp-test.invalid', 'e1400000-0000-4000-8000-000000000001', 'company'),
  ('e1400000-0000-4000-8000-000000000011', 'e1400000-0000-4000-8000-000000000002', 'imap', 'chosen@slackcp-test.invalid',
   'active', 'imap.slackcp-test.invalid', 'e1400000-0000-4000-8000-000000000001', 'company'),
  ('e1400000-0000-4000-8000-000000000012', 'e1400000-0000-4000-8000-000000000002', 'imap', 'mine@slackcp-test.invalid',
   'active', 'imap.slackcp-test.invalid', 'e1400000-0000-4000-8000-000000000001', 'private');

-- Chosen people: no everyone level, one person row.
INSERT INTO public.inbox_access (inbox_id, user_id, access)
VALUES ('e1400000-0000-4000-8000-000000000011', 'e1400000-0000-4000-8000-000000000001', 'send');
UPDATE public.inboxes SET everyone_access = NULL WHERE id = 'e1400000-0000-4000-8000-000000000011';

SELECT is(
  (SELECT everyone_access FROM public.inboxes WHERE id = 'e1400000-0000-4000-8000-000000000011'),
  NULL,
  'fixture: the chosen-people mailbox has no everyone level'
);

INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
VALUES ('e1400000-0000-4000-8000-000000000005', 'e1400000-0000-4000-8000-000000000002',
        'e1400000-0000-4000-8000-000000000001', 'Key', 'mcpe_test', 'slackcp-hash', '{send:email}');

CREATE FUNCTION pg_temp.hold(p_id uuid, p_inbox uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.send_approvals (id, workspace_id, inbox_id, api_key_id, operation, summary, payload, status, expires_at)
  VALUES (p_id, 'e1400000-0000-4000-8000-000000000002', p_inbox, 'e1400000-0000-4000-8000-000000000005',
          'email_send', '{}'::jsonb, '{}'::jsonb, 'pending', now() + interval '1 day');
$$;

SELECT pg_temp.hold('e1500000-0000-4000-8000-000000000001', 'e1400000-0000-4000-8000-000000000010');
SELECT pg_temp.hold('e1500000-0000-4000-8000-000000000002', 'e1400000-0000-4000-8000-000000000011');
SELECT pg_temp.hold('e1500000-0000-4000-8000-000000000003', 'e1400000-0000-4000-8000-000000000012');

SELECT ok(public.approval_slack_shareable('e1500000-0000-4000-8000-000000000001'), 'everyone-shared company mailbox: Slack allowed');
SELECT ok(NOT public.approval_slack_shareable('e1500000-0000-4000-8000-000000000002'), 'chosen-people company mailbox: no Slack');
SELECT ok(NOT public.approval_slack_shareable('e1500000-0000-4000-8000-000000000003'), 'personal mailbox: no Slack');
SELECT ok(NOT public.approval_slack_shareable('e1500000-0000-4000-8000-0000000000ff'), 'unknown send: no Slack');

SELECT lives_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1500000-0000-4000-8000-000000000001', 'e1400000-0000-4000-8000-000000000002', NULL,
            'slack', repeat('1', 64), now() + interval '1 day')$$,
  'a Slack link for an everyone-shared mailbox'
);
SELECT throws_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1500000-0000-4000-8000-000000000002', 'e1400000-0000-4000-8000-000000000002', NULL,
            'slack', repeat('2', 64), now() + interval '1 day')$$,
  '42501', NULL,
  'no Slack link for a chosen-people mailbox'
);
SELECT throws_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1500000-0000-4000-8000-000000000003', 'e1400000-0000-4000-8000-000000000002', NULL,
            'slack', repeat('3', 64), now() + interval '1 day')$$,
  '42501', NULL,
  'no Slack link for a personal mailbox'
);
SELECT lives_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1500000-0000-4000-8000-000000000002', 'e1400000-0000-4000-8000-000000000002', 'e1400000-0000-4000-8000-000000000001',
            'email', repeat('4', 64), now() + interval '1 day')$$,
  'an email link for a chosen-people mailbox still works'
);
SELECT throws_ok(
  $$UPDATE public.approval_links SET approval_id = 'e1500000-0000-4000-8000-000000000002'
     WHERE token_hash = repeat('1', 64)$$,
  '42501', NULL,
  'a Slack link cannot be moved onto a chosen-people send'
);

-- Turning a mailbox to chosen people takes Slack away from its sends.
UPDATE public.inboxes SET everyone_access = NULL WHERE id = 'e1400000-0000-4000-8000-000000000010';
SELECT ok(NOT public.approval_slack_shareable('e1500000-0000-4000-8000-000000000001'), 'a mailbox narrowed to chosen people: no Slack');

SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$SELECT public.approval_slack_shareable('e1500000-0000-4000-8000-000000000001')$$,
  '42501', NULL,
  'a signed-in user cannot call the helper'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
