-- ============================================================
-- MCPEmails: noticing when one person has two accounts
-- 20261201200000_one_account_lookups
--
-- Linear MCPE-16. Row level security hides every other account, which is
-- right, and also why nothing ever noticed that a customer's mailbox, plan or
-- held send lived in a second account they had made by signing in another
-- way. These three functions look across accounts for the SIGNED-IN caller
-- only (auth.uid()), and only return what the caller can prove is theirs.
-- None of them takes a user id, and none of them returns another account's
-- id, full address, name or workspace.
--
-- 1. my_inboxes_connected_elsewhere()
--    The caller's own live mailboxes whose address is also live in a
--    workspace the caller is not a member of. Returns the caller's own inbox
--    ids only. The caller proved control of the address when they connected
--    it (OAuth or the mailbox password), so "it is connected in another
--    MCPEmails account" is about their own mailbox; whose account is never
--    said.
--
-- 2. my_other_accounts()
--    Other accounts the caller provably owns, with what they hold. Matching
--    rule (an account is "provably the caller's" when):
--      'mailbox'   its sign-in address is the address of a live mailbox the
--                  caller connected (and owns). Connecting needed the
--                  mailbox's own sign-in, so the caller can receive that
--                  account's sign-in links and password resets.
--      'identity'  it has a verified sign-in identity (or confirmed login
--                  address) with the same address as one of the caller's
--                  verified identities or confirmed login address.
--    Never a person who shares a workspace with the caller: that is a
--    colleague, not a second account.
--    For these, the row carries a MASKED sign-in address (first character,
--    then ***, then the domain) and counts: live mailboxes in workspaces it
--    owns, whether one of those is on a paid plan, and sends held for
--    approval there.
--      'login_connected'  the reverse direction, which proves nothing about
--                  the other account's owner: the caller's own confirmed
--                  login address is a live mailbox in a workspace the caller
--                  is not a member of. Somebody else may legitimately have
--                  connected it (an assistant, a colleague), so this row
--                  carries NO address and NO counts, only the fact, which is
--                  about the caller's own address.
--
-- 3. my_has_password()
--    Whether the caller's account has a password. A Google or GitHub signup
--    has none, and Settings used to demand a current password to set one.
--
-- All three are for the `authenticated` role, SECURITY DEFINER (they read
-- auth.users, auth.identities and rows RLS hides), STABLE, search_path pinned.
-- ============================================================

CREATE OR REPLACE FUNCTION public.my_inboxes_connected_elsewhere()
RETURNS TABLE (inbox_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id
  FROM public.inboxes i
  JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
  WHERE auth.uid() IS NOT NULL
    AND i.deleted_at IS NULL
    AND i.workspace_id = ANY (public.my_workspace_ids())
    AND COALESCE(i.owner_user_id, w.owner_id) = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.inboxes o
      JOIN public.workspaces ow ON ow.id = o.workspace_id AND ow.deleted_at IS NULL
      WHERE lower(o.email_address) = lower(i.email_address)
        AND o.deleted_at IS NULL
        AND o.id <> i.id
        AND NOT EXISTS (
          SELECT 1 FROM public.workspace_members m
          WHERE m.workspace_id = o.workspace_id AND m.user_id = auth.uid()
        )
    );
$$;

REVOKE ALL ON FUNCTION public.my_inboxes_connected_elsewhere() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_inboxes_connected_elsewhere() TO authenticated;


CREATE OR REPLACE FUNCTION public.mask_email_address(p_email text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_email IS NULL OR position('@' IN p_email) < 2 THEN NULL
    ELSE left(p_email, 1) || '***' || substring(p_email FROM position('@' IN p_email))
  END;
$$;


CREATE OR REPLACE FUNCTION public.my_other_accounts()
RETURNS TABLE (
  match text,
  masked_email text,
  mailbox_count integer,
  paid boolean,
  held_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  WITH me AS (
    SELECT u.id, lower(u.email) AS email, u.email_confirmed_at IS NOT NULL AS confirmed
    FROM auth.users u
    WHERE u.id = auth.uid()
  ),
  -- Addresses the caller has verified: a confirmed login address, and the
  -- address of every identity whose provider says it is verified.
  my_verified AS (
    SELECT me.email AS email FROM me WHERE me.confirmed AND me.email IS NOT NULL
    UNION
    SELECT lower(ai.identity_data->>'email')
    FROM auth.identities ai, me
    WHERE ai.user_id = me.id
      AND ai.identity_data->>'email' IS NOT NULL
      AND COALESCE((ai.identity_data->>'email_verified')::boolean, false)
  ),
  -- Live mailboxes the caller connected and owns.
  my_mailboxes AS (
    SELECT DISTINCT lower(i.email_address) AS email
    FROM public.inboxes i
    JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
    WHERE i.deleted_at IS NULL
      AND i.workspace_id = ANY (public.my_workspace_ids())
      AND COALESCE(i.owner_user_id, w.owner_id) = auth.uid()
  ),
  by_mailbox AS (
    SELECT u.id AS user_id, 'mailbox'::text AS match, 1 AS rank
    FROM auth.users u
    JOIN my_mailboxes mm ON mm.email = lower(u.email)
    WHERE u.id <> auth.uid() AND u.deleted_at IS NULL
  ),
  by_identity AS (
    SELECT u.id AS user_id, 'identity'::text AS match, 2 AS rank
    FROM auth.users u
    WHERE u.id <> auth.uid() AND u.deleted_at IS NULL
      AND (
        (u.email_confirmed_at IS NOT NULL AND lower(u.email) IN (SELECT email FROM my_verified))
        OR EXISTS (
          SELECT 1 FROM auth.identities ai
          WHERE ai.user_id = u.id
            AND COALESCE((ai.identity_data->>'email_verified')::boolean, false)
            AND lower(ai.identity_data->>'email') IN (SELECT email FROM my_verified)
        )
      )
  ),
  owned AS (
    SELECT DISTINCT ON (user_id) user_id, match
    FROM (SELECT * FROM by_mailbox UNION ALL SELECT * FROM by_identity) x
    -- A colleague in one of the caller's workspaces is not a second account
    -- (an assistant may well hold the boss's mailbox), so never name them.
    WHERE NOT EXISTS (
      SELECT 1 FROM public.workspace_members m
      WHERE m.user_id = x.user_id
        AND m.workspace_id = ANY (public.my_workspace_ids())
    )
    ORDER BY user_id, rank
  ),
  owned_rows AS (
    SELECT
      o.match,
      public.mask_email_address(lower(u.email)) AS masked_email,
      (SELECT count(*)::integer FROM public.inboxes i
         JOIN public.workspaces w ON w.id = i.workspace_id AND w.deleted_at IS NULL
        WHERE w.owner_id = o.user_id AND i.deleted_at IS NULL) AS mailbox_count,
      EXISTS (SELECT 1 FROM public.workspaces w
               WHERE w.owner_id = o.user_id AND w.deleted_at IS NULL AND w.plan <> 'free') AS paid,
      (SELECT count(*)::integer FROM public.send_approvals sa
         JOIN public.workspaces w ON w.id = sa.workspace_id AND w.deleted_at IS NULL
        WHERE w.owner_id = o.user_id AND sa.status = 'pending') AS held_count
    FROM owned o
    JOIN auth.users u ON u.id = o.user_id
  ),
  -- The caller's confirmed login address, live as a mailbox somewhere the
  -- caller is not a member, and not already explained by a row above.
  login_connected AS (
    SELECT 'login_connected'::text AS match, NULL::text AS masked_email,
           NULL::integer AS mailbox_count, NULL::boolean AS paid, NULL::integer AS held_count
    FROM me
    WHERE me.confirmed AND me.email IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.inboxes o
        JOIN public.workspaces ow ON ow.id = o.workspace_id AND ow.deleted_at IS NULL
        WHERE lower(o.email_address) = me.email
          AND o.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM public.workspace_members m
            WHERE m.workspace_id = o.workspace_id AND m.user_id = me.id
          )
          AND ow.owner_id NOT IN (SELECT user_id FROM owned)
      )
  )
  SELECT * FROM owned_rows
  UNION ALL
  SELECT * FROM login_connected;
$$;

REVOKE ALL ON FUNCTION public.my_other_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_other_accounts() TO authenticated;


CREATE OR REPLACE FUNCTION public.my_has_password()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT COALESCE(
    (SELECT u.encrypted_password IS NOT NULL AND u.encrypted_password <> ''
       FROM auth.users u WHERE u.id = auth.uid()),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.my_has_password() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_has_password() TO authenticated;
