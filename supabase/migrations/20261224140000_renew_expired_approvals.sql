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
-- It also makes the two things around the new request happen with it or not at
-- all: the old one is closed first, and the sender's retry key moves along.
--
-- DEPLOY ORDER: before the web app that renews. Without this the key keeps
-- pointing at the expired request, and a retry could queue a second copy.
-- Idempotent: safe to re-run. Waits at most 3 seconds for each of the two tables
-- it locks (send_approvals and users), and changes nothing if it gives up.

BEGIN;
SET LOCAL lock_timeout = '3s';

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

-- Close the old request before the new one exists. The lock settles a renewal and
-- an approval that arrive together at the deadline: whichever comes second finds
-- the request already decided or already closed. "Forward again" (renewed_by is
-- null) may also replace an approved forward that provably was not sent.
CREATE OR REPLACE FUNCTION public.close_replaced_approval() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_status text;
  v_expires timestamptz;
BEGIN
  SELECT a.status, a.expires_at INTO v_status, v_expires
    FROM public.send_approvals a WHERE a.id = NEW.reforward_of FOR UPDATE;
  IF v_status = 'pending' AND v_expires <= clock_timestamp() THEN
    UPDATE public.send_approvals SET status = 'expired', decided_at = v_expires WHERE id = NEW.reforward_of;
  ELSIF v_status = 'pending' OR (v_status <> 'expired' AND NEW.renewed_by IS NOT NULL) THEN
    RAISE EXCEPTION 'request_not_expired';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.close_replaced_approval() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS close_replaced_approval ON public.send_approvals;
CREATE TRIGGER close_replaced_approval BEFORE INSERT ON public.send_approvals
  FOR EACH ROW WHEN (NEW.reforward_of IS NOT NULL)
  EXECUTE FUNCTION public.close_replaced_approval();

-- The retry key of the original call follows its email to the new request, so the
-- identical call finds that one instead of queueing a second copy, and the final
-- outcome is recorded on the key. The key ran out with the old deadline, so it is
-- extended to the new one. A key that a retry has already claimed again points
-- elsewhere (or nowhere) and is left alone.
CREATE OR REPLACE FUNCTION public.move_idempotency_to_replacement() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.outbound_idempotency
     SET approval_id = NEW.id, expires_at = greatest(expires_at, NEW.expires_at), updated_at = now()
   WHERE approval_id = NEW.reforward_of AND status = 'pending_approval';
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.move_idempotency_to_replacement() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS move_idempotency_to_replacement ON public.send_approvals;
CREATE TRIGGER move_idempotency_to_replacement AFTER INSERT ON public.send_approvals
  FOR EACH ROW WHEN (NEW.reforward_of IS NOT NULL)
  EXECUTE FUNCTION public.move_idempotency_to_replacement();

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

COMMIT;
