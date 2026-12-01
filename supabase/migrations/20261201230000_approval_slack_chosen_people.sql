-- ============================================================
-- MCPEmails: held sends on chosen-people mailboxes never go to Slack
-- 20261201230000_approval_slack_chosen_people
-- ============================================================
--
-- 20261201190000 (approve held sends from email or Slack) posted a held send's
-- recipients, subject and body to the workspace Slack channel for every
-- company mailbox. 20261201220000 then added company mailboxes shared with
-- "chosen people only" (inboxes.everyone_access IS NULL). For those, a channel
-- message showed the content to channel members who have no access to that
-- mailbox.
--
-- THE RULE. A Slack message (and so a Slack link) is allowed only when every
-- workspace member could read the send anyway:
--   * the held send has no mailbox (role rule only), or
--   * the mailbox is a company mailbox shared with everyone
--     (visibility = 'company' AND everyone_access IS NOT NULL).
-- Personal mailboxes and chosen-people mailboxes get no Slack message at all,
-- not even a content-free one: the mailbox address and the fact that a send is
-- waiting are themselves not the channel's business. Their deciders still get
-- the email.
--
-- The web dispatcher (apps/web/src/lib/approvals/request-notices.ts) applies
-- the same rule before it posts. The trigger below is the backstop: a Slack
-- link for a send outside the rule cannot be minted, so a dispatcher bug fails
-- closed (no message) instead of leaking.
-- ============================================================

CREATE OR REPLACE FUNCTION public.approval_slack_shareable(p_approval_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT CASE
             WHEN sa.inbox_id IS NULL THEN true
             -- An inbox id whose row is gone is nobody's: not shareable.
             WHEN i.id IS NULL THEN false
             ELSE i.visibility = 'company' AND i.everyone_access IS NOT NULL
           END
      FROM public.send_approvals sa
      LEFT JOIN public.inboxes i ON i.id = sa.inbox_id
     WHERE sa.id = p_approval_id
  ), false);
$$;

COMMENT ON FUNCTION public.approval_slack_shareable(uuid) IS
  'True when a held send may be posted to the workspace Slack channel: no mailbox, or a company mailbox '
  'shared with everyone. Personal and chosen-people mailboxes: false (20261201230000).';

REVOKE EXECUTE ON FUNCTION public.approval_slack_shareable(uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.approval_slack_shareable(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.approval_links_slack_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.channel = 'slack' AND NOT public.approval_slack_shareable(NEW.approval_id) THEN
    RAISE EXCEPTION 'held send % is not shareable to Slack (personal or chosen-people mailbox)', NEW.approval_id
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.approval_links_slack_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS approval_links_slack_guard ON public.approval_links;
CREATE TRIGGER approval_links_slack_guard
  BEFORE INSERT OR UPDATE OF channel, approval_id ON public.approval_links
  FOR EACH ROW EXECUTE FUNCTION public.approval_links_slack_guard();
