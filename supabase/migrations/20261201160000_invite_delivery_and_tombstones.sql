-- ============================================================
-- Invites never fail silently (MCPE-8)
--
-- 1. workspace_invites gets the outcome of its last email attempt, so the
--    Members page can show "not delivered" after a reload, not only in the
--    session that sent it:
--      email_status       sent | failed | skipped | bounced | link
--                         NULL on rows made before this migration (unknown).
--                         skipped = a non-production deployment's recipient
--                         allowlist dropped the address (staging only).
--                         link = the admin took a fresh link to share by hand;
--                         no email carries the current token.
--      email_error        short code for failed/skipped/bounced
--                         (provider_error, invalid_recipient, not_allowlisted,
--                         not_configured, hard_bounce), never a provider message.
--      email_message_id   Resend id of the last accepted send, so a bounce
--                         webhook can find the invite.
--      email_attempted_at when the last attempt was made.
--
-- 2. workspace_invite_tombstones keeps the token hash of an invite link that
--    stopped working (cancelled, expired and cleaned up, or replaced by a
--    resend), with the workspace and inviter, so the invite page can say
--    "this invite was cancelled, ask <inviter> at <workspace> for a new one"
--    instead of "not found". No email address is stored. Rows are written by
--    triggers, so every path that deletes or re-tokens an invite is covered
--    (cancel by id, cancel by token, the expiry job, resend, account and
--    workspace deletion). No foreign keys on purpose: a tombstone written while
--    a workspace or user is being deleted must never abort that delete.
--    Kept 90 days, purged by expire_workspace_invites().
-- ============================================================

ALTER TABLE public.workspace_invites
  ADD COLUMN IF NOT EXISTS email_status       text,
  ADD COLUMN IF NOT EXISTS email_error        text,
  ADD COLUMN IF NOT EXISTS email_message_id   text,
  ADD COLUMN IF NOT EXISTS email_attempted_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'workspace_invites_email_status_check'
  ) THEN
    ALTER TABLE public.workspace_invites
      ADD CONSTRAINT workspace_invites_email_status_check
      CHECK (email_status IS NULL OR email_status IN ('sent', 'failed', 'skipped', 'bounced', 'link'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'workspace_invites_email_error_check'
  ) THEN
    ALTER TABLE public.workspace_invites
      ADD CONSTRAINT workspace_invites_email_error_check
      CHECK (email_error IS NULL OR email_error ~ '^[a-z_]{1,40}$');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_workspace_invites_email_message_id
  ON public.workspace_invites (email_message_id)
  WHERE email_message_id IS NOT NULL;


CREATE TABLE IF NOT EXISTS public.workspace_invite_tombstones (
  token_hash   text        PRIMARY KEY,
  workspace_id uuid        NOT NULL,
  invited_by   uuid,
  reason       text        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workspace_invite_tombstones_reason_check
    CHECK (reason IN ('revoked', 'expired', 'replaced'))
);

CREATE INDEX IF NOT EXISTS idx_workspace_invite_tombstones_created_at
  ON public.workspace_invite_tombstones (created_at);

-- Service role only: the invite page reads it with the service client.
ALTER TABLE public.workspace_invite_tombstones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_invite_tombstones FROM anon, authenticated;


CREATE OR REPLACE FUNCTION public.workspace_invite_tombstone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- An accepted invite keeps its row (accepted_at) and needs no tombstone.
    -- A row deleted because its workspace is being deleted has nothing left
    -- to point at.
    IF OLD.accepted_at IS NULL
       AND EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = OLD.workspace_id) THEN
      INSERT INTO public.workspace_invite_tombstones (token_hash, workspace_id, invited_by, reason)
      VALUES (
        OLD.token_hash,
        OLD.workspace_id,
        OLD.invited_by,
        CASE WHEN OLD.expires_at < now() THEN 'expired' ELSE 'revoked' END
      )
      ON CONFLICT (token_hash) DO NOTHING;
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE: a resend or a fresh link replaces the token; the old link is dead.
  IF NEW.token_hash IS DISTINCT FROM OLD.token_hash AND OLD.accepted_at IS NULL THEN
    INSERT INTO public.workspace_invite_tombstones (token_hash, workspace_id, invited_by, reason)
    VALUES (OLD.token_hash, OLD.workspace_id, OLD.invited_by, 'replaced')
    ON CONFLICT (token_hash) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.workspace_invite_tombstone() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS workspace_invites_tombstone_on_delete ON public.workspace_invites;
CREATE TRIGGER workspace_invites_tombstone_on_delete
  AFTER DELETE ON public.workspace_invites
  FOR EACH ROW EXECUTE FUNCTION public.workspace_invite_tombstone();

DROP TRIGGER IF EXISTS workspace_invites_tombstone_on_retoken ON public.workspace_invites;
CREATE TRIGGER workspace_invites_tombstone_on_retoken
  AFTER UPDATE OF token_hash ON public.workspace_invites
  FOR EACH ROW EXECUTE FUNCTION public.workspace_invite_tombstone();


-- The daily cleanup also ages out tombstones. Same body as before plus the
-- purge; CREATE OR REPLACE keeps the owner and the revoked EXECUTE grants.
CREATE OR REPLACE FUNCTION public.expire_workspace_invites()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.workspace_invites
  WHERE  accepted_at IS NULL
  AND    expires_at  < now() - interval '1 day';

  DELETE FROM public.workspace_invite_tombstones
  WHERE  created_at < now() - interval '90 days';
END;
$$;
