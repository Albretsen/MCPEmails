-- ============================================================
-- MCPEmails - approve held sends from email or Slack (MCPE-12)
-- 20261201190000_approval_request_links
-- ============================================================
--
-- A held send used to wait for someone to open /dashboard/approvals. Now, about
-- a minute after a send is held, the people who may decide it get an email with
-- the recipients, subject and body, and Approve / Reject buttons. A workspace
-- that connected a Slack incoming webhook also gets a Slack message.
--
-- THE LINK. Each button opens /approvals/link/<token>, a confirm page on the web
-- app. Nothing acts on GET: the decision is a POST from that page, so a mail
-- scanner or link preview that fetches the URL decides nothing. The token:
--   * is 32 random bytes; only its SHA-256 is stored here (token_hash),
--   * belongs to one approval and, for an email link, to one person (user_id):
--     the page refuses anyone signed in as someone else,
--   * expires with the hold (expires_at is the approval's own expires_at),
--   * is single-use: the first decision through any link stamps used_at on
--     every link of that approval.
-- A Slack link has no user_id: a channel is not a person. Whoever opens it must
-- be signed in and allowed to decide that send (owner, admin, or the owner of
-- the private mailbox), exactly as on /approvals/[id].
--
-- Approving still needs a signed-in session (decide.ts: approving is reachable
-- only from an authenticated browser session). The token narrows who may use
-- the page; it never replaces the session. An agent that can read the
-- approver's mailbox can read the link, but cannot sign in as them.
--
-- WHO IS ASKED. Computed by the web dispatcher with the same access rule as the
-- review page (apps/web/src/lib/approvals/access.ts). A send from a private
-- mailbox goes to that mailbox's owner alone (MCPE-4); a send the recipient rule
-- held goes to owners and admins. Rule forwards (triage_rule_id set) are left
-- out: they already have their own batched notices (forward_approval_notices).
--
-- HOW A ROW IS CLAIMED. claim_approval_request_notices() stamps
-- send_approvals.request_notice_at with FOR UPDATE SKIP LOCKED, so two
-- dispatchers can never take the same row. At most once: a crash after the
-- claim loses that email, never doubles it; the dashboard still lists the send.
--
-- AUDIT. Every decision by a person (dashboard, review page, email link, Slack
-- link, the review card's reject) now writes a workspace_audit_events row:
-- who, approve or reject, and from where (decided_via). A trigger does it, so
-- every decision path is covered, including the mcp-server one, and a failed
-- audit insert can never undo a decision.

-- ------------------------------------------------------------
-- 1. The claim marker on send_approvals
-- ------------------------------------------------------------
ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS request_notice_at timestamptz;

COMMENT ON COLUMN public.send_approvals.request_notice_at IS
  'When the "a send waits for your approval" email/Slack dispatcher claimed this row. NULL: not yet. Does not bump revision.';

-- Sends already waiting when this lands were held without a promise of an
-- email. No burst on the day it goes live.
UPDATE public.send_approvals
SET    request_notice_at = now()
WHERE  status = 'pending'
  AND  request_notice_at IS NULL;

CREATE INDEX IF NOT EXISTS send_approvals_request_notice_idx
  ON public.send_approvals (created_at)
  WHERE status = 'pending' AND request_notice_at IS NULL AND triage_rule_id IS NULL;

-- ------------------------------------------------------------
-- 2. Where a decision came from: two new surfaces
-- ------------------------------------------------------------
DO $$
DECLARE
  v_values text[];
BEGIN
  SELECT array_agg(DISTINCT v ORDER BY v) INTO v_values
  FROM (
    SELECT (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g'))[1] AS v
    FROM   pg_constraint c
    WHERE  c.conrelid = 'public.send_approvals'::regclass
      AND  c.conname = 'send_approvals_decided_via_check'
    UNION
    SELECT unnest(ARRAY['dashboard', 'review_page', 'mcp_app', 'no_approval_rule', 'email', 'slack'])
  ) s;
  ALTER TABLE public.send_approvals DROP CONSTRAINT IF EXISTS send_approvals_decided_via_check;
  EXECUTE format(
    'ALTER TABLE public.send_approvals ADD CONSTRAINT send_approvals_decided_via_check CHECK (decided_via IS NULL OR decided_via = ANY (%L::text[]))',
    v_values
  );
END
$$;

-- ------------------------------------------------------------
-- 3. Audit kinds. Built from the live constraint so a kind another migration
--    added is kept whatever order the two land in.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_values text[];
BEGIN
  SELECT array_agg(DISTINCT v ORDER BY v) INTO v_values
  FROM (
    SELECT (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g'))[1] AS v
    FROM   pg_constraint c
    WHERE  c.conrelid = 'public.workspace_audit_events'::regclass
      AND  c.conname = 'workspace_audit_events_kind_check'
    UNION
    SELECT unnest(ARRAY['approval_decided', 'slack_approvals_changed'])
  ) s;
  ALTER TABLE public.workspace_audit_events DROP CONSTRAINT IF EXISTS workspace_audit_events_kind_check;
  EXECUTE format(
    'ALTER TABLE public.workspace_audit_events ADD CONSTRAINT workspace_audit_events_kind_check CHECK (kind = ANY (%L::text[]))',
    v_values
  );
END
$$;

-- ------------------------------------------------------------
-- 4. The links
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.approval_links (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  approval_id  uuid NOT NULL REFERENCES public.send_approvals(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  -- The one person an email link was sent to. NULL only for a Slack link.
  user_id      uuid REFERENCES public.users(id) ON DELETE CASCADE,
  channel      text NOT NULL CHECK (channel IN ('email', 'slack')),
  -- hex SHA-256 of the token. The token itself is never stored.
  token_hash   text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT approval_links_email_has_user CHECK (channel = 'slack' OR user_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS approval_links_approval_idx ON public.approval_links (approval_id);
CREATE INDEX IF NOT EXISTS approval_links_created_idx ON public.approval_links (created_at);

COMMENT ON TABLE public.approval_links IS
  'Single-use, expiring links to the held-send confirm page (/approvals/link/<token>), one per approver per held send, '
  'plus one per Slack message. Stores only the SHA-256 of each token. Service role only.';

ALTER TABLE public.approval_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.approval_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.approval_links TO service_role;

-- ------------------------------------------------------------
-- 5. A workspace's Slack incoming webhook
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspace_slack_settings (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  -- Anyone holding this URL can post to the channel, so members never read it:
  -- service role only, and the settings route returns only whether one is set.
  -- Only Slack's own host: the dispatcher posts here, so it must not be a way
  -- to make the server call an arbitrary URL.
  webhook_url  text NOT NULL CHECK (webhook_url ~ '^https://hooks\.slack\.com/services/[A-Za-z0-9_/-]{10,200}$'),
  created_by   uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.workspace_slack_settings IS
  'The Slack incoming webhook that held sends are posted to, set by an owner or admin on the Approvals page. Service role only.';

ALTER TABLE public.workspace_slack_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_slack_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_slack_settings TO service_role;

-- ------------------------------------------------------------
-- 6. Claim: hand new held sends to one dispatcher
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_approval_request_notices(p_limit integer DEFAULT 25)
RETURNS TABLE (approval_id uuid, workspace_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  -- Links are worthless once their hold is over; keep a month for support.
  DELETE FROM public.approval_links
  WHERE  created_at < now() - interval '30 days';

  RETURN QUERY
  UPDATE public.send_approvals a
  SET    request_notice_at = now()
  WHERE  a.id IN (
           SELECT s.id
           FROM   public.send_approvals s
           WHERE  s.status = 'pending'
             AND  s.request_notice_at IS NULL
             AND  s.triage_rule_id IS NULL
             AND  (s.expires_at IS NULL OR s.expires_at > now())
             -- A row held long ago and never claimed (cron was down) is not
             -- news any more; the dashboard has it.
             AND  s.created_at > now() - interval '1 day'
           ORDER  BY s.created_at
           LIMIT  greatest(1, least(coalesce(p_limit, 25), 100))
           FOR UPDATE SKIP LOCKED
         )
  RETURNING a.id, a.workspace_id;
END;
$fn$;

-- ------------------------------------------------------------
-- 7. pg_cron: post to the web dispatcher only when something is due
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_approval_request_notices()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault, extensions
AS $fn$
DECLARE
  v_url    text := public._app_base_url() || '/api/internal/approval-requests/dispatch';
  v_secret text;
BEGIN
  -- The WHERE clause of claim_approval_request_notices(). Keep the two in step.
  IF NOT EXISTS (
    SELECT 1
    FROM   public.send_approvals s
    WHERE  s.status = 'pending'
      AND  s.request_notice_at IS NULL
      AND  s.triage_rule_id IS NULL
      AND  (s.expires_at IS NULL OR s.expires_at > now())
      AND  s.created_at > now() - interval '1 day'
  ) THEN
    RETURN;
  END IF;

  BEGIN
    SELECT decrypted_secret INTO v_secret
    FROM   vault.decrypted_secrets
    WHERE  name = 'dispatch_secret'
    LIMIT  1;
  EXCEPTION WHEN OTHERS THEN
    v_secret := NULL;
  END;

  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE WARNING 'dispatch_approval_request_notices: Vault secret "dispatch_secret" is not set, skipping.';
    RETURN;
  END IF;

  IF v_url IS NULL THEN
    RAISE WARNING 'dispatch_approval_request_notices: Vault secret "app_base_url" is not set, skipping.';
    RETURN;
  END IF;

  -- Fire and forget, empty body: the route claims its own work.
  PERFORM net.http_post(
    url     := v_url,
    headers := jsonb_build_object(
                 'Content-Type',      'application/json',
                 'X-Dispatch-Secret', v_secret
               ),
    body    := '{}'::jsonb
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.claim_approval_request_notices(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispatch_approval_request_notices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_approval_request_notices(integer) TO service_role;

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'dispatch-approval-request-notices') THEN
    PERFORM cron.unschedule('dispatch-approval-request-notices');
  END IF;
END;
$guard$;

SELECT cron.schedule(
  'dispatch-approval-request-notices',
  '* * * * *',
  $$SELECT public.dispatch_approval_request_notices()$$
);

-- ------------------------------------------------------------
-- 8. Audit every decision a person made
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.send_approvals_audit_decision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  -- A person's decision only. Expiry and cancellation are nobody's decision,
  -- and a no-approval rule's sends have their own receipts and run log.
  IF OLD.status = 'pending'
     AND NEW.status IN ('approved', 'rejected')
     AND NEW.decided_via IS DISTINCT FROM 'no_approval_rule' THEN
    BEGIN
      INSERT INTO public.workspace_audit_events (workspace_id, actor_user_id, kind, target, details)
      VALUES (
        NEW.workspace_id,
        NEW.decided_by,
        'approval_decided',
        NEW.id::text,
        -- Value-free: ids and words, never recipients, subject or body.
        jsonb_strip_nulls(jsonb_build_object(
          'decision',   CASE NEW.status WHEN 'approved' THEN 'approve' ELSE 'reject' END,
          'via',        NEW.decided_via,
          'operation',  NEW.operation,
          'inbox_id',   NEW.inbox_id,
          'api_key_id', NEW.decided_by_api_key_id
        ))
      );
    EXCEPTION WHEN OTHERS THEN
      -- The decision stands; a lost audit row is logged, never raised.
      RAISE WARNING 'send_approvals_audit_decision: audit row lost for approval %: %', NEW.id, SQLERRM;
    END;
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.send_approvals_audit_decision() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.send_approvals_audit_decision() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.send_approvals_audit_decision() FROM authenticated;
  END IF;
END
$$;

DROP TRIGGER IF EXISTS send_approvals_audit_decision ON public.send_approvals;
CREATE TRIGGER send_approvals_audit_decision
  AFTER UPDATE OF status ON public.send_approvals
  FOR EACH ROW
  EXECUTE FUNCTION public.send_approvals_audit_decision();
