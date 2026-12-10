-- ============================================================
-- "Sign in with Yahoo" for IMAP mailboxes (MCPE-20).
--
-- A Yahoo or AOL mailbox connected with OAuth stays provider = 'imap': the
-- IMAP/SMTP engine is the app-password one, only the login is SASL
-- OAUTHBEARER. Such a row is told apart by shape (oauth_refresh_token set,
-- imap_password NULL), so no new inbox column is needed.
--
-- Two CHECK constraints widen, nothing else changes:
--   * inboxes.service gains 'aol' (AOL was saved as 'generic' until now;
--     existing rows are untouched).
--   * oauth_states.provider gains 'yahoo' and 'aol' for the connect flow's
--     single-use state rows.
-- Both are additive: every row that passes today still passes.
-- ============================================================

ALTER TABLE public.inboxes
  DROP CONSTRAINT IF EXISTS inboxes_service_check;

ALTER TABLE public.inboxes
  ADD CONSTRAINT inboxes_service_check
    CHECK (service IS NULL OR service IN ('icloud', 'yahoo', 'zoho', 'yandex', 'generic', 'fastmail', 'gmail', 'aol'));

ALTER TABLE public.oauth_states
  DROP CONSTRAINT IF EXISTS oauth_states_provider_check;

ALTER TABLE public.oauth_states
  ADD CONSTRAINT oauth_states_provider_check
    CHECK (provider IN ('gmail', 'outlook', 'fastmail', 'yahoo', 'aol'));
