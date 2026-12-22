-- ============================================================================
-- 2026-12-23: the dashboard, too, confirms only the automation a person was shown.
-- 20261223150000_no_approval_save_as_shown
--
-- THE GAP. no_approval_rule_save() and no_approval_rule_confirm() record an
-- automation's fingerprint as the automation stands when they run. The dashboard
-- sent ids only, so an edit made with an API key between the dialog opening and
-- the save was recorded as confirmed by somebody who never saw it.
--
-- THE FIX. 20261223100000 closed this for the phone: lock the row, compare it with
-- what was shown, write under the same lock. That comparison moves into one helper,
-- no_approval_automation_as_shown(), which the phone's function and the two new
-- ones here share. The new ones only check, then call the existing writers, so the
-- permission check, the limits and the audit events stay the same.
--
-- An automation already on a rule needs no comparison when the rule is saved: a
-- save never confirms it again, it keeps the fingerprint somebody confirmed.
--
-- Refuses with 22023 no_approval_automation_changed, and writes nothing.
--
-- Apply before the web deploy: the dashboard calls the new functions. The old ones
-- keep their signatures and grants, so the web app that is live keeps working.
-- Existing rules are not touched. Idempotent.
-- ============================================================================

-- What the person was shown: {"filter", "action", "inbox_id", "api_key_id"}.
CREATE OR REPLACE FUNCTION public.no_approval_automation_as_shown(
  p_workspace_id   uuid,
  p_triage_rule_id uuid,
  p_expected       jsonb,
  p_lock           boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_rule record;
BEGIN
  IF p_lock IS NOT FALSE THEN
    SELECT filter, action, inbox_id, api_key_id INTO v_rule FROM public.triage_rules
     WHERE id = p_triage_rule_id AND workspace_id = p_workspace_id AND deleted_at IS NULL
       FOR NO KEY UPDATE;
  ELSE
    SELECT filter, action, inbox_id, api_key_id INTO v_rule FROM public.triage_rules
     WHERE id = p_triage_rule_id AND workspace_id = p_workspace_id AND deleted_at IS NULL;
  END IF;
  RETURN FOUND
     AND jsonb_build_object('filter', v_rule.filter, 'action', v_rule.action,
                            'inbox_id', v_rule.inbox_id, 'api_key_id', v_rule.api_key_id)
         IS NOT DISTINCT FROM p_expected;
END;
$fn$;

-- As 20261223100000, with the comparison taken from the helper.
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
  v_uid      uuid := public.no_approval_require_manager(p_workspace_id);
  v_inbox_id uuid;
  v_answer   jsonb;
  v_id       uuid;
BEGIN
  IF NOT public.no_approval_automation_as_shown(
    p_workspace_id, p_triage_rule_id, p_expected, p_check_only IS FALSE
  ) THEN
    RETURN jsonb_build_object('result', 'changed');
  END IF;
  -- The inbox the automation has, now that it is known to be the one shown.
  v_inbox_id := (p_expected->>'inbox_id')::uuid;

  -- A personal mailbox is decided by its owner alone, whatever their role.
  IF NOT EXISTS (
    SELECT 1 FROM public.inboxes i
     WHERE i.id = v_inbox_id AND i.workspace_id = p_workspace_id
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
    ARRAY[v_inbox_id], p_daily_limit,
    CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_time_zone)
         THEN p_time_zone ELSE 'UTC' END,
    true, true);
  IF (public.no_approval_evaluate(p_triage_rule_id, p_recipients)->>'covered')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'no_approval_not_covered' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object('result', 'saved', 'rule_id', v_id);
END;
$fn$;

-- p_shown: {"<automation id>": {"filter", "action", "inbox_id", "api_key_id"}, ...}
CREATE OR REPLACE FUNCTION public.no_approval_rule_save_as_shown(
  p_workspace_id uuid,
  p_rule_id      uuid,
  p_name         text,
  p_recipients   text[],
  p_scope        text,
  p_automation_ids uuid[],
  p_inbox_ids    uuid[],
  p_daily_limit  integer,
  p_time_zone    text,
  p_verified_senders_only boolean,
  p_enabled      boolean,
  p_shown        jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_automation_id uuid;
BEGIN
  PERFORM public.no_approval_require_manager(p_workspace_id);
  IF p_scope = 'chosen_automations' THEN
    -- Held so that "already on the rule" stays true until the save below.
    PERFORM 1 FROM public.no_approval_rules
      WHERE id = p_rule_id AND workspace_id = p_workspace_id FOR UPDATE;
    -- Always the same order, so two saves can not wait for each other.
    FOR v_automation_id IN
      SELECT DISTINCT wanted.id FROM unnest(p_automation_ids) AS wanted(id)
       WHERE NOT EXISTS (
         SELECT 1 FROM public.no_approval_rule_automations a
          WHERE a.no_approval_rule_id = p_rule_id AND a.workspace_id = p_workspace_id
            AND a.triage_rule_id = wanted.id
       )
       ORDER BY wanted.id
    LOOP
      IF NOT public.no_approval_automation_as_shown(
        p_workspace_id, v_automation_id, p_shown->(v_automation_id::text), true
      ) THEN
        RAISE EXCEPTION 'no_approval_automation_changed' USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;
  RETURN public.no_approval_rule_save(
    p_workspace_id, p_rule_id, p_name, p_recipients, p_scope, p_automation_ids,
    p_inbox_ids, p_daily_limit, p_time_zone, p_verified_senders_only, p_enabled);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.no_approval_rule_confirm_as_shown(
  p_workspace_id   uuid,
  p_rule_id        uuid,
  p_triage_rule_id uuid,
  p_expected       jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  PERFORM public.no_approval_require_manager(p_workspace_id);
  IF NOT public.no_approval_automation_as_shown(p_workspace_id, p_triage_rule_id, p_expected, true) THEN
    RAISE EXCEPTION 'no_approval_automation_changed' USING ERRCODE = '22023';
  END IF;
  RETURN public.no_approval_rule_confirm(p_workspace_id, p_rule_id, p_triage_rule_id);
END;
$fn$;

-- The helper has no permission check of its own: only the functions above call it.
REVOKE ALL ON FUNCTION public.no_approval_automation_as_shown(uuid, uuid, jsonb, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
-- The writers: a user's session only, never the service role.
REVOKE ALL ON FUNCTION public.no_approval_rule_from_forward(uuid, uuid, jsonb, text[], text, integer, text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.no_approval_rule_save_as_shown(uuid, uuid, text, text[], text, uuid[], uuid[], integer, text, boolean, boolean, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.no_approval_rule_confirm_as_shown(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.no_approval_rule_from_forward(uuid, uuid, jsonb, text[], text, integer, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.no_approval_rule_save_as_shown(uuid, uuid, text, text[], text, uuid[], uuid[], integer, text, boolean, boolean, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.no_approval_rule_confirm_as_shown(uuid, uuid, uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.no_approval_automation_as_shown(uuid, uuid, jsonb, boolean) IS
  'Whether an automation is still exactly what a person was shown. Locks it until the caller''s transaction ends.';
COMMENT ON FUNCTION public.no_approval_rule_save_as_shown(uuid, uuid, text, text[], text, uuid[], uuid[], integer, text, boolean, boolean, jsonb) IS
  'no_approval_rule_save, refused when an automation being added is not what the signed-in owner or admin was shown.';
COMMENT ON FUNCTION public.no_approval_rule_confirm_as_shown(uuid, uuid, uuid, jsonb) IS
  'no_approval_rule_confirm, refused when the automation is not what the signed-in owner or admin was shown.';
