-- ============================================================
-- MCPEmails - renew an expired request from the phone
-- 20261224140000_renew_expired_approvals
-- ============================================================
--
-- An expired request can be put back up for approval
-- (apps/web/src/lib/approvals/renew.ts). It uses `reforward_of` and its unique
-- index from 20261031170000: one new request per expired one, and never decided
-- by a no-approval rule.
--
--   renewed_by  Who put it back up. Grants nothing and decides nothing: it only
--               keeps that person from being told about what they just did. The
--               other reviewers are told as about any new request.
--
-- DEPLOY ORDER: either way round. Until this is applied the web app leaves the
-- column out, and a held schedule without a key can not be renewed.
-- Idempotent: safe to re-run.

ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS renewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.send_approvals.renewed_by IS
  'The person who put an expired request back up for approval. Left out of the notices about it.';

-- ON DELETE SET NULL looks this column up when an account is erased.
CREATE INDEX IF NOT EXISTS send_approvals_renewed_by_idx
  ON public.send_approvals (renewed_by) WHERE renewed_by IS NOT NULL;

-- A schedule under review shares its id with the original send, which the trigger
-- closes in the same transaction. A renewal has no original left to close.
DROP TRIGGER IF EXISTS retire_reviewed_schedule ON public.send_approvals;
CREATE TRIGGER retire_reviewed_schedule AFTER INSERT ON public.send_approvals
  FOR EACH ROW WHEN (NEW.hold_reason = 'schedule_review' AND NEW.reforward_of IS NULL)
  EXECUTE FUNCTION public.retire_reviewed_schedule();

-- Take the renewer's own phones off the queue again. Runs after
-- mobile_enqueue_approval in the same transaction (triggers fire in name order),
-- so no worker ever sees those jobs. A separate trigger, because the enqueue
-- function differs between staging and production and exists only there.
CREATE OR REPLACE FUNCTION public.mobile_skip_renewer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF to_regclass('mobile_push_private.outbox') IS NOT NULL THEN
    DELETE FROM mobile_push_private.outbox q USING mobile_push_private.device d
    WHERE q.approval = NEW.id AND d.installation = q.installation AND d.owner_id = NEW.renewed_by;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- One push too many is never worth losing the request.
  RAISE WARNING 'Mobile push for the renewer was not skipped';
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.mobile_skip_renewer() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS mobile_skip_renewer ON public.send_approvals;
CREATE TRIGGER mobile_skip_renewer AFTER INSERT ON public.send_approvals
  FOR EACH ROW WHEN (NEW.renewed_by IS NOT NULL)
  EXECUTE FUNCTION public.mobile_skip_renewer();
