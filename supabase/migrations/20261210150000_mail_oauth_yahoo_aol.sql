-- ============================================================
-- "Sign in with Yahoo" for IMAP mailboxes (MCPE-20).
--
-- A Yahoo or AOL mailbox connected with OAuth stays provider = 'imap': the
-- IMAP/SMTP engine is the app-password one, only the login is SASL XOAUTH2
-- (the same path as Sign in with Zoho). Such a row is told apart by shape (a
-- Yahoo/AOL host, oauth_refresh_token set, imap_password NULL), so no new
-- inbox column is needed.
--
-- Two CHECK constraints widen, nothing else changes:
--   * inboxes.service gains 'aol' (AOL was saved as 'generic' until now;
--     existing rows are untouched).
--   * oauth_states.provider gains 'yahoo' and 'aol' for the connect flow's
--     single-use state rows. The list keeps every value of the last widening
--     (20261206213000_cloud_storage_connections.sql).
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
    CHECK (provider IN ('gmail', 'outlook', 'fastmail', 'zoho', 'google_drive', 'onedrive', 'yahoo', 'aol'));
