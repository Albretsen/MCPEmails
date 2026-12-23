-- ============================================================================
-- 2026-12-23: make a no-approval rule from one held forward, as the person read it.
-- 20261223100000_no_approval_rule_from_forward
--
-- THE GAP. no_approval_rule_save() records each automation's fingerprint as the
-- automation stands when it runs. The phone shows an automation's conditions and
-- asks; an edit between the two would be recorded as confirmed by somebody who
-- never saw it. Reading the automation before and after the save does not close
-- that: an edit undone in between is invisible to both reads.
--
-- THE FIX. This function gets the automation the person was shown, locks the row,
-- and refuses unless it is still exactly that. The rule is saved under the same
-- lock, in the same transaction. The lock also puts repeats and double taps in a
-- line, so the second one finds the first one's rule.
--
-- A function of its own, not another argument on no_approval_rule_save(): a second
-- signature of that name is ambiguous to PostgREST, and its callers do not change.
-- It is narrower than that function and writes through it, so the permission check,
-- the limits and the audit events are the same ones.
--
-- Answers {"result": ...}:
--   open     p_check_only: a rule can be made (nothing is written)
--   covered  forwards like this already go without approval
--   saved    the rule is on
--   changed  the automation is not what the person was shown, or is gone
--   blocked  Pause all is on, or a rule that touches this is off, paused, or has to
--            be checked again. A second rule would go around that.
-- Anything else raises and writes nothing.
--
-- Safe before or after the web deploy: until this exists the phone offers nothing.
-- Idempotent.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.no_approval_rule_from_forward(
  p_workspace_id   uuid,
  p_triage_rule_id uuid,
  p_expected       jsonb,
  p_recipients     text[],
  p_name           text,
  p_daily_limit    integer,
  p_time_zone      text,
  p_check_only     boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid    uuid := public.no_approval_require_manager(p_workspace_id);
  v_rule   record;
  v_answer jsonb;
  v_id     uuid;
BEGIN
  IF p_check_only IS NOT FALSE THEN
    SELECT filter, action, inbox_id, api_key_id INTO v_rule FROM public.triage_rules
     WHERE id = p_triage_rule_id AND workspace_id = p_workspace_id AND deleted_at IS NULL;
  ELSE
    SELECT filter, action, inbox_id, api_key_id INTO v_rule FROM public.triage_rules
     WHERE id = p_triage_rule_id AND workspace_id = p_workspace_id AND deleted_at IS NULL
       FOR NO KEY UPDATE;
  END IF;
  IF NOT FOUND
     OR jsonb_build_object('filter', v_rule.filter, 'action', v_rule.action,
                           'inbox_id', v_rule.inbox_id, 'api_key_id', v_rule.api_key_id)
        IS DISTINCT FROM p_expected THEN
    RETURN jsonb_build_object('result', 'changed');
  END IF;

  -- A personal mailbox is decided by its owner alone, whatever their role.
  IF NOT EXISTS (
    SELECT 1 FROM public.inboxes i
     WHERE i.id = v_rule.inbox_id AND i.workspace_id = p_workspace_id
       AND i.deleted_at IS NULL AND i.parked_at IS NULL
       AND (i.visibility IS DISTINCT FROM 'private' OR i.owner_user_id = v_uid)
  ) THEN
    RETURN jsonb_build_object('result', 'changed');
  END IF;

  IF EXISTS (SELECT 1 FROM public.no_approval_workspace_state s
              WHERE s.workspace_id = p_workspace_id AND s.paused_at IS NOT NULL) THEN
    RETURN jsonb_build_object('result', 'blocked');
  END IF;
  v_answer := public.no_approval_evaluate(p_triage_rule_id, p_recipients);
  IF (v_answer->>'covered')::boolean THEN
    RETURN jsonb_build_object('result', 'covered');
  ELSIF v_answer->>'reason' IN ('rule_gone', 'recipients_changed') THEN
    RETURN jsonb_build_object('result', 'changed');
  ELSIF v_answer->>'reason' IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'blocked');
  ELSIF p_check_only IS NOT FALSE THEN
    RETURN jsonb_build_object('result', 'open');
  END IF;

  v_id := public.no_approval_rule_save(
    p_workspace_id, NULL, p_name, p_recipients, 'chosen_automations', ARRAY[p_triage_rule_id],
    ARRAY[v_rule.inbox_id], p_daily_limit,
    CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_time_zone)
         THEN p_time_zone ELSE 'UTC' END,
    true, true);
  IF (public.no_approval_evaluate(p_triage_rule_id, p_recipients)->>'covered')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'no_approval_not_covered' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object('result', 'saved', 'rule_id', v_id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.no_approval_rule_from_forward(uuid, uuid, jsonb, text[], text, integer, text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.no_approval_rule_from_forward(uuid, uuid, jsonb, text[], text, integer, text, boolean)
  TO authenticated;

COMMENT ON FUNCTION public.no_approval_rule_from_forward(uuid, uuid, jsonb, text[], text, integer, text, boolean) IS
  'A no-approval rule for one automation, only if it still is exactly what the signed-in owner or admin was shown.';
