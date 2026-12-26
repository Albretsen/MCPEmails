-- ============================================================
-- my_other_accounts(): the same answer from indexes
-- 20261226210000_other_accounts_indexed
--
-- Every dashboard view calls it, and it averaged 106 ms: lower(email) and
-- identity_data->>'email' match no index, so each call read all of auth.users,
-- auth.identities and public.inboxes.
--
--   auth.users.email       Supabase Auth stores it lower-cased (0 of 7,136 rows
--                          differ from lower(email) on 2026-12-26) and
--                          idx_users_email covers it.
--   auth.identities.email  generated as lower(identity_data->>'email'), with
--                          identities_email_idx.
--   public.inboxes         gets the expression index below, which
--                          my_inboxes_connected_elsewhere() uses too.
--
-- The rule for who counts as the caller's other account is unchanged. Grants
-- are kept by CREATE OR REPLACE. Rollback: re-run the function from
-- 20261201200000_one_account_lookups.sql and drop the index.
-- ============================================================

SET lock_timeout = '3s';

CREATE INDEX IF NOT EXISTS idx_inboxes_live_lower_email
  ON public.inboxes (lower(email_address))
  WHERE deleted_at IS NULL;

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
    JOIN my_mailboxes mm ON mm.email = u.email
    WHERE u.id <> auth.uid() AND u.deleted_at IS NULL
  ),
  by_identity AS (
    SELECT u.id AS user_id, 'identity'::text AS match, 2 AS rank
    FROM my_verified v
    JOIN auth.users u ON u.email = v.email
    WHERE u.id <> auth.uid() AND u.deleted_at IS NULL
      AND u.email_confirmed_at IS NOT NULL
    UNION
    SELECT u.id, 'identity'::text, 2
    FROM my_verified v
    JOIN auth.identities ai ON ai.email = v.email
    JOIN auth.users u ON u.id = ai.user_id
    WHERE u.id <> auth.uid() AND u.deleted_at IS NULL
      AND COALESCE((ai.identity_data->>'email_verified')::boolean, false)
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
