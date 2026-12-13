-- Refresh lease for OAuth inboxes whose refresh tokens rotate (Fastmail).
--
-- Fastmail returns a new refresh token on every refresh and revokes the whole
-- grant if an old one is presented again. Two edge workers that refreshed the
-- same inbox at once would disconnect it. A worker takes this lease with a
-- conditional UPDATE (only where the stored refresh token is the one it read
-- and no unexpired lease exists), refreshes, then writes the new tokens and
-- clears the lease in one compare-and-set. See
-- supabase/functions/mcp-server/fastmail-oauth.ts.
--
-- Nullable, no default, no index: only Fastmail OAuth rows ever set it.
-- Apply before deploying mcp-server with Fastmail OAuth.

ALTER TABLE public.inboxes
  ADD COLUMN IF NOT EXISTS oauth_refresh_lock_until timestamptz;

COMMENT ON COLUMN public.inboxes.oauth_refresh_lock_until IS
  'Refresh lease for rotating OAuth refresh tokens (Fastmail). Set by mcp-server while one worker refreshes; NULL otherwise.';

-- inboxes grants SELECT column by column (inboxes_user_access.sql checks it).
-- The lease time is not a credential, so the dashboard may read it like the
-- other non-secret columns; only the service role writes it.
GRANT SELECT (oauth_refresh_lock_until) ON public.inboxes TO authenticated;
