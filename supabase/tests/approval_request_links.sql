-- Approve held sends from email or Slack (MCPE-12): the claim, the links table,
-- the Slack webhook guard, and the audit row every decision writes.
BEGIN;
SELECT plan(20);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('e1200000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'links-owner@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}'),
  ('e1200000-0000-4000-8000-000000000009', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'links-member@rls-test.invalid', 'x', now(), now(), now(), '{"provider":"email"}', '{}');

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan)
VALUES ('e1200000-0000-4000-8000-000000000002', 'links-a', 'Links', 'e1200000-0000-4000-8000-000000000001', 'solo');

INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('e1200000-0000-4000-8000-000000000002', 'e1200000-0000-4000-8000-000000000009', 'member')
ON CONFLICT DO NOTHING;

-- A company mailbox shared with everyone: the only kind (with no mailbox)
-- that may get a Slack link (20261201230000).
INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, imap_host, visibility)
VALUES ('e1200000-0000-4000-8000-000000000003', 'e1200000-0000-4000-8000-000000000002', 'imap',
        'l@links-test.invalid', 'active', 'imap.links-test.invalid', 'company');

INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
VALUES ('e1200000-0000-4000-8000-000000000005', 'e1200000-0000-4000-8000-000000000002',
        'e1200000-0000-4000-8000-000000000001', 'Key', 'mcpe_test', 'links-hash', '{send:email}');

INSERT INTO public.triage_rules (id, workspace_id, inbox_id, api_key_id, name, filter, action, interval_minutes)
VALUES ('e1200000-0000-4000-8000-000000000004', 'e1200000-0000-4000-8000-000000000002',
        'e1200000-0000-4000-8000-000000000003', 'e1200000-0000-4000-8000-000000000005', 'Rule',
        '{"subject":"x"}'::jsonb, '{"type":"forward","to":["a@links-test.invalid"]}'::jsonb, 60);

CREATE FUNCTION pg_temp.hold(p_id uuid, p_created interval, p_ttl interval, p_rule uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.send_approvals (id, workspace_id, inbox_id, api_key_id, operation, summary, payload, status, created_at, expires_at, triage_rule_id)
  VALUES (p_id, 'e1200000-0000-4000-8000-000000000002', 'e1200000-0000-4000-8000-000000000003', 'e1200000-0000-4000-8000-000000000005',
          CASE WHEN p_rule IS NULL THEN 'email_send' ELSE 'email_forward' END, '{}'::jsonb, '{}'::jsonb, 'pending',
          now() + p_created, now() + p_created + p_ttl, p_rule);
$$;

-- Rows that were pending before the migration were stamped, so a fresh claim
-- only sees what is held from now on.
SELECT pg_temp.hold('e1300000-0000-4000-8000-000000000001', '-1 minute', '24 hours');
SELECT pg_temp.hold('e1300000-0000-4000-8000-000000000002', '-2 minutes', '24 hours');
SELECT pg_temp.hold('e1300000-0000-4000-8000-000000000003', '-1 minute', '24 hours', 'e1200000-0000-4000-8000-000000000004');
SELECT pg_temp.hold('e1300000-0000-4000-8000-000000000004', '-2 days', '7 days');
SELECT pg_temp.hold('e1300000-0000-4000-8000-000000000005', '-2 hours', '1 hour');

SELECT is(
  (SELECT count(*) FROM public.claim_approval_request_notices(100) c WHERE c.workspace_id = 'e1200000-0000-4000-8000-000000000002'),
  2::bigint,
  'the claim takes new held sends: not a rule forward, not a stale one, not an expired one'
);
SELECT ok(
  (SELECT request_notice_at IS NOT NULL FROM public.send_approvals WHERE id = 'e1300000-0000-4000-8000-000000000001'),
  'a claimed row is stamped'
);
SELECT ok(
  (SELECT request_notice_at IS NULL FROM public.send_approvals WHERE id = 'e1300000-0000-4000-8000-000000000003'),
  'a rule forward is left to its own notices'
);
SELECT is(
  (SELECT count(*) FROM public.claim_approval_request_notices(100) c WHERE c.workspace_id = 'e1200000-0000-4000-8000-000000000002'),
  0::bigint,
  'a second claim gets nothing'
);
SELECT is(
  (SELECT revision FROM public.send_approvals WHERE id = 'e1300000-0000-4000-8000-000000000001'),
  1,
  'claiming does not bump the revision a reviewer approves'
);

-- Links: hashed, one person per email link, Slack links may have no person.
SELECT lives_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1300000-0000-4000-8000-000000000001', 'e1200000-0000-4000-8000-000000000002', 'e1200000-0000-4000-8000-000000000001',
            'email', repeat('a', 64), now() + interval '1 day')$$,
  'an email link for one person'
);
SELECT lives_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1300000-0000-4000-8000-000000000001', 'e1200000-0000-4000-8000-000000000002', NULL,
            'slack', repeat('b', 64), now() + interval '1 day')$$,
  'a Slack link with no person'
);
SELECT throws_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1300000-0000-4000-8000-000000000001', 'e1200000-0000-4000-8000-000000000002', NULL,
            'email', repeat('c', 64), now() + interval '1 day')$$,
  '23514', NULL,
  'an email link must name its person'
);
SELECT throws_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1300000-0000-4000-8000-000000000001', 'e1200000-0000-4000-8000-000000000002', 'e1200000-0000-4000-8000-000000000001',
            'email', 'not-a-hash', now() + interval '1 day')$$,
  '23514', NULL,
  'only a hash is stored'
);
SELECT throws_ok(
  $$INSERT INTO public.approval_links (approval_id, workspace_id, user_id, channel, token_hash, expires_at)
    VALUES ('e1300000-0000-4000-8000-000000000001', 'e1200000-0000-4000-8000-000000000002', 'e1200000-0000-4000-8000-000000000001',
            'email', repeat('a', 64), now() + interval '1 day')$$,
  '23505', NULL,
  'a token hash is unique'
);

-- Slack: only Slack's webhook host.
SELECT lives_ok(
  $$INSERT INTO public.workspace_slack_settings (workspace_id, webhook_url)
    VALUES ('e1200000-0000-4000-8000-000000000002', 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX')$$,
  'a Slack webhook URL is accepted'
);
SELECT throws_ok(
  $$UPDATE public.workspace_slack_settings SET webhook_url = 'https://evil.example/services/T000/B000/XXXXXXXX'
    WHERE workspace_id = 'e1200000-0000-4000-8000-000000000002'$$,
  '23514', NULL,
  'any other host is refused'
);

-- Nobody but the service role reads either table.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"e1200000-0000-4000-8000-000000000001","role":"authenticated"}';
SELECT throws_ok($$SELECT count(*) FROM public.approval_links$$, '42501', NULL, 'a signed-in user cannot read links');
SELECT throws_ok($$SELECT count(*) FROM public.workspace_slack_settings$$, '42501', NULL, 'or the Slack webhook');
SELECT throws_ok($$SELECT * FROM public.claim_approval_request_notices(1)$$, '42501', NULL, 'or claim');
RESET ROLE;

-- Audit: a person's decision is recorded with where it came from.
UPDATE public.send_approvals
SET status = 'approved', decided_at = now(), decided_by = 'e1200000-0000-4000-8000-000000000001', decided_via = 'email'
WHERE id = 'e1300000-0000-4000-8000-000000000001';
SELECT is(
  (SELECT details->>'via' || ':' || (details->>'decision') FROM public.workspace_audit_events
    WHERE kind = 'approval_decided' AND target = 'e1300000-0000-4000-8000-000000000001'),
  'email:approve',
  'an email approval is audited with its surface'
);
SELECT is(
  (SELECT actor_user_id FROM public.workspace_audit_events
    WHERE kind = 'approval_decided' AND target = 'e1300000-0000-4000-8000-000000000001'),
  'e1200000-0000-4000-8000-000000000001'::uuid,
  'and with who decided'
);

UPDATE public.send_approvals
SET status = 'rejected', decided_at = now(), decided_by = 'e1200000-0000-4000-8000-000000000001', decided_via = 'slack'
WHERE id = 'e1300000-0000-4000-8000-000000000002';
SELECT is(
  (SELECT details->>'via' || ':' || (details->>'decision') FROM public.workspace_audit_events
    WHERE kind = 'approval_decided' AND target = 'e1300000-0000-4000-8000-000000000002'),
  'slack:reject',
  'a Slack rejection is audited'
);

-- Expiry is nobody's decision.
UPDATE public.send_approvals SET status = 'expired', decided_at = now()
WHERE id = 'e1300000-0000-4000-8000-000000000005';
SELECT is(
  (SELECT count(*) FROM public.workspace_audit_events WHERE target = 'e1300000-0000-4000-8000-000000000005'),
  0::bigint,
  'an expiry writes no audit row'
);

-- The older kinds survive the rebuilt constraint.
SELECT lives_ok(
  $$INSERT INTO public.workspace_audit_events (workspace_id, actor_user_id, kind)
    VALUES ('e1200000-0000-4000-8000-000000000002', 'e1200000-0000-4000-8000-000000000001', 'approval_window_changed')$$,
  'existing audit kinds are still accepted'
);

SELECT * FROM finish();
ROLLBACK;
