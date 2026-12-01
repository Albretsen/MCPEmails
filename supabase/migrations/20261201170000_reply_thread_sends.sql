-- ============================================================
-- MCPEmails: warn before two people answer the same email
-- 20261201170000_reply_thread_sends
--
-- Linear MCPE-11. On a mailbox more than one person can send from (a
-- company-wide mailbox in a workspace with two or more members), a reply is
-- stopped when someone else replied in the same conversation after the
-- message being answered. The person (or their assistant) can still send
-- with send_anyway. No locking, no claiming: one check at send time
-- (mcp-server/reply-collision.ts).
--
-- reply_thread_sends: one row per reply sent from a shared mailbox, so the
-- check can name who replied and when.
--
-- PRIVACY. No content, subject or address is stored. The conversation is a
-- SHA-256 hex digest of the inbox id and the thread's root Message-ID (or the
-- Outlook conversation id), computed by the edge function. Rows older than
-- 7 days are pruned on every write; the check only looks back 24 hours.
--
-- ACCESS. RLS on, no member policy: only the service-role edge function
-- reads or writes it, through the three functions below.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.reply_thread_sends (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  inbox_id     uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  thread_hash  text NOT NULL CHECK (thread_hash ~ '^[0-9a-f]{64}$'),
  sent_by      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  api_key_id   uuid,
  sent_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reply_thread_sends_inbox_thread_time
  ON public.reply_thread_sends (inbox_id, thread_hash, sent_at);
CREATE INDEX IF NOT EXISTS idx_reply_thread_sends_sent_at
  ON public.reply_thread_sends (sent_at);
CREATE INDEX IF NOT EXISTS idx_reply_thread_sends_workspace_id
  ON public.reply_thread_sends (workspace_id);
CREATE INDEX IF NOT EXISTS idx_reply_thread_sends_sent_by
  ON public.reply_thread_sends (sent_by);

ALTER TABLE public.reply_thread_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reply_thread_sends FROM PUBLIC, anon, authenticated;

-- ── inbox_reply_shared ─────────────────────────────────────────────────────
-- Can more than one person send from this mailbox? A live company-wide
-- mailbox in a workspace with at least two members.
CREATE OR REPLACE FUNCTION public.inbox_reply_shared(p_inbox_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.inboxes i
     WHERE i.id = p_inbox_id
       AND i.deleted_at IS NULL
       AND i.visibility = 'company'
       AND (SELECT count(*) FROM public.workspace_members wm WHERE wm.workspace_id = i.workspace_id) >= 2
  );
$$;
REVOKE EXECUTE ON FUNCTION public.inbox_reply_shared(uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.inbox_reply_shared(uuid) TO service_role;

-- ── reply_thread_recent ────────────────────────────────────────────────────
-- Replies by someone else in this conversation after p_since (at most 24
-- hours back), newest first, with the sender's name. "Someone else" is a
-- different person; a row with no person (deleted user, unattended send) is
-- someone else unless it came from the same key.
CREATE OR REPLACE FUNCTION public.reply_thread_recent(
  p_inbox_id    uuid,
  p_thread_hash text,
  p_since       timestamptz,
  p_user_id     uuid,
  p_api_key_id  uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'sent_at', r.sent_at,
           'sent_by', r.sent_by,
           'name', nullif(btrim(coalesce(u.display_name, '')), ''),
           'email', u.email
         ) ORDER BY r.sent_at DESC), '[]'::jsonb)
    FROM (
      SELECT * FROM public.reply_thread_sends s
       WHERE s.inbox_id = p_inbox_id
         AND s.thread_hash = p_thread_hash
         AND s.sent_at > greatest(coalesce(p_since, now() - interval '24 hours'), now() - interval '24 hours')
         AND CASE
               WHEN s.sent_by IS NOT NULL AND p_user_id IS NOT NULL THEN s.sent_by <> p_user_id
               WHEN s.api_key_id IS NOT NULL AND p_api_key_id IS NOT NULL THEN s.api_key_id <> p_api_key_id
               ELSE true
             END
       ORDER BY s.sent_at DESC
       LIMIT 5
    ) r
    LEFT JOIN public.users u ON u.id = r.sent_by;
$$;
REVOKE EXECUTE ON FUNCTION public.reply_thread_recent(uuid, text, timestamptz, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.reply_thread_recent(uuid, text, timestamptz, uuid, uuid) TO service_role;

-- ── reply_thread_record ────────────────────────────────────────────────────
-- Record one sent reply, and prune this mailbox's rows older than 7 days.
CREATE OR REPLACE FUNCTION public.reply_thread_record(
  p_workspace_id uuid,
  p_inbox_id     uuid,
  p_thread_hash  text,
  p_user_id      uuid,
  p_api_key_id   uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.reply_thread_sends (workspace_id, inbox_id, thread_hash, sent_by, api_key_id)
  SELECT p_workspace_id, p_inbox_id, p_thread_hash,
         (SELECT u.id FROM public.users u WHERE u.id = p_user_id),
         p_api_key_id;
  DELETE FROM public.reply_thread_sends
   WHERE inbox_id = p_inbox_id
     AND sent_at < now() - interval '7 days';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reply_thread_record(uuid, uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.reply_thread_record(uuid, uuid, text, uuid, uuid) TO service_role;
