-- ============================================================
-- Confidential OAuth clients (pre-registered client_id + client_secret)
-- ============================================================
-- Until now every client was PUBLIC: DCR or CIMD, PKCE S256, no secret.
-- Slack, the Microsoft 365 Agent Store and Copilot Studio expect an
-- admin-registered client_id and client_secret instead, and Copilot Studio's
-- manual OAuth connector cannot send PKCE.
--
-- oauth_clients.client_type says which kind a row is. Every existing row is
-- 'public', so every existing flow is unchanged.
--
-- The secret hash lives in its own table, NOT on oauth_clients: that table has
-- a public SELECT policy (the /authorize page reads it with the anon key), and
-- a hash there would be readable by anyone. oauth_client_secrets has RLS on
-- and no policy, so only the service role reads it.
-- ============================================================

ALTER TABLE public.oauth_clients
  ADD COLUMN IF NOT EXISTS client_type text NOT NULL DEFAULT 'public';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'oauth_clients_client_type_check') THEN
    ALTER TABLE public.oauth_clients
      ADD CONSTRAINT oauth_clients_client_type_check CHECK (client_type IN ('public', 'confidential'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.oauth_client_secrets (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      text        NOT NULL REFERENCES public.oauth_clients(client_id) ON DELETE CASCADE,
  -- SHA-256 hex of the secret. The secret is 32 random bytes, so a fast hash
  -- is enough (same as api_keys and refresh tokens).
  secret_hash    text        NOT NULL UNIQUE,
  -- First characters of the secret, to tell secrets apart in the admin page.
  secret_prefix  text        NOT NULL,
  created_by     uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  revoked_at     timestamptz
);

CREATE INDEX IF NOT EXISTS oauth_client_secrets_live_idx
  ON public.oauth_client_secrets (client_id) WHERE revoked_at IS NULL;

ALTER TABLE public.oauth_client_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oauth_client_secrets FROM anon, authenticated;

-- A confidential client may skip PKCE (Copilot Studio cannot send it), so a
-- code may now carry no challenge. Both columns are null together or set
-- together; the token endpoint refuses a challenge-less code for any client
-- that is not confidential.
ALTER TABLE public.oauth_auth_codes ALTER COLUMN code_challenge DROP NOT NULL;
ALTER TABLE public.oauth_auth_codes ALTER COLUMN code_challenge_method DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'oauth_auth_codes_challenge_pair_check') THEN
    ALTER TABLE public.oauth_auth_codes
      ADD CONSTRAINT oauth_auth_codes_challenge_pair_check
        CHECK ((code_challenge IS NULL) = (code_challenge_method IS NULL));
  END IF;
END $$;
