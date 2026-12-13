-- ============================================================
-- MCPEmails - account erasure a business can rely on (Linear MCPE-18)
-- 20261208150000_account_erasure_for_real
-- ============================================================
--
-- WHY. 20261030130000 added the 30-day purge in dry run. dry_run was turned
-- off in production on 2026-12-05, and every run since has FAILED: the job hit
-- the 2-minute statement timeout inside the first DELETE FROM auth.users,
-- because the cascade scans FK columns that have no index
-- (triage_runs.workspace_id, 3.2M rows; activity_log.inbox_id, ~3M rows, SET
-- NULL; oauth_refresh_tokens.user_id, 261k rows). The whole call rolled back,
-- so nothing was erased and no audit row was written. This migration:
--
--   1. indexes every large FK column the cascade has to scan;
--   2. splits the daily cron into two jobs, each with its own
--      statement_timeout of 15 minutes, so a slow account purge can no longer
--      take the inbox purge down with it;
--   3. moves the per-account erasure into public._erase_account(), shared by
--      the daily purge and by public.erase_account_now() (support erasure
--      requests under GDPR Art. 17, run by apps/web/scripts/erase-account.ts);
--   4. also deletes the account's user.signup system_events rows (they hold
--      the address);
--   5. queues one row in account_erasure_notices per erased account. The
--      route /api/internal/account-erasure-notices/dispatch (called by pg_cron
--      every 15 minutes) deletes the Stripe customer when it never paid, sends
--      the "your data is erased" email, then blanks the address.
--
-- PRODUCTION NOTE. The two big indexes below are built CONCURRENTLY in
-- production by hand BEFORE this file is applied (same names), so the
-- IF NOT EXISTS here is a no-op there and nothing locks. On staging and a
-- fresh database they are built here.
--
--   CREATE INDEX CONCURRENTLY IF NOT EXISTS triage_runs_workspace_id_idx ON public.triage_runs (workspace_id);
--   CREATE INDEX CONCURRENTLY IF NOT EXISTS oauth_refresh_tokens_user_id_idx ON public.oauth_refresh_tokens (user_id);
--   -- activity_log is partitioned: one CONCURRENTLY build per partition, then
--   CREATE INDEX IF NOT EXISTS activity_log_inbox_id_idx ON ONLY public.activity_log (inbox_id);
--   ALTER INDEX public.activity_log_inbox_id_idx ATTACH PARTITION public.activity_log_<yyyy_mm>_inbox_id_idx;  -- each
--
-- Published schedule: /security#deletion and the DPA section 8 table. Change
-- them together with this file.
-- ============================================================

-- ── 1. Indexes for the cascade ────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS triage_runs_workspace_id_idx
  ON public.triage_runs (workspace_id);
CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_user_id_idx
  ON public.oauth_refresh_tokens (user_id);
-- On the partitioned parent: every partition gets one, and so does every
-- partition created later.
CREATE INDEX IF NOT EXISTS activity_log_inbox_id_idx
  ON public.activity_log (inbox_id);
CREATE INDEX IF NOT EXISTS draft_events_inbox_id_idx
  ON public.draft_events (inbox_id);
CREATE INDEX IF NOT EXISTS bulk_plans_inbox_id_idx
  ON public.bulk_plans (inbox_id);
CREATE INDEX IF NOT EXISTS scheduled_sends_created_by_idx
  ON public.scheduled_sends (created_by);
CREATE INDEX IF NOT EXISTS api_keys_created_by_idx
  ON public.api_keys (created_by);
CREATE INDEX IF NOT EXISTS triage_rules_inbox_id_idx
  ON public.triage_rules (inbox_id);
CREATE INDEX IF NOT EXISTS inboxes_owner_user_id_idx
  ON public.inboxes (owner_user_id);

-- ── 2. Erasure notices ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.account_erasure_notices (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Blanked (NULL) once the email is sent or given up on.
  email               text,
  locale              text,
  source              text NOT NULL CHECK (source IN ('purge', 'support')),
  deleted_at          timestamptz NOT NULL,
  erased_at           timestamptz NOT NULL DEFAULT now(),
  -- Every Stripe customer the account had; emptied after the Stripe step.
  stripe_customer_ids text[] NOT NULL DEFAULT '{}',
  status              text NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  -- 'deleted', 'kept_paid', 'none', 'error:<code>'
  stripe_outcome      text,
  attempts            integer NOT NULL DEFAULT 0,
  claimed_at          timestamptz,
  sent_at             timestamptz,
  last_error          text
);

COMMENT ON TABLE public.account_erasure_notices IS
  'One row per account erased by _erase_account(). The dispatcher (/api/internal/account-erasure-notices/dispatch) handles the Stripe customer, sends the erasure email, then sets email = NULL and stripe_customer_ids = {}. What remains is dates and outcomes only.';

CREATE INDEX IF NOT EXISTS account_erasure_notices_pending_idx
  ON public.account_erasure_notices (erased_at)
  WHERE status = 'pending';

ALTER TABLE public.account_erasure_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_erasure_notices FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.account_erasure_notices TO service_role;

-- ── 3. _erase_account: one account, no subtransaction of its own ──────────
-- Callers: purge_deleted_accounts() (in a per-account subtransaction) and
-- erase_account_now(). The account must already be torn down (deleted_at set,
-- no memberships, no live owned workspace); both callers check.

CREATE OR REPLACE FUNCTION public._erase_account(p_user_id uuid, p_source text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_batch     constant integer := 10000;
  r           record;
  v_ws        uuid[];
  v_n         bigint;
  v_activity  bigint := 0;
  v_inboxes   integer;
  v_ever_paid boolean;
  v_plan      text;
  v_locale    text;
  v_customers text[];
BEGIN
  SELECT u.id, u.email, u.created_at, u.deleted_at, a.raw_app_meta_data AS meta
  INTO   r
  FROM   public.users u
  JOIN   auth.users a ON a.id = u.id
  WHERE  u.id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'erase: no such user' USING ERRCODE = 'P0002';
  END IF;
  IF r.deleted_at IS NULL THEN
    RAISE EXCEPTION 'erase: account is not deleted' USING ERRCODE = 'P0001';
  END IF;

  SELECT coalesce(array_agg(w.id), '{}') INTO v_ws
  FROM public.workspaces w WHERE w.owner_id = r.id;
  SELECT count(*)::int INTO v_inboxes FROM public.inboxes i WHERE i.workspace_id = ANY (v_ws);

  SELECT b.plan,
         (b.stripe_subscription_id IS NOT NULL OR coalesce(b.plan, 'free') <> 'free')
  INTO   v_plan, v_ever_paid
  FROM   public.user_billing b WHERE b.user_id = r.id;
  v_ever_paid := coalesce(v_ever_paid, false)
    OR EXISTS (SELECT 1 FROM public.workspaces w
               WHERE w.id = ANY (v_ws) AND coalesce(w.plan, 'free') <> 'free')
    OR EXISTS (SELECT 1 FROM public.product_funnel_events e
               WHERE e.workspace_id = ANY (v_ws) AND e.stage = 'checkout_completed');
  IF v_plan IS NULL THEN
    SELECT max(w.plan) INTO v_plan FROM public.workspaces w WHERE w.id = ANY (v_ws);
  END IF;

  -- For the notice: the language the person used, and every Stripe customer.
  v_locale := coalesce(
    nullif(r.meta ->> 'deleted_locale', ''),
    (SELECT w.acquisition_locale FROM public.workspaces w
     WHERE w.id = ANY (v_ws) AND w.acquisition_locale IS NOT NULL
     ORDER BY w.created_at LIMIT 1),
    'en');
  SELECT coalesce(array_agg(DISTINCT c), '{}') INTO v_customers
  FROM (
    SELECT b.stripe_customer_id AS c FROM public.user_billing b WHERE b.user_id = r.id
    UNION
    SELECT w.stripe_customer_id FROM public.workspaces w WHERE w.id = ANY (v_ws)
  ) s
  WHERE c IS NOT NULL AND c <> '';

  INSERT INTO public.deleted_account_tally
    (signed_up_at, deleted_at, was_internal, ever_paid, plan_at_deletion)
  VALUES
    (r.created_at, r.deleted_at, public.growth_is_internal_email(r.email), v_ever_paid, v_plan);

  LOOP
    DELETE FROM public.activity_log
    WHERE (id, created_at) IN (
      SELECT a.id, a.created_at FROM public.activity_log a
      WHERE a.workspace_id = ANY (v_ws)
      LIMIT c_batch
    );
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_activity := v_activity + v_n;
    EXIT WHEN v_n < c_batch;
  END LOOP;

  DELETE FROM public.auth_logs
  WHERE user_id = r.id OR workspace_id = ANY (v_ws);

  UPDATE public.support_tickets
  SET    email = 'deleted@invalid',
         subject = '[deleted]',
         message = '[deleted]',
         context = '{}'::jsonb,
         ip_hash = NULL
  WHERE  user_id = r.id OR email = lower(r.email);

  -- The signup event carries the address and the user id.
  DELETE FROM public.system_events
  WHERE  event_type = 'user.signup'
    AND  (payload ->> 'user_id' = r.id::text OR lower(payload ->> 'email') = lower(r.email));

  IF r.email IS NOT NULL AND r.email <> '' THEN
    INSERT INTO public.account_erasure_notices
      (email, locale, source, deleted_at, stripe_customer_ids)
    VALUES
      (r.email, v_locale, p_source, r.deleted_at, v_customers);
  END IF;

  DELETE FROM auth.users WHERE id = r.id;

  RETURN jsonb_build_object(
    'workspaces', cardinality(v_ws),
    'inboxes', v_inboxes,
    'activity_log_rows', v_activity
  );
END;
$$;

REVOKE ALL ON FUNCTION public._erase_account(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- ── 4. purge_deleted_accounts: the daily job ──────────────────────────────

CREATE OR REPLACE FUNCTION public.purge_deleted_accounts()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dry        boolean;
  v_limit      integer;
  v_candidates integer;
  r            record;
  v_ws         uuid[];
  v_n          bigint;
  v_one        jsonb;
  v_processed  integer := 0;
  v_purged     integer := 0;
  v_failed     integer := 0;
  v_activity_total bigint := 0;
  v_workspaces_total integer := 0;
  v_inboxes_total integer := 0;
  v_failures   jsonb := '[]'::jsonb;
  v_result     jsonb;
BEGIN
  SELECT dry_run, accounts_per_run INTO v_dry, v_limit
  FROM public.retention_purge_settings WHERE id = 1;
  v_dry := coalesce(v_dry, true);
  v_limit := coalesce(v_limit, 25);

  SELECT count(*)::int INTO v_candidates
  FROM   public.users u
  WHERE  u.deleted_at IS NOT NULL
    AND  u.deleted_at < now() - interval '29 days'
    AND  NOT EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.user_id = u.id)
    AND  NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.owner_id = u.id AND w.deleted_at IS NULL);

  FOR r IN
    SELECT u.id
    FROM   public.users u
    WHERE  u.deleted_at IS NOT NULL
      AND  u.deleted_at < now() - interval '29 days'
      AND  NOT EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.user_id = u.id)
      AND  NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.owner_id = u.id AND w.deleted_at IS NULL)
    ORDER  BY u.deleted_at, u.id
    LIMIT  v_limit
  LOOP
    v_processed := v_processed + 1;
    BEGIN
      IF v_dry THEN
        SELECT coalesce(array_agg(w.id), '{}') INTO v_ws
        FROM public.workspaces w WHERE w.owner_id = r.id;
        v_workspaces_total := v_workspaces_total + cardinality(v_ws);
        v_inboxes_total := v_inboxes_total
          + (SELECT count(*)::int FROM public.inboxes i WHERE i.workspace_id = ANY (v_ws));
        SELECT count(*) INTO v_n FROM public.activity_log a WHERE a.workspace_id = ANY (v_ws);
        v_activity_total := v_activity_total + v_n;
        CONTINUE;
      END IF;

      v_one := public._erase_account(r.id, 'purge');
      v_workspaces_total := v_workspaces_total + (v_one ->> 'workspaces')::int;
      v_inboxes_total := v_inboxes_total + (v_one ->> 'inboxes')::int;
      v_activity_total := v_activity_total + (v_one ->> 'activity_log_rows')::bigint;
      v_purged := v_purged + 1;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
      IF jsonb_array_length(v_failures) < 20 THEN
        v_failures := v_failures || jsonb_build_object('user_id', r.id, 'sqlstate', SQLSTATE, 'error', left(SQLERRM, 200));
      END IF;
    END;
  END LOOP;

  v_result := jsonb_build_object(
    'dry_run', v_dry,
    'candidates', v_candidates,
    'processed', v_processed,
    'purged', v_purged,
    'failed', v_failed,
    'workspaces', v_workspaces_total,
    'inboxes', v_inboxes_total,
    'activity_log_rows', v_activity_total,
    'failures', v_failures
  );

  -- An audit row only: nothing sends this event type.
  INSERT INTO public.system_events (event_type, payload, status, processed_at)
  VALUES ('retention.account_purge', v_result, 'sent', now());

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_deleted_accounts() FROM PUBLIC, anon, authenticated;

-- ── 5. erase_account_now: support erasure requests ────────────────────────
-- For a verified GDPR Art. 17 request: erase at once instead of waiting 30
-- days. The account must already be torn down by the same code the Delete
-- account button runs (apps/web/scripts/erase-account.ts does both).

CREATE OR REPLACE FUNCTION public.erase_account_now(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.user_id = p_user_id) THEN
    RAISE EXCEPTION 'erase_account_now: the user is still a member of a workspace' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.workspaces w WHERE w.owner_id = p_user_id AND w.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'erase_account_now: the user still owns a live workspace' USING ERRCODE = 'P0001';
  END IF;

  v_result := public._erase_account(p_user_id, 'support');

  INSERT INTO public.system_events (event_type, payload, status, processed_at)
  VALUES ('retention.account_erased_on_request', v_result, 'sent', now());

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.erase_account_now(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_account_now(uuid) TO service_role;

-- ── 6. Claim notices (dispatcher) ─────────────────────────────────────────
-- Hands out pending rows not claimed in the last 10 minutes, so two
-- dispatcher runs never mail the same person at once.

CREATE OR REPLACE FUNCTION public.claim_account_erasure_notices(p_limit integer DEFAULT 20)
RETURNS SETOF public.account_erasure_notices
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.account_erasure_notices n
  SET    claimed_at = now(), attempts = n.attempts + 1
  WHERE  n.id IN (
    SELECT x.id FROM public.account_erasure_notices x
    WHERE  x.status = 'pending'
      AND  (x.claimed_at IS NULL OR x.claimed_at < now() - interval '10 minutes')
    ORDER  BY x.erased_at, x.id
    LIMIT  greatest(1, least(p_limit, 100))
    FOR UPDATE SKIP LOCKED
  )
  RETURNING n.*;
$$;

REVOKE ALL ON FUNCTION public.claim_account_erasure_notices(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_account_erasure_notices(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.dispatch_account_erasure_notices()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'vault', 'extensions'
AS $function$
DECLARE
  v_url    text := public._app_base_url() || '/api/internal/account-erasure-notices/dispatch';
  v_secret text;
BEGIN
  -- Nothing to do: no HTTP call at all.
  IF NOT EXISTS (SELECT 1 FROM public.account_erasure_notices WHERE status = 'pending') THEN
    RETURN;
  END IF;

  BEGIN
    SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets WHERE name = 'dispatch_secret' LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_secret := NULL;
  END;

  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE WARNING 'dispatch_account_erasure_notices: Vault secret "dispatch_secret" is not set, skipping.';
    RETURN;
  END IF;
  IF v_url IS NULL THEN
    RAISE WARNING 'dispatch_account_erasure_notices: Vault secret "app_base_url" is not set, skipping.';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Dispatch-Secret', v_secret),
    body    := '{}'::jsonb
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.dispatch_account_erasure_notices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_account_erasure_notices() TO service_role;

-- ── 7. Schedule ───────────────────────────────────────────────────────────
-- Two jobs, each with its own timeout. statement_timeout applies per
-- statement of the job's command (Postgres 13+), so the SET covers the
-- purge call that follows it.

DO $guard$
DECLARE
  j text;
BEGIN
  FOREACH j IN ARRAY ARRAY['deleted-account-and-inbox-purge', 'deleted-account-purge',
                           'disconnected-inbox-purge', 'dispatch-account-erasure-notices']
  LOOP
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = j) THEN
      PERFORM cron.unschedule(j);
    END IF;
  END LOOP;
END;
$guard$;

SELECT cron.schedule(
  'deleted-account-purge',
  '10 5 * * *',
  $$SET statement_timeout = '15min'; SELECT public.purge_deleted_accounts();$$
);

SELECT cron.schedule(
  'disconnected-inbox-purge',
  '40 5 * * *',
  $$SET statement_timeout = '15min'; SELECT public.purge_disconnected_inboxes();$$
);

SELECT cron.schedule(
  'dispatch-account-erasure-notices',
  '*/15 * * * *',
  $$SELECT public.dispatch_account_erasure_notices()$$
);

-- ── 8. On for real ────────────────────────────────────────────────────────
-- The dry-run read-out (Linear MCPE-18, 2026-12-08) showed only accounts and
-- inboxes deleted 29+ days ago, all banned/revoked, none live. Production was
-- already switched on 2026-12-05; this makes staging and fresh databases match.
UPDATE public.retention_purge_settings SET dry_run = false, updated_at = now() WHERE dry_run;
