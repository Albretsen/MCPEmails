-- ============================================================
-- MCPEmails — "Sign in with Zoho": allow 'zoho' OAuth states
-- 20261203120000_zoho_oauth_states
-- ============================================================
--
-- /auth/zoho stores its CSRF state nonce in oauth_states like Gmail and
-- Outlook. The provider column is constrained to the providers that have an
-- OAuth flow, so 'zoho' is added.
--
-- Nothing else changes. A Zoho OAuth inbox is an ordinary row:
-- provider 'imap' (already allowed), service 'zoho' (already allowed),
-- the encrypted tokens in oauth_access_token / oauth_refresh_token, and no
-- imap_password. The data center is read back from imap_host.
-- ============================================================

ALTER TABLE public.oauth_states
  DROP CONSTRAINT IF EXISTS oauth_states_provider_check;

ALTER TABLE public.oauth_states
  ADD CONSTRAINT oauth_states_provider_check
    CHECK (provider IN ('gmail', 'outlook', 'fastmail', 'zoho'));
