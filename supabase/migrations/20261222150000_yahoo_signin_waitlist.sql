-- ============================================================================
-- yahoo_signin_waitlist: people who asked for one email if Yahoo/AOL sign-in
-- opens.
--
-- Yahoo no longer offers app passwords on many accounts (help.yahoo.com
-- SLN15241), so those mailboxes cannot connect until Yahoo approves our OAuth
-- application. The connect screens offer "email me if it opens"; one row here
-- is one such request (POST /api/onboarding/yahoo-notify).
--
-- One row per user, so asking twice is one email. The mailbox address is NOT
-- stored: the email goes to the account address. notified_at is stamped when it
-- is sent. Whoever sends it must skip rows with notified_at set and accounts
-- scheduled for deletion. Rows go with the account (ON DELETE CASCADE).
--
-- Server only. mcp-server never reads it, so self-host is unchanged.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.yahoo_signin_waitlist (
  user_id     uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  provider    text NOT NULL CHECK (provider IN ('yahoo', 'aol')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz
);
ALTER TABLE public.yahoo_signin_waitlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.yahoo_signin_waitlist FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.yahoo_signin_waitlist TO service_role;
