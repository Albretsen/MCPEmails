-- ============================================================
-- MCPEmails: leaving a workspace cleanly, and handing over ownership
-- 20261201130000_member_leave_and_ownership_transfer
--
-- Linear MCPE-6 (Members milestone).
--
-- 1. move_member_mailboxes_on_leave(workspace, user)
--    Called by the remove-member and leave routes BEFORE the membership row
--    is deleted.
--      * The person's PRIVATE mailboxes move to a workspace they own, with the
--        same inbox ids, so their automations, keys in that workspace and
--        history keep working. Every table that carries both inbox_id and
--        workspace_id follows the mailbox. If they own no other workspace, one
--        is created for them (free plan, like signup does).
--        If that workspace already has a live mailbox with the same address,
--        the leftover copy is disconnected instead (they already have it).
--      * COMPANY mailboxes they connected stay in the workspace and are
--        handed to the workspace owner, so no mailbox is left with an owner
--        who is not a member.
--      * Keys in the old workspace that were limited to a moved mailbox drop
--        it; a key left with no mailbox at all is revoked (an empty list
--        would otherwise mean "every mailbox").
--
-- 2. transfer_workspace_ownership(workspace, new_owner)
--    The owner hands the workspace to another member. The new owner gets the
--    'owner' role and workspaces.owner_id; the old owner becomes an admin and
--    can then leave like anyone else.
--
-- 3. inboxes_owner_guard learns one exception: these functions may change the
--    owner of a live mailbox, signalled by a transaction-local setting that
--    only SECURITY DEFINER code running as the table owner can rely on.
--
-- Both functions are service_role only. Authorization (who may remove whom,
-- only the owner may transfer) is checked in the API routes.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Owner guard: allow a deliberate hand-over
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.inboxes_owner_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.owner_user_id IS NULL THEN
      NEW.owner_user_id := COALESCE(
        auth.uid(),
        (SELECT w.owner_id FROM public.workspaces w WHERE w.id = NEW.workspace_id)
      );
    END IF;
    -- BEFORE INSERT triggers run before ON CONFLICT's check, so a retired row
    -- no longer conflicts and the upsert takes the INSERT path.
    IF NEW.deleted_at IS NULL AND NEW.email_address IS NOT NULL THEN
      UPDATE public.inboxes o
         SET email_address = o.email_address || '#retired-' || o.id::text
       WHERE o.workspace_id = NEW.workspace_id
         AND o.email_address = NEW.email_address
         AND o.deleted_at IS NOT NULL
         AND o.owner_user_id IS DISTINCT FROM NEW.owner_user_id;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
    -- Revival: a fresh connection.
    IF NEW.owner_user_id IS NULL THEN
      NEW.owner_user_id := COALESCE(OLD.owner_user_id,
        (SELECT w.owner_id FROM public.workspaces w WHERE w.id = NEW.workspace_id));
    END IF;
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
      NEW.visibility := 'private';
    END IF;
    RETURN NEW;
  END IF;

  -- A deliberate hand-over by move_member_mailboxes_on_leave. The new owner
  -- must be a member of the mailbox's workspace.
  IF current_setting('mcpemails.inbox_owner_handover', true) = 'on'
     AND NEW.owner_user_id IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.workspace_members wm
        WHERE wm.workspace_id = NEW.workspace_id AND wm.user_id = NEW.owner_user_id
     ) THEN
    RETURN NEW;
  END IF;

  -- A live inbox keeps its owner. Clearing it is allowed: that is the
  -- ON DELETE SET NULL of the owner's account (blocking it would block
  -- account deletion).
  IF OLD.owner_user_id IS NOT NULL AND NEW.owner_user_id IS NOT NULL THEN
    NEW.owner_user_id := OLD.owner_user_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.inboxes_owner_guard() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 2. Move a leaving member's mailboxes
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.move_member_mailboxes_on_leave(
  p_workspace_id uuid,
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ws_owner   uuid;
  v_target     uuid;
  v_created    boolean := false;
  v_inbox      record;
  v_tbl        record;
  v_moved      uuid[] := '{}';
  v_dropped    uuid[] := '{}';
  v_handed     integer := 0;
  v_name       text;
  v_email      text;
  v_base_slug  text;
  v_slug       text;
  v_suffix     integer := 0;
BEGIN
  SELECT w.owner_id INTO v_ws_owner
    FROM public.workspaces w
   WHERE w.id = p_workspace_id AND w.deleted_at IS NULL;
  IF v_ws_owner IS NULL THEN
    RAISE EXCEPTION 'workspace_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_ws_owner = p_user_id THEN
    RAISE EXCEPTION 'owner_cannot_leave' USING ERRCODE = 'P0001';
  END IF;

  -- Private mailboxes go with the person.
  IF EXISTS (
    SELECT 1 FROM public.inboxes i
     WHERE i.workspace_id = p_workspace_id AND i.owner_user_id = p_user_id
       AND i.visibility = 'private' AND i.deleted_at IS NULL
  ) THEN
    SELECT w.id INTO v_target
      FROM public.workspaces w
     WHERE w.owner_id = p_user_id AND w.deleted_at IS NULL AND w.id <> p_workspace_id
     ORDER BY w.created_at
     LIMIT 1;

    IF v_target IS NULL THEN
      SELECT u.email, COALESCE(NULLIF(BTRIM(u.display_name), ''), SPLIT_PART(u.email, '@', 1))
        INTO v_email, v_name
        FROM public.users u WHERE u.id = p_user_id;
      v_name := COALESCE(v_name, 'Workspace');
      v_base_slug := LOWER(REGEXP_REPLACE(REGEXP_REPLACE(v_name, '[^a-zA-Z0-9]+', '-', 'g'), '^-+|-+$', '', 'g'));
      IF v_base_slug = '' THEN v_base_slug := 'workspace'; END IF;
      v_slug := v_base_slug;
      WHILE EXISTS (SELECT 1 FROM public.workspaces WHERE workspaces.slug = v_slug) LOOP
        v_suffix := v_suffix + 1;
        v_slug := v_base_slug || '-' || v_suffix::text;
      END LOOP;

      INSERT INTO public.workspaces (owner_id, slug, display_name, plan)
      VALUES (p_user_id, v_slug, v_name, 'free')
      RETURNING id INTO v_target;
      INSERT INTO public.workspace_members (workspace_id, user_id, role)
      VALUES (v_target, p_user_id, 'owner');
      v_created := true;
    END IF;

    FOR v_inbox IN
      SELECT i.id, i.email_address FROM public.inboxes i
       WHERE i.workspace_id = p_workspace_id AND i.owner_user_id = p_user_id
         AND i.visibility = 'private' AND i.deleted_at IS NULL
       ORDER BY i.created_at
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.inboxes t
         WHERE t.workspace_id = v_target AND t.email_address = v_inbox.email_address
           AND t.deleted_at IS NULL
      ) THEN
        -- They already have this address in their own workspace.
        UPDATE public.inboxes SET deleted_at = now() WHERE id = v_inbox.id;
        v_dropped := v_dropped || v_inbox.id;
        CONTINUE;
      END IF;

      UPDATE public.inboxes SET workspace_id = v_target WHERE id = v_inbox.id;

      -- Rows that belong to this mailbox follow it (after the mailbox itself,
      -- since several tables check that inbox and workspace match). Partitions
      -- are reached through their parent.
      FOR v_tbl IN
        SELECT c.relname
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
         WHERE c.relkind IN ('r', 'p')
           AND NOT c.relispartition
           AND c.relname <> 'inboxes'
           AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'inbox_id' AND NOT a.attisdropped)
           AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'workspace_id' AND NOT a.attisdropped)
      LOOP
        EXECUTE format(
          'UPDATE public.%I SET workspace_id = $1 WHERE inbox_id = $2 AND workspace_id = $3',
          v_tbl.relname
        ) USING v_target, v_inbox.id, p_workspace_id;
      END LOOP;

      v_moved := v_moved || v_inbox.id;
    END LOOP;

    -- Keys left in the old workspace stop pointing at mailboxes that left.
    UPDATE public.api_keys k
       SET inbox_ids = ARRAY(SELECT x FROM unnest(k.inbox_ids) AS x WHERE NOT (x = ANY (v_moved || v_dropped)))
     WHERE k.workspace_id = p_workspace_id
       AND k.inbox_ids && (v_moved || v_dropped);
    UPDATE public.api_keys k
       SET deleted_at = now()
     WHERE k.workspace_id = p_workspace_id
       AND k.deleted_at IS NULL
       AND k.inbox_ids IS NOT NULL
       AND cardinality(k.inbox_ids) = 0;
  END IF;

  -- Company mailboxes stay and are handed to the workspace owner.
  PERFORM set_config('mcpemails.inbox_owner_handover', 'on', true);
  UPDATE public.inboxes i
     SET owner_user_id = v_ws_owner
   WHERE i.workspace_id = p_workspace_id
     AND i.owner_user_id = p_user_id
     AND i.visibility = 'company'
     AND i.deleted_at IS NULL;
  GET DIAGNOSTICS v_handed = ROW_COUNT;
  PERFORM set_config('mcpemails.inbox_owner_handover', 'off', true);

  RETURN jsonb_build_object(
    'target_workspace_id', v_target,
    'target_created', v_created,
    'moved_inbox_ids', to_jsonb(v_moved),
    'disconnected_duplicate_ids', to_jsonb(v_dropped),
    'company_inboxes_handed_over', v_handed
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.move_member_mailboxes_on_leave(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.move_member_mailboxes_on_leave(uuid, uuid) TO service_role;

-- ------------------------------------------------------------
-- 3. Ownership transfer
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_workspace_ownership(
  p_workspace_id uuid,
  p_new_owner_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_owner uuid;
  v_role      text;
BEGIN
  SELECT w.owner_id INTO v_old_owner
    FROM public.workspaces w
   WHERE w.id = p_workspace_id AND w.deleted_at IS NULL
   FOR UPDATE;
  IF v_old_owner IS NULL THEN
    RAISE EXCEPTION 'workspace_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_old_owner = p_new_owner_id THEN
    RAISE EXCEPTION 'already_owner' USING ERRCODE = 'P0001';
  END IF;

  SELECT wm.role INTO v_role
    FROM public.workspace_members wm
   WHERE wm.workspace_id = p_workspace_id AND wm.user_id = p_new_owner_id;
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'not_a_member' USING ERRCODE = 'P0001';
  END IF;
  IF v_role = 'viewer' THEN
    RAISE EXCEPTION 'viewer_cannot_own' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.workspace_members
     SET role = 'admin'
   WHERE workspace_id = p_workspace_id AND user_id = v_old_owner;
  UPDATE public.workspace_members
     SET role = 'owner'
   WHERE workspace_id = p_workspace_id AND user_id = p_new_owner_id;
  UPDATE public.workspaces
     SET owner_id = p_new_owner_id
   WHERE id = p_workspace_id;

  RETURN jsonb_build_object(
    'previous_owner_id', v_old_owner,
    'new_owner_id', p_new_owner_id,
    'previous_role_of_new_owner', v_role
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.transfer_workspace_ownership(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.transfer_workspace_ownership(uuid, uuid) TO service_role;

-- ------------------------------------------------------------
-- 4. Audit: ownership transfers show in the Security view
-- ------------------------------------------------------------
ALTER TABLE public.workspace_audit_events
  DROP CONSTRAINT IF EXISTS workspace_audit_events_kind_check;
ALTER TABLE public.workspace_audit_events
  ADD CONSTRAINT workspace_audit_events_kind_check CHECK (kind IN (
    'invite_sent',
    'invite_cancelled',
    'invite_accepted',
    'member_removed',
    'member_left',
    'role_changed',
    'inbox_visibility_changed',
    'recipient_rule_changed',
    'approval_window_changed',
    'ownership_transferred'
  ));
