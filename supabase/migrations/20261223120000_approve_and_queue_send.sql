-- Approve a held send and queue it, in one transaction.
--
-- decide.ts marked the request approved and then inserted the `{ approval_id }`
-- marker as two requests. When the first answer was lost, or the process ended in
-- between, the request stayed approved with nothing queued: gone from every list
-- and never sent. Here either both rows are written or neither is, and a repeat
-- matches nothing, because the request is no longer pending.
--
-- DEPLOY ORDER: either way round. Until this exists decide.ts uses the two
-- separate statements, and the function has no caller before decide.ts ships.
-- Idempotent: safe to re-run.

CREATE OR REPLACE FUNCTION public.approve_and_queue_send(
  p_approval_id  uuid,
  p_workspace_id uuid,
  p_revision     integer,
  p_user_id      uuid,
  p_via          text,
  p_decided_at   timestamptz,
  p_send_at      timestamptz,
  p_inbox_id     uuid DEFAULT NULL,
  p_created_at   timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_inbox   uuid;
  v_send_at timestamptz;
BEGIN
  -- The claim: pending, unexpired, and the version the person was shown.
  UPDATE public.send_approvals a
     SET status = 'approved', decided_at = p_decided_at, decided_by = p_user_id, decided_via = p_via
   WHERE a.id = p_approval_id
     AND a.workspace_id = p_workspace_id
     AND a.status = 'pending'
     AND a.revision = p_revision
     AND (a.expires_at IS NULL OR a.expires_at > now())
     AND (p_inbox_id IS NULL OR a.inbox_id = p_inbox_id)
     AND (p_created_at IS NULL OR a.created_at = p_created_at)
  RETURNING a.inbox_id, a.send_at INTO v_inbox, v_send_at;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.scheduled_sends (workspace_id, inbox_id, payload, payload_encrypted, send_at, status)
  VALUES (p_workspace_id, v_inbox, jsonb_build_object('approval_id', p_approval_id), false,
          coalesce(v_send_at, p_send_at), 'pending');
  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION public.approve_and_queue_send(uuid, uuid, integer, uuid, text, timestamptz, timestamptz, uuid, timestamptz) IS
  'The approve decision of apps/web lib/approvals/decide.ts, which has already checked who may decide. True when this call approved and queued the send.';

-- Rule forwards that are approved but not sent yet. The allowance counts a forward
-- when it is sent, so these still have to come out of what is left.
CREATE OR REPLACE FUNCTION public.queued_rule_forwards(p_workspace_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $fn$
  SELECT count(DISTINCT a.id)::integer
  FROM   public.scheduled_sends s
  JOIN   public.send_approvals a
    ON   a.id = CASE WHEN s.payload->>'approval_id' ~ '^[0-9a-fA-F-]{36}$'
                     THEN (s.payload->>'approval_id')::uuid END
  WHERE  s.workspace_id = p_workspace_id
    AND  s.status IN ('pending', 'sending')
    AND  NOT s.payload_encrypted
    AND  a.workspace_id = p_workspace_id
    AND  a.status = 'approved'
    AND  a.operation = 'email_forward'
    AND  a.triage_rule_name IS NOT NULL;
$fn$;

REVOKE ALL ON FUNCTION public.approve_and_queue_send(uuid, uuid, integer, uuid, text, timestamptz, timestamptz, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_and_queue_send(uuid, uuid, integer, uuid, text, timestamptz, timestamptz, uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.queued_rule_forwards(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queued_rule_forwards(uuid) TO service_role;
