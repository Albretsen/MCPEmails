-- ============================================================
-- MCPEmails: per-mailbox "can read" / "can send"; personal stays private
-- 20261201210000_mailbox_access_read_send
--
-- Linear MCPE-3 and MCPE-4 (Access controls milestone).
--
-- THE MODEL
-- ---------
-- Every mailbox is one of two kinds (inboxes.visibility, 20261111190000):
--
--   personal ('private')  only the person who connected it (owner_user_id).
--                         Never the workspace owner, never admins, not even
--                         as metadata: they get a per-person COUNT only
--                         (workspace_personal_mailbox_counts).
--   company  ('company')  controlled by the workspace owner and admins and
--                         shared with
--                           everyone      inboxes.everyone_access = 'read'|'send'
--                                         (includes people who join later)
--                           chosen people inboxes.everyone_access IS NULL
--                         Per-person rows in inbox_access ('read'|'send')
--                         override the everyone level for that person, both
--                         ways ("everyone can send, Kari can only read").
--
-- "can read" covers reading, searching and drafting. Everything else that
-- acts on the mailbox (send, reply, forward, schedule, delete, move, flag,
-- folders, automations, signature) needs "can send". The operation table
-- lives in supabase/functions/mcp-server/mailbox-access.ts and is the one
-- access decision for the MCP server and the web client (client-api).
--
-- inbox_access_level(inbox, user) is THE rule in SQL. Every helper below
-- (inbox_visible_to, visible_inbox_ids, my_visible_inbox_ids,
-- credential_inbox_scope, workspace_inbox_directory) and through them every
-- RLS policy that checks my_visible_inbox_ids is rebuilt on it.
--
-- WHAT EXISTING DATA KEEPS
-- ------------------------
--   * company mailboxes: everyone_access := 'send' (today every member could
--     use them, the role deciding read or send);
--   * the Viewer role is retired: each viewer becomes a member with a
--     'read' row on every live company mailbox of the workspace, so they keep
--     exactly what they had. A later insert or role change to 'viewer' (an
--     old invite being accepted) is converted the same way by a trigger.
--   * personal mailboxes: unchanged.
--
-- Mailbox ids never change: changing the kind or the access only touches
-- columns and inbox_access rows, so keys, automations and history keep
-- working.
-- ============================================================

-- ------------------------------------------------------------
-- 1. inboxes.everyone_access
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'inboxes' AND column_name = 'everyone_access'
  ) THEN
    ALTER TABLE public.inboxes ADD COLUMN everyone_access text;
    -- Backfill once, only when the column is new: company mailboxes keep
    -- "every member". A re-run must not reopen a chosen-people mailbox.
    UPDATE public.inboxes SET everyone_access = 'send' WHERE visibility = 'company';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.inboxes'::regclass AND conname = 'inboxes_everyone_access_check'
  ) THEN
    ALTER TABLE public.inboxes
      ADD CONSTRAINT inboxes_everyone_access_check
      CHECK (everyone_access IS NULL OR everyone_access IN ('read', 'send'));
  END IF;
END $$;

COMMENT ON COLUMN public.inboxes.everyone_access IS
  'Company mailboxes: what every workspace member gets (''read'' or ''send''); NULL = only the '
  'people listed in inbox_access. Always NULL on a personal (private) mailbox. Changed by owner/admin '
  'through set_inbox_access().';

GRANT SELECT (everyone_access) ON public.inboxes TO authenticated;

-- ------------------------------------------------------------
-- 2. inbox_access: per-person access on a company mailbox
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inbox_access (
  inbox_id    uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  access      text NOT NULL CHECK (access IN ('read', 'send')),
  granted_by  uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (inbox_id, user_id)
);

CREATE INDEX IF NOT EXISTS inbox_access_user_idx ON public.inbox_access (user_id);

COMMENT ON TABLE public.inbox_access IS
  'Per-person access on a COMPANY mailbox (MCPE-3). Overrides inboxes.everyone_access for that '
  'person. Written only by set_inbox_access() and the triggers in 20261201210000. Rows on a '
  'personal mailbox are deleted when it becomes personal and ignored by inbox_access_level().';

ALTER TABLE public.inbox_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.inbox_access FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inbox_access TO authenticated;
GRANT ALL ON TABLE public.inbox_access TO service_role;

-- A person reads their own rows; owner and admin read every row of their
-- workspace's mailboxes (they decide them). Nobody writes through the API.
DROP POLICY IF EXISTS "inbox_access_select" ON public.inbox_access;
CREATE POLICY "inbox_access_select"
  ON public.inbox_access FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
        FROM public.inboxes i
        JOIN public.workspace_members wm
          ON wm.workspace_id = i.workspace_id
         AND wm.user_id = (SELECT auth.uid())
         AND wm.role IN ('owner', 'admin')
       WHERE i.id = inbox_access.inbox_id
    )
  );

-- ------------------------------------------------------------
-- 3. The rule
-- ------------------------------------------------------------
-- The level from the row values alone (no membership check). Pure, so the
-- set-returning helpers can call it per row without a lookup.
CREATE OR REPLACE FUNCTION public.inbox_level_of(
  p_visibility text,
  p_owner_user_id uuid,
  p_everyone_access text,
  p_grant text,
  p_user_id uuid
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
           WHEN p_user_id IS NULL THEN NULL
           WHEN p_visibility = 'private' THEN
             CASE WHEN p_owner_user_id = p_user_id THEN 'send' END
           WHEN p_visibility = 'company' THEN
             COALESCE(p_grant, p_everyone_access)
         END;
$$;

-- 'send', 'read' or NULL (no access). Requires membership of the inbox's
-- live workspace. Ignores deleted_at and parked_at on purpose, like
-- inbox_visible_to always has: callers keep their own reachability filters.
CREATE OR REPLACE FUNCTION public.inbox_access_level(p_inbox_id uuid, p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, p_user_id)
    FROM public.inboxes i
    JOIN public.workspace_members wm ON wm.workspace_id = i.workspace_id AND wm.user_id = p_user_id
    JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
    LEFT JOIN public.inbox_access a ON a.inbox_id = i.id AND a.user_id = p_user_id
   WHERE i.id = p_inbox_id
     AND p_user_id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.inbox_visible_to(p_inbox_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.inbox_access_level(p_inbox_id, p_user_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.inbox_send_allowed(p_inbox_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.inbox_access_level(p_inbox_id, p_user_id) IS NOT DISTINCT FROM 'send';
$$;

-- Every (inbox, level) in p_workspace_id that p_user_id can reach.
CREATE OR REPLACE FUNCTION public.user_inbox_levels(p_workspace_id uuid, p_user_id uuid)
RETURNS TABLE (inbox_id uuid, access text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id, public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, p_user_id)
    FROM public.inboxes i
    JOIN public.workspace_members wm ON wm.workspace_id = i.workspace_id AND wm.user_id = p_user_id
    JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
    LEFT JOIN public.inbox_access a ON a.inbox_id = i.id AND a.user_id = p_user_id
   WHERE i.workspace_id = p_workspace_id
     AND p_user_id IS NOT NULL
     AND public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, p_user_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.visible_inbox_ids(p_workspace_id uuid, p_user_id uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ARRAY(SELECT l.inbox_id FROM public.user_inbox_levels(p_workspace_id, p_user_id) l);
$$;

-- The signed-in user's (inbox, level) across every workspace.
CREATE OR REPLACE FUNCTION public.my_inbox_access()
RETURNS TABLE (inbox_id uuid, access text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id, public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, auth.uid())
    FROM public.inboxes i
    JOIN public.workspace_members wm ON wm.workspace_id = i.workspace_id AND wm.user_id = auth.uid()
    JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
    LEFT JOIN public.inbox_access a ON a.inbox_id = i.id AND a.user_id = auth.uid()
   WHERE public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, auth.uid()) IS NOT NULL;
$$;

-- Used by every RLS policy that exposes an inbox's content (20261111190000,
-- 20261111190100). Same signature, new rule.
CREATE OR REPLACE FUNCTION public.my_visible_inbox_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ARRAY(SELECT m.inbox_id FROM public.my_inbox_access() m);
$$;

CREATE OR REPLACE FUNCTION public.my_sendable_inbox_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ARRAY(SELECT m.inbox_id FROM public.my_inbox_access() m WHERE m.access = 'send');
$$;

-- Who may read this inbox (web push recipients, client-api/push/store.ts).
CREATE OR REPLACE FUNCTION public.inbox_reader_ids(p_inbox_id uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ARRAY(
    SELECT wm.user_id
      FROM public.inboxes i
      JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
      JOIN public.workspace_members wm ON wm.workspace_id = i.workspace_id
      LEFT JOIN public.inbox_access a ON a.inbox_id = i.id AND a.user_id = wm.user_id
     WHERE i.id = p_inbox_id
       AND public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, wm.user_id) IS NOT NULL
     ORDER BY wm.user_id
  );
$$;

-- ------------------------------------------------------------
-- 4. credential_inbox_scope: read AND send
-- ------------------------------------------------------------
-- Same contract as 20261111190000 for `restricted` / `inbox_ids`, plus:
--
--   "send_restricted": true, "send_inbox_ids": [...]
--       present only when the creator can merely READ some mailbox the key
--       reaches. Every operation beyond reading and drafting must use this
--       list instead (an EMPTY list sends from nothing). Absent: the key's
--       read list is also its send list (every workspace without a read-only
--       mailbox, so every answer from before this migration is unchanged).
--
-- A key or OAuth grant can only narrow this, never widen it: both lists are
-- intersected with the key's own allow-list.
CREATE OR REPLACE FUNCTION public.credential_inbox_scope(
  p_workspace_id uuid,
  p_user_id uuid,
  p_inbox_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user      uuid;
  v_hidden    uuid[];
  v_readonly  uuid[];
  v_ids       uuid[];
  v_send      uuid[];
  v_out       jsonb;
BEGIN
  SELECT COALESCE(p_user_id, w.owner_id) INTO v_user
    FROM public.workspaces w
   WHERE w.id = p_workspace_id AND w.deleted_at IS NULL;

  IF v_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
     WHERE wm.workspace_id = p_workspace_id AND wm.user_id = v_user
  ) THEN
    RETURN jsonb_build_object('restricted', true, 'inbox_ids', '[]'::jsonb);
  END IF;

  -- Every inbox row of the workspace (deleted ones too, as before: history
  -- reads by id stay governed by the same rule).
  SELECT
    COALESCE(array_agg(i.id) FILTER (WHERE public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, v_user) IS NULL), '{}'),
    COALESCE(array_agg(i.id) FILTER (WHERE public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, v_user) = 'read'), '{}')
    INTO v_hidden, v_readonly
    FROM public.inboxes i
    LEFT JOIN public.inbox_access a ON a.inbox_id = i.id AND a.user_id = v_user
   WHERE i.workspace_id = p_workspace_id;

  IF cardinality(v_hidden) = 0 THEN
    v_out := jsonb_build_object('restricted', false, 'inbox_ids', to_jsonb(p_inbox_ids));
    IF p_inbox_ids IS NOT NULL AND cardinality(p_inbox_ids) > 0 THEN
      v_ids := p_inbox_ids;
    ELSE
      v_ids := ARRAY(SELECT i.id FROM public.inboxes i WHERE i.workspace_id = p_workspace_id ORDER BY i.id);
    END IF;
  ELSE
    IF p_inbox_ids IS NOT NULL AND cardinality(p_inbox_ids) > 0 THEN
      v_ids := ARRAY(SELECT x FROM unnest(p_inbox_ids) AS x WHERE NOT (x = ANY (v_hidden)));
    ELSE
      v_ids := ARRAY(
        SELECT i.id FROM public.inboxes i
         WHERE i.workspace_id = p_workspace_id
           AND NOT (i.id = ANY (v_hidden))
         ORDER BY i.id
      );
    END IF;
    v_out := jsonb_build_object('restricted', true, 'inbox_ids', to_jsonb(v_ids));
  END IF;

  IF cardinality(v_readonly) > 0 THEN
    v_send := ARRAY(SELECT x FROM unnest(v_ids) AS x WHERE NOT (x = ANY (v_readonly)));
    v_out := v_out || jsonb_build_object('send_restricted', true, 'send_inbox_ids', to_jsonb(v_send));
  END IF;

  RETURN v_out;
END;
$$;

-- ------------------------------------------------------------
-- 5. RLS: inboxes, and the one write policy that acts on an inbox
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "inboxes_select_members" ON public.inboxes;
CREATE POLICY "inboxes_select_members"
  ON public.inboxes FOR SELECT
  TO authenticated
  USING (
    workspace_id = ANY(public.my_workspace_ids())
    AND deleted_at IS NULL
    AND id = ANY ((SELECT public.my_visible_inbox_ids())::uuid[])
  );

-- Cancelling a scheduled send acts on the mailbox: "can send" only.
DROP POLICY IF EXISTS "scheduled_sends_cancel_members" ON public.scheduled_sends;
CREATE POLICY "scheduled_sends_cancel_members"
  ON public.scheduled_sends FOR UPDATE
  TO authenticated
  USING (
    workspace_id = ANY(public.scheduled_sends_operator_workspace_ids())
    AND status = 'pending'
    AND (inbox_id IS NULL OR inbox_id = ANY ((SELECT public.my_sendable_inbox_ids())::uuid[]))
  )
  WITH CHECK (
    workspace_id = ANY(public.scheduled_sends_operator_workspace_ids())
    AND status = 'cancelled'
  );

-- ------------------------------------------------------------
-- 6. Dashboard directory: company mailboxes and your own, never anyone
--    else's personal mailbox (MCPE-4). Owners and admins see every company
--    mailbox (they control them) with its sharing; everyone else sees what
--    they can reach. Return type changes, so drop first.
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.workspace_inbox_directory(uuid);
CREATE FUNCTION public.workspace_inbox_directory(p_workspace_id uuid)
RETURNS TABLE (
  id                 uuid,
  email_address      text,
  display_name       text,
  provider           text,
  service            text,
  status             text,
  visibility         text,
  owner_user_id      uuid,
  owner_email        text,
  owner_display_name text,
  parked_at          timestamptz,
  created_at         timestamptz,
  can_access         boolean,
  my_access          text,
  everyone_access    text,
  grants             jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT wm.role
      FROM public.workspace_members wm
      JOIN public.workspaces w ON w.id = wm.workspace_id AND w.deleted_at IS NULL
     WHERE wm.workspace_id = p_workspace_id AND wm.user_id = auth.uid()
  ),
  rows AS (
    SELECT i.*, a.access AS my_grant,
           public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, auth.uid()) AS lvl
      FROM public.inboxes i
      LEFT JOIN public.inbox_access a ON a.inbox_id = i.id AND a.user_id = auth.uid()
     WHERE i.workspace_id = p_workspace_id
       AND i.deleted_at IS NULL
  )
  SELECT r.id, r.email_address, r.display_name, r.provider, r.service, r.status,
         r.visibility, r.owner_user_id, u.email, u.display_name, r.parked_at, r.created_at,
         r.lvl IS NOT NULL AS can_access,
         r.lvl AS my_access,
         r.everyone_access,
         CASE WHEN me.role IN ('owner', 'admin') AND r.visibility = 'company' THEN
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object('user_id', g.user_id, 'access', g.access) ORDER BY g.user_id)
               FROM public.inbox_access g
               JOIN public.workspace_members gm ON gm.workspace_id = r.workspace_id AND gm.user_id = g.user_id
              WHERE g.inbox_id = r.id
           ), '[]'::jsonb)
         END AS grants
    FROM rows r
    JOIN me ON true
    LEFT JOIN public.users u ON u.id = r.owner_user_id
   WHERE r.lvl IS NOT NULL
      OR (me.role IN ('owner', 'admin') AND r.visibility = 'company')
   ORDER BY r.created_at;
$$;

-- What owners and admins get about personal mailboxes: a count per person
-- (MCPE-4: "2 personal mailboxes"). Everyone else gets only their own row.
CREATE OR REPLACE FUNCTION public.workspace_personal_mailbox_counts(p_workspace_id uuid)
RETURNS TABLE (user_id uuid, personal_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT wm.role
      FROM public.workspace_members wm
      JOIN public.workspaces w ON w.id = wm.workspace_id AND w.deleted_at IS NULL
     WHERE wm.workspace_id = p_workspace_id AND wm.user_id = auth.uid()
  )
  SELECT i.owner_user_id, count(*)::int
    FROM public.inboxes i
    JOIN me ON true
   WHERE i.workspace_id = p_workspace_id
     AND i.deleted_at IS NULL
     AND i.visibility = 'private'
     AND i.owner_user_id IS NOT NULL
     AND (me.role IN ('owner', 'admin') OR i.owner_user_id = auth.uid())
   GROUP BY i.owner_user_id
   ORDER BY i.owner_user_id;
$$;

REVOKE EXECUTE ON FUNCTION public.inbox_level_of(text, uuid, text, text, uuid)      FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.inbox_access_level(uuid, uuid)                   FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.inbox_visible_to(uuid, uuid)                     FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.inbox_send_allowed(uuid, uuid)                   FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.user_inbox_levels(uuid, uuid)                    FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.visible_inbox_ids(uuid, uuid)                    FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.inbox_reader_ids(uuid)                           FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.credential_inbox_scope(uuid, uuid, uuid[])       FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.my_inbox_access()                                FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_visible_inbox_ids()                           FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_sendable_inbox_ids()                          FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.workspace_inbox_directory(uuid)                  FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.workspace_personal_mailbox_counts(uuid)          FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.inbox_level_of(text, uuid, text, text, uuid)      TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.inbox_access_level(uuid, uuid)                   TO service_role;
GRANT  EXECUTE ON FUNCTION public.inbox_visible_to(uuid, uuid)                     TO service_role;
GRANT  EXECUTE ON FUNCTION public.inbox_send_allowed(uuid, uuid)                   TO service_role;
GRANT  EXECUTE ON FUNCTION public.user_inbox_levels(uuid, uuid)                    TO service_role;
GRANT  EXECUTE ON FUNCTION public.visible_inbox_ids(uuid, uuid)                    TO service_role;
GRANT  EXECUTE ON FUNCTION public.inbox_reader_ids(uuid)                           TO service_role;
GRANT  EXECUTE ON FUNCTION public.credential_inbox_scope(uuid, uuid, uuid[])       TO service_role;
GRANT  EXECUTE ON FUNCTION public.my_inbox_access()                                TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.my_visible_inbox_ids()                           TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.my_sendable_inbox_ids()                          TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.workspace_inbox_directory(uuid)                  TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.workspace_personal_mailbox_counts(uuid)          TO authenticated, service_role;

-- ------------------------------------------------------------
-- 7. Access follows the kind
-- ------------------------------------------------------------
--   becomes personal: no everyone level, no per-person rows;
--   becomes company (a person hands their mailbox to the company, or an
--   insert that names 'company'): everyone can send unless the writer set a
--   level, which is the meaning "company-wide" has always had.
CREATE OR REPLACE FUNCTION public.inboxes_visibility_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.visibility = 'private' THEN
    NEW.everyone_access := NULL;
    IF TG_OP = 'UPDATE' AND OLD.visibility IS DISTINCT FROM 'private' THEN
      DELETE FROM public.inbox_access WHERE inbox_id = NEW.id;
    END IF;
  ELSIF NEW.visibility = 'company'
        AND (TG_OP = 'INSERT' OR OLD.visibility IS DISTINCT FROM 'company')
        AND NEW.everyone_access IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.inbox_access a WHERE a.inbox_id = NEW.id) THEN
    NEW.everyone_access := 'send';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.inboxes_visibility_access() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS inboxes_visibility_access ON public.inboxes;
CREATE TRIGGER inboxes_visibility_access
  BEFORE INSERT OR UPDATE OF visibility, everyone_access ON public.inboxes
  FOR EACH ROW EXECUTE FUNCTION public.inboxes_visibility_access();

-- ------------------------------------------------------------
-- 8. Members: viewers become read-only members; leaving drops the rows
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.workspace_members_viewer_to_read()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'viewer' THEN
    NEW.role := 'member';
    INSERT INTO public.inbox_access (inbox_id, user_id, access)
    SELECT i.id, NEW.user_id, 'read'
      FROM public.inboxes i
     WHERE i.workspace_id = NEW.workspace_id
       AND i.visibility = 'company'
       AND i.deleted_at IS NULL
       AND i.everyone_access IS NOT NULL
    ON CONFLICT (inbox_id, user_id) DO UPDATE SET access = 'read', updated_at = now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.workspace_members_viewer_to_read() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS workspace_members_viewer_to_read ON public.workspace_members;
CREATE TRIGGER workspace_members_viewer_to_read
  BEFORE INSERT OR UPDATE OF role ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.workspace_members_viewer_to_read();

CREATE OR REPLACE FUNCTION public.workspace_members_drop_inbox_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.inbox_access a
   USING public.inboxes i
   WHERE a.inbox_id = i.id
     AND i.workspace_id = OLD.workspace_id
     AND a.user_id = OLD.user_id;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.workspace_members_drop_inbox_access() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS workspace_members_drop_inbox_access ON public.workspace_members;
CREATE TRIGGER workspace_members_drop_inbox_access
  AFTER DELETE ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.workspace_members_drop_inbox_access();

-- Today's viewers: same access, new shape.
INSERT INTO public.inbox_access (inbox_id, user_id, access)
SELECT i.id, wm.user_id, 'read'
  FROM public.workspace_members wm
  JOIN public.inboxes i ON i.workspace_id = wm.workspace_id
 WHERE wm.role = 'viewer'
   AND i.visibility = 'company'
   AND i.deleted_at IS NULL
ON CONFLICT (inbox_id, user_id) DO NOTHING;
UPDATE public.workspace_members SET role = 'member' WHERE role = 'viewer';

-- ------------------------------------------------------------
-- 9. Changing access (owner/admin), and company -> personal
-- ------------------------------------------------------------
-- p_set_everyone false leaves everyone_access alone. p_grants is a PATCH:
-- [{"user_id": "...", "access": "read" | "send" | null}], null removes the
-- person's row. Every user must be a member of the mailbox's workspace.
-- Returns what changed, for the audit log:
--   {"inbox_id", "email_address", "everyone": {"from","to"} | null,
--    "changes": [{"user_id","from","to"}], "self": bool}
-- Errors (P0001): not_found, not_company, not_admin, not_member, bad_access.
CREATE OR REPLACE FUNCTION public.set_inbox_access(
  p_inbox_id uuid,
  p_actor uuid,
  p_set_everyone boolean,
  p_everyone text,
  p_grants jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inbox    record;
  v_item     jsonb;
  v_user     uuid;
  v_access   text;
  v_old      text;
  v_changes  jsonb := '[]'::jsonb;
  v_everyone jsonb := NULL;
  v_self     boolean := false;
BEGIN
  SELECT i.id, i.workspace_id, i.visibility, i.everyone_access, i.email_address
    INTO v_inbox
    FROM public.inboxes i
    JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
   WHERE i.id = p_inbox_id AND i.deleted_at IS NULL
   FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
     WHERE wm.workspace_id = v_inbox.workspace_id AND wm.user_id = p_actor AND wm.role IN ('owner', 'admin')
  ) THEN
    -- Same answer as a missing mailbox for a personal one (no oracle).
    IF v_inbox.visibility = 'private' THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001'; END IF;
    RAISE EXCEPTION 'not_admin' USING ERRCODE = 'P0001';
  END IF;
  IF v_inbox.visibility <> 'company' THEN
    -- A personal mailbox is nobody else's business, admins included.
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_set_everyone THEN
    IF p_everyone IS NOT NULL AND p_everyone NOT IN ('read', 'send') THEN
      RAISE EXCEPTION 'bad_access' USING ERRCODE = 'P0001';
    END IF;
    IF p_everyone IS DISTINCT FROM v_inbox.everyone_access THEN
      UPDATE public.inboxes SET everyone_access = p_everyone, updated_at = now() WHERE id = p_inbox_id;
      v_everyone := jsonb_build_object('from', v_inbox.everyone_access, 'to', p_everyone);
    END IF;
  END IF;

  IF p_grants IS NOT NULL AND jsonb_typeof(p_grants) = 'array' THEN
    IF jsonb_array_length(p_grants) > 500 THEN RAISE EXCEPTION 'bad_access' USING ERRCODE = 'P0001'; END IF;
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_grants) LOOP
      BEGIN
        v_user := (v_item->>'user_id')::uuid;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'not_member' USING ERRCODE = 'P0001';
      END;
      v_access := v_item->>'access';
      IF v_access IS NOT NULL AND v_access NOT IN ('read', 'send') THEN
        RAISE EXCEPTION 'bad_access' USING ERRCODE = 'P0001';
      END IF;
      IF v_user IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.workspace_members wm
         WHERE wm.workspace_id = v_inbox.workspace_id AND wm.user_id = v_user
      ) THEN
        RAISE EXCEPTION 'not_member' USING ERRCODE = 'P0001';
      END IF;

      SELECT a.access INTO v_old FROM public.inbox_access a WHERE a.inbox_id = p_inbox_id AND a.user_id = v_user;
      IF NOT FOUND THEN v_old := NULL; END IF;
      CONTINUE WHEN v_old IS NOT DISTINCT FROM v_access;

      IF v_access IS NULL THEN
        DELETE FROM public.inbox_access WHERE inbox_id = p_inbox_id AND user_id = v_user;
      ELSE
        INSERT INTO public.inbox_access (inbox_id, user_id, access, granted_by)
        VALUES (p_inbox_id, v_user, v_access, p_actor)
        ON CONFLICT (inbox_id, user_id)
          DO UPDATE SET access = EXCLUDED.access, granted_by = EXCLUDED.granted_by, updated_at = now();
      END IF;
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('user_id', v_user, 'from', v_old, 'to', v_access));
      IF v_user = p_actor THEN v_self := true; END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'inbox_id', p_inbox_id,
    'email_address', v_inbox.email_address,
    'everyone', v_everyone,
    'changes', v_changes,
    'self', v_self
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_inbox_access(uuid, uuid, boolean, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.set_inbox_access(uuid, uuid, boolean, text, jsonb) TO service_role;

-- Only owner/admin turn a company mailbox back into a personal one, and hand
-- it to one member (for example someone who is leaving and takes it along).
-- Same id; everyone else loses access at once.
-- Errors (P0001): not_found, not_admin, not_company, not_member.
CREATE OR REPLACE FUNCTION public.make_inbox_personal(
  p_inbox_id uuid,
  p_actor uuid,
  p_new_owner uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inbox record;
BEGIN
  SELECT i.id, i.workspace_id, i.visibility, i.owner_user_id, i.email_address
    INTO v_inbox
    FROM public.inboxes i
    JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
   WHERE i.id = p_inbox_id AND i.deleted_at IS NULL
   FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
     WHERE wm.workspace_id = v_inbox.workspace_id AND wm.user_id = p_actor AND wm.role IN ('owner', 'admin')
  ) THEN
    IF v_inbox.visibility = 'private' THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001'; END IF;
    RAISE EXCEPTION 'not_admin' USING ERRCODE = 'P0001';
  END IF;
  IF v_inbox.visibility <> 'company' THEN RAISE EXCEPTION 'not_company' USING ERRCODE = 'P0001'; END IF;
  IF p_new_owner IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
     WHERE wm.workspace_id = v_inbox.workspace_id AND wm.user_id = p_new_owner
  ) THEN
    RAISE EXCEPTION 'not_member' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('mcpemails.inbox_owner_handover', 'on', true);
  UPDATE public.inboxes
     SET owner_user_id = p_new_owner, visibility = 'private', updated_at = now()
   WHERE id = p_inbox_id;
  PERFORM set_config('mcpemails.inbox_owner_handover', 'off', true);

  RETURN jsonb_build_object(
    'inbox_id', p_inbox_id,
    'email_address', v_inbox.email_address,
    'from_owner', v_inbox.owner_user_id,
    'to_owner', p_new_owner
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.make_inbox_personal(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.make_inbox_personal(uuid, uuid, uuid) TO service_role;

-- ------------------------------------------------------------
-- 10. Audit kinds. Built from the live constraint (as 20261201190000 does)
--     so kinds other migrations added are kept whatever order they land in.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_def    text;
  v_values text[];
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO v_def
    FROM pg_constraint c
   WHERE c.conrelid = 'public.workspace_audit_events'::regclass
     AND c.conname = 'workspace_audit_events_kind_check';
  -- Two shapes exist: an IN list, (kind = ANY (ARRAY['a'::text, ...])), and
  -- the array literal 20261201190000 writes, (kind = ANY ('{a,b}'::text[])).
  IF v_def ~ '''\{' THEN
    v_values := string_to_array(substring(v_def from '''\{([^}]*)\}'''), ',');
  ELSE
    v_values := ARRAY(SELECT (regexp_matches(COALESCE(v_def, ''), '''([a-z_]+)''', 'g'))[1]);
  END IF;
  SELECT array_agg(DISTINCT v ORDER BY v) INTO v_values
    FROM unnest(v_values || ARRAY['inbox_access_changed', 'inbox_made_personal']) AS v
   WHERE v ~ '^[a-z_]+$';
  ALTER TABLE public.workspace_audit_events DROP CONSTRAINT IF EXISTS workspace_audit_events_kind_check;
  EXECUTE format(
    'ALTER TABLE public.workspace_audit_events ADD CONSTRAINT workspace_audit_events_kind_check CHECK (kind = ANY (%L::text[]))',
    v_values
  );
END
$$;
