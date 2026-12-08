-- Per-mailbox connection route (MCPE-19).
--
--   'auto'   the default and what every mailbox had: host lists, learned
--            hosts and the one-off relay retry decide how we connect.
--   'direct' never through the mail relay; a refusal is final. The
--            per-mailbox form of the MAIL_DIRECT_ONLY_LOGINS secret.
--   'relay'  always through the relay's one fixed address, so a mail host
--            that only accepts allowlisted addresses can allow it. No direct
--            fallback when the relay is down.
--
-- Read by the mcp-server edge function (smtp-relay.ts RelayMode, its own
-- query in connection-route.ts) and the web app's connect checks
-- (apps/web/src/lib/email/relay-mode.ts). Apply before deploying either.

ALTER TABLE public.inboxes
  ADD COLUMN IF NOT EXISTS relay_mode text NOT NULL DEFAULT 'auto';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'inboxes_relay_mode_check' AND conrelid = 'public.inboxes'::regclass
  ) THEN
    ALTER TABLE public.inboxes
      ADD CONSTRAINT inboxes_relay_mode_check CHECK (relay_mode IN ('auto', 'direct', 'relay'));
  END IF;
END
$$;

COMMENT ON COLUMN public.inboxes.relay_mode IS
  'Connection route: auto (default), direct (never via the mail relay), relay (always via its fixed address). MCPE-19.';

-- public.inboxes grants column by column (20261016160200). The dashboard reads
-- the route with the signed-in user's client; writes go through the service
-- role in /api/inboxes/[id] and /api/inboxes/imap.
GRANT SELECT (relay_mode) ON public.inboxes TO authenticated;
