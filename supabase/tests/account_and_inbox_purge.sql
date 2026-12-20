-- ============================================================
-- 30-day purge of deleted accounts and disconnected inboxes
-- (migration 20261030130000_account_and_inbox_purge)
-- ============================================================
--   * the auth.users app_metadata stamp reaches public.users.deleted_at, and
--     removing it (an undo by hand) clears it; a browser session cannot set it;
--   * dry run (the default) counts and logs, and erases nothing;
--   * a real run erases an account deleted 40 days ago: activity log, auth log,
--     workspaces, inboxes, queued mail, the auth user; scrubs its support
--     ticket; writes one anonymous tally row;
--   * it leaves alone an account deleted 10 days ago and a restored account;
--   * signup_scoreboard() total does not drop;
--   * disconnected inboxes go after 30 days, not before, and not in dry run.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(41);

-- ── Seed ────────────────────────────────────────────────────────────────────
-- p1: deleted 40 days ago (purged)      p2: deleted 10 days ago (kept)
-- p3: deleted 40 days ago, restored (still a member somewhere: kept)
-- p4: live, owns a workspace with disconnected inboxes

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  ('a8000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'gone@purge.invalid', 'x', now(), now() - interval '200 days', now(), '{"provider":"email"}', '{}'),
  ('a8000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'recent@purge.invalid', 'x', now(), now() - interval '100 days', now(), '{"provider":"email"}', '{}'),
  ('a8000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'restored@purge.invalid', 'x', now(), now() - interval '100 days', now(), '{"provider":"email"}', '{}'),
  ('a8000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'live@purge.invalid', 'x', now(), now() - interval '100 days', now(), '{"provider":"email"}', '{}')
ON CONFLICT DO NOTHING;

INSERT INTO public.users (id, email, display_name, created_at) VALUES
  ('a8000000-0000-0000-0000-000000000001', 'gone@purge.invalid', 'Gone', now() - interval '200 days'),
  ('a8000000-0000-0000-0000-000000000002', 'recent@purge.invalid', 'Recent', now() - interval '100 days'),
  ('a8000000-0000-0000-0000-000000000003', 'restored@purge.invalid', 'Restored', now() - interval '100 days'),
  ('a8000000-0000-0000-0000-000000000004', 'live@purge.invalid', 'Live', now() - interval '100 days')
ON CONFLICT DO NOTHING;

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan, deleted_at) VALUES
  ('a8a00000-0000-0000-0000-000000000001', 'purge-gone', 'Gone WS', 'a8000000-0000-0000-0000-000000000001', 'free', now() - interval '40 days'),
  ('a8a00000-0000-0000-0000-000000000002', 'purge-recent', 'Recent WS', 'a8000000-0000-0000-0000-000000000002', 'free', now() - interval '10 days'),
  ('a8a00000-0000-0000-0000-000000000004', 'purge-live', 'Live WS', 'a8000000-0000-0000-0000-000000000004', 'free', NULL)
ON CONFLICT DO NOTHING;

-- Two historical days per workspace, independent of raw log retention.
INSERT INTO public.growth_activity_daily
  (day, workspace_id, calls, successes, errors, rate_limited, value_successes, session_starts, last_call_at)
SELECT current_date - age_days, w.id, 1, 1, 0, 0, 0, 1, now() - age_days * interval '1 day'
FROM public.workspaces w CROSS JOIN (VALUES (50), (51)) AS days(age_days)
WHERE w.id IN ('a8a00000-0000-0000-0000-000000000001', 'a8a00000-0000-0000-0000-000000000002',
               'a8a00000-0000-0000-0000-000000000004');

-- p3 is still a member of p4's workspace.
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('a8a00000-0000-0000-0000-000000000004', 'a8000000-0000-0000-0000-000000000004', 'owner'),
  ('a8a00000-0000-0000-0000-000000000004', 'a8000000-0000-0000-0000-000000000003', 'member')
ON CONFLICT DO NOTHING;

INSERT INTO public.inboxes (id, workspace_id, provider, email_address, status, deleted_at) VALUES
  ('a8100000-0000-0000-0000-000000000001', 'a8a00000-0000-0000-0000-000000000001', 'imap', 'g1@purge.invalid', 'revoked', now() - interval '40 days'),
  ('a8100000-0000-0000-0000-000000000041', 'a8a00000-0000-0000-0000-000000000004', 'imap', 'old@purge.invalid', 'revoked', now() - interval '40 days'),
  ('a8100000-0000-0000-0000-000000000042', 'a8a00000-0000-0000-0000-000000000004', 'imap', 'new@purge.invalid', 'revoked', now() - interval '10 days'),
  ('a8100000-0000-0000-0000-000000000043', 'a8a00000-0000-0000-0000-000000000004', 'imap', 'live@purge.invalid', 'active', NULL)
ON CONFLICT DO NOTHING;

INSERT INTO public.activity_log (workspace_id, inbox_id, tool_name, status, created_at) VALUES
  ('a8a00000-0000-0000-0000-000000000001', 'a8100000-0000-0000-0000-000000000001', 'email_search', 'success', now() - interval '50 days'),
  ('a8a00000-0000-0000-0000-000000000004', 'a8100000-0000-0000-0000-000000000041', 'email_search', 'success', now() - interval '50 days');

INSERT INTO public.auth_logs (user_id, workspace_id, event_type) VALUES
  ('a8000000-0000-0000-0000-000000000001', 'a8a00000-0000-0000-0000-000000000001', 'token_refreshed');

INSERT INTO public.support_tickets (id, user_id, email, category, subject, message, source) VALUES
  ('a8f00000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000001', 'gone@purge.invalid',
   'connect', 'Cannot connect', 'My password is hunter2.', 'form_signed_in');

-- p1 paid once through Stripe; its signup event holds the address.
INSERT INTO public.user_billing (user_id, stripe_customer_id) VALUES
  ('a8000000-0000-0000-0000-000000000001', 'cus_purgetest1')
ON CONFLICT (user_id) DO UPDATE SET stripe_customer_id = EXCLUDED.stripe_customer_id;
INSERT INTO public.system_events (event_type, payload, status, processed_at) VALUES
  ('user.signup', jsonb_build_object('user_id', 'a8000000-0000-0000-0000-000000000001', 'email', 'gone@purge.invalid'), 'sent', now()),
  ('user.signup', jsonb_build_object('user_id', 'a8000000-0000-0000-0000-000000000004', 'email', 'live@purge.invalid'), 'sent', now());

-- What DELETE /api/user/delete-account leaves behind for p1 and p2 (and for
-- p3 before it was restored): every owned workspace soft-deleted, including
-- the one signup provisions, and no membership anywhere.
UPDATE public.workspaces SET deleted_at = coalesce(deleted_at, now() - interval '40 days')
WHERE owner_id IN ('a8000000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000002',
                   'a8000000-0000-0000-0000-000000000003');
DELETE FROM public.workspace_members
WHERE user_id IN ('a8000000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000002')
   OR (user_id = 'a8000000-0000-0000-0000-000000000003' AND workspace_id <> 'a8a00000-0000-0000-0000-000000000004');

-- ── 1. The deleted_at stamp ─────────────────────────────────────────────────

UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('deleted_at', (now() - interval '40 days')::text, 'deleted_locale', 'nb')
WHERE id = 'a8000000-0000-0000-0000-000000000001';
UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('deleted_at', (now() - interval '40 days')::text)
WHERE id = 'a8000000-0000-0000-0000-000000000003';
UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('deleted_at', (now() - interval '10 days')::text)
WHERE id = 'a8000000-0000-0000-0000-000000000002';

SELECT ok((SELECT deleted_at < now() - interval '39 days' FROM public.users WHERE id = 'a8000000-0000-0000-0000-000000000001'),
  'the app_metadata stamp reaches public.users.deleted_at');

UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data - 'deleted_at'
WHERE id = 'a8000000-0000-0000-0000-000000000003';
SELECT is((SELECT deleted_at FROM public.users WHERE id = 'a8000000-0000-0000-0000-000000000003'),
  NULL::timestamptz, 'removing the stamp (an undo by hand) clears it');
-- Put it back: the membership alone must keep p3 safe.
UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('deleted_at', (now() - interval '40 days')::text)
WHERE id = 'a8000000-0000-0000-0000-000000000003';

SELECT throws_ok($$
  SET LOCAL request.jwt.claim.sub = 'a8000000-0000-0000-0000-000000000004';
  SET LOCAL request.jwt.claims = '{"sub":"a8000000-0000-0000-0000-000000000004","role":"authenticated"}';
  SET LOCAL ROLE authenticated;
  UPDATE public.users SET deleted_at = now() WHERE id = 'a8000000-0000-0000-0000-000000000004';
$$, '42501', NULL, 'a browser session cannot stamp deleted_at');
RESET ROLE;

-- ── 2. Dry run (the default) ────────────────────────────────────────────────

-- 20261208150000 turned the purge on for real; the dry run still has to work.
SELECT is((SELECT dry_run FROM public.retention_purge_settings), false, 'the purge is on for real');
UPDATE public.retention_purge_settings SET dry_run = true;

CREATE TEMP TABLE before_score AS SELECT total, internal_excluded FROM public.signup_scoreboard();

SELECT is((public.purge_deleted_accounts() ->> 'candidates')::int >= 1, true, 'dry run finds the account');
SELECT is((SELECT count(*)::int FROM auth.users WHERE id = 'a8000000-0000-0000-0000-000000000001'),
  1, 'dry run erases nothing');
SELECT is((SELECT count(*)::int FROM public.growth_activity_daily
           WHERE workspace_id = 'a8a00000-0000-0000-0000-000000000001'), 2, 'dry run preserves daily summaries');
SELECT is((public.purge_disconnected_inboxes() ->> 'purged')::int, 0, 'dry run deletes no inbox');
SELECT is((SELECT count(*)::int FROM public.system_events
           WHERE event_type IN ('retention.account_purge', 'retention.inbox_purge')
             AND (payload ->> 'dry_run')::boolean), 2, 'both dry runs are logged');

-- ── 3. Real run ─────────────────────────────────────────────────────────────

UPDATE public.retention_purge_settings SET dry_run = false;

SELECT lives_ok($$ SELECT public.purge_deleted_accounts() $$, 'the account purge runs');

SELECT is((SELECT count(*)::int FROM auth.users WHERE id = 'a8000000-0000-0000-0000-000000000001'), 0, 'the auth user is gone');
SELECT is((SELECT count(*)::int FROM public.users WHERE id = 'a8000000-0000-0000-0000-000000000001'), 0, 'public.users follows');
SELECT is((SELECT count(*)::int FROM public.workspaces WHERE id = 'a8a00000-0000-0000-0000-000000000001'), 0, 'its workspace is gone');
SELECT is((SELECT count(*)::int FROM public.inboxes WHERE id = 'a8100000-0000-0000-0000-000000000001'), 0, 'its inbox is gone');
SELECT is((SELECT count(*)::int FROM public.activity_log WHERE workspace_id = 'a8a00000-0000-0000-0000-000000000001'), 0, 'its activity log is gone');
SELECT is((SELECT count(*)::int FROM public.growth_activity_daily
           WHERE workspace_id = 'a8a00000-0000-0000-0000-000000000001'), 0, 'scheduled purge removes all daily summaries');
SELECT is((SELECT count(*)::int FROM public.auth_logs WHERE workspace_id = 'a8a00000-0000-0000-0000-000000000001'
             OR user_id = 'a8000000-0000-0000-0000-000000000001'), 0, 'its auth log is gone');
SELECT is((SELECT email || '|' || subject || '|' || message FROM public.support_tickets WHERE id = 'a8f00000-0000-0000-0000-000000000001'),
  'deleted@invalid|[deleted]|[deleted]', 'its support ticket is scrubbed, the ref stays');
SELECT is((SELECT count(*)::int FROM public.deleted_account_tally WHERE deleted_at < now() - interval '39 days'), 1, 'one tally row');

SELECT is((SELECT count(*)::int FROM public.users WHERE id = 'a8000000-0000-0000-0000-000000000002'), 1, 'an account deleted 10 days ago stays');
SELECT is((SELECT count(*)::int FROM public.growth_activity_daily
           WHERE workspace_id = 'a8a00000-0000-0000-0000-000000000002'), 2, 'summaries survive the recovery period');
SELECT is((SELECT count(*)::int FROM public.users WHERE id = 'a8000000-0000-0000-0000-000000000003'), 1, 'a restored account (still a member) stays');

SELECT is((SELECT total FROM public.signup_scoreboard()), (SELECT total FROM before_score), 'the signup total does not drop');

SELECT is((SELECT count(*)::int FROM public.system_events WHERE event_type = 'user.signup' AND payload ->> 'email' = 'gone@purge.invalid'),
  0, 'its signup event (with the address) is gone');
SELECT ok((SELECT count(*)::int FROM public.system_events WHERE event_type = 'user.signup' AND payload ->> 'email' = 'live@purge.invalid') > 0,
  'a live account keeps its signup event');
SELECT is((SELECT email || '|' || locale || '|' || source || '|' || status || '|' || array_to_string(stripe_customer_ids, ',')
           FROM public.account_erasure_notices WHERE email = 'gone@purge.invalid'),
  'gone@purge.invalid|nb|purge|pending|cus_purgetest1', 'an erasure notice is queued with address, language and Stripe customer');

-- ── 3b. Support erasure (erase_account_now) ─────────────────────────────────

SELECT throws_ok($$ SELECT public.erase_account_now('a8000000-0000-0000-0000-000000000004') $$,
  'P0001', NULL, 'a live account cannot be erased now');
SELECT throws_ok($$ SELECT public.erase_account_now('a8000000-0000-0000-0000-000000000003') $$,
  'P0001', NULL, 'a restored account (still a member) cannot be erased now');
SELECT lives_ok($$ SELECT public.erase_account_now('a8000000-0000-0000-0000-000000000002') $$,
  'an account deleted 10 days ago is erased at once on request');
SELECT is((SELECT count(*)::int FROM auth.users WHERE id = 'a8000000-0000-0000-0000-000000000002'), 0, 'its auth user is gone');
SELECT is((SELECT count(*)::int FROM public.growth_activity_daily
           WHERE workspace_id = 'a8a00000-0000-0000-0000-000000000002'), 0, 'support erasure removes all daily summaries');
SELECT is((SELECT source FROM public.account_erasure_notices WHERE email = 'recent@purge.invalid'), 'support', 'its notice says support');
SELECT is((SELECT count(*)::int FROM public.growth_activity_daily
           WHERE workspace_id = 'a8a00000-0000-0000-0000-000000000004'), 2, 'the live workspace keeps its daily summaries');

-- ── 3c. Notice claims ───────────────────────────────────────────────────────

SELECT is((SELECT count(*)::int FROM public.claim_account_erasure_notices(10)), 2, 'the dispatcher claims both notices');
SELECT is((SELECT count(*)::int FROM public.claim_account_erasure_notices(10)), 0, 'a claimed notice is not handed out twice');

-- ── 4. Disconnected inboxes ─────────────────────────────────────────────────

SELECT lives_ok($$ SELECT public.purge_disconnected_inboxes() $$, 'the inbox purge runs');
SELECT is((SELECT count(*)::int FROM public.inboxes WHERE id = 'a8100000-0000-0000-0000-000000000041'), 0, 'an inbox disconnected 40 days ago is gone');
SELECT is((SELECT count(*)::int FROM public.inboxes
           WHERE id IN ('a8100000-0000-0000-0000-000000000042', 'a8100000-0000-0000-0000-000000000043')), 2,
  'one disconnected 10 days ago and a live one stay');

SELECT ok(NOT has_function_privilege('authenticated', 'public.purge_deleted_accounts()', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.purge_disconnected_inboxes()', 'EXECUTE')
          AND NOT has_table_privilege('authenticated', 'public.deleted_account_tally', 'SELECT')
          AND NOT has_table_privilege('authenticated', 'public.retention_purge_settings', 'UPDATE')
          AND NOT has_table_privilege('authenticated', 'public.account_erasure_notices', 'SELECT')
          AND NOT has_table_privilege('anon', 'public.account_erasure_notices', 'SELECT')
          AND NOT has_function_privilege('authenticated', 'public.erase_account_now(uuid)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public._erase_account(uuid, text)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public.claim_account_erasure_notices(integer)', 'EXECUTE'),
  'no API role can run the purges or read their tables');

SELECT is((SELECT string_agg(jobname || '=' || schedule, ',' ORDER BY jobname) FROM cron.job
           WHERE jobname IN ('deleted-account-and-inbox-purge', 'deleted-account-purge', 'disconnected-inbox-purge', 'dispatch-account-erasure-notices')),
  'deleted-account-purge=10 5 * * *,disconnected-inbox-purge=40 5 * * *,dispatch-account-erasure-notices=*/15 * * * *',
  'two purge jobs and the notice dispatcher; the combined job is gone');
SELECT ok((SELECT bool_and(command LIKE 'SET statement_timeout = ''15min''%') FROM cron.job
           WHERE jobname IN ('deleted-account-purge', 'disconnected-inbox-purge')),
  'each purge job sets its own 15-minute timeout');

SELECT * FROM finish();
ROLLBACK;
