-- ============================================================================
-- First proof of the address: reset access that predates it
-- ============================================================================
-- Password signups are confirmed without an email, so an account's address is
-- unproven until a provider vouches for it. When the first Google, GitHub or
-- Apple identity with the account's own address is added to an existing account
-- whose address was unproven, everything that could reach the account before that moment is
-- removed, and the person who proved the address starts clean.
--
-- Removed: password, sessions, other sign-in identities, MFA factors, passkeys,
-- pending email tokens and codes, API keys, AI app grants, webhooks, push
-- subscriptions, the Slack target, calendar, contacts and cloud storage
-- connections, invoice copy recipients, pending invites, no-approval rules.
-- Kept: inboxes, settings, members with their own keys, billing, history.
--
-- WHY A TRIGGER. Supabase links identities by email inside its own transaction,
-- for the web app, the web client and the implicit flow alike. A callback route
-- sees only some of those. In the trigger the reset and the link are one
-- transaction: either both happen or neither does.
--
-- MANUAL LINKING (Settings) of the same address resets too. The database cannot
-- tell the two apart by anything the older session does not also control. The
-- session Supabase issues for the link itself is created after this trigger.
--
-- FAILS CLOSED, unlike the auth hooks: an error here refuses this one link, and
-- can never affect a password, magic link or already linked sign-in.
--
-- KILL SWITCH:
--   INSERT INTO public.auth_hook_switches (name, enabled)
--   VALUES ('account_link_reset', false)
--   ON CONFLICT (name) DO UPDATE SET enabled = false, updated_at = now();
-- ============================================================================

ALTER TABLE public.auth_hook_switches
  DROP CONSTRAINT IF EXISTS auth_hook_switches_name_check;
ALTER TABLE public.auth_hook_switches
  ADD CONSTRAINT auth_hook_switches_name_check
  CHECK (name IN ('sso_enforcement', 'sso_domain_binding', 'azure_email_guard', 'account_link_reset'));
INSERT INTO public.auth_hook_switches (name, enabled)
VALUES ('account_link_reset', true)
ON CONFLICT (name) DO NOTHING;


-- ── 1. One row per reset ─────────────────────────────────────────────────────
-- Drives the one-time notice email and the one-hour guard below.
CREATE TABLE IF NOT EXISTS public.account_link_resets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  email         text NOT NULL,
  provider      text NOT NULL,
  keys_revoked  integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  notified_at   timestamptz
);
CREATE INDEX IF NOT EXISTS account_link_resets_user_idx
  ON public.account_link_resets (user_id, created_at DESC);

ALTER TABLE public.account_link_resets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_link_resets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.account_link_resets TO service_role;

COMMENT ON TABLE public.account_link_resets IS
  'One row each time account_link_reset() removed older access because a provider first '
  'vouched for the account address (20261222203000). notified_at: the notice email was claimed.';


-- ── 2. The trigger ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.account_link_reset()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user   auth.users%ROWTYPE;
  v_email  text := lower(btrim(COALESCE(NEW.identity_data->>'email', '')));
  v_now    timestamptz := now();
  v_keys   uuid[];
  v_spaces uuid[];
  v_others uuid[];
BEGIN
  IF NEW.provider IN ('email', 'phone') OR NEW.provider LIKE 'sso:%'
     OR NOT public.auth_hook_switch_on('account_link_reset') THEN
    RETURN NULL;
  END IF;

  -- Serialises two links on one account.
  SELECT * INTO v_user FROM auth.users WHERE id = NEW.user_id FOR UPDATE;
  IF NOT FOUND OR COALESCE(v_user.is_sso_user, false) THEN
    RETURN NULL;
  END IF;

  -- Another address says nothing about this account's address. For an hour
  -- after a reset it is refused, so a link started before the reset cannot
  -- finish after it.
  IF v_email = '' OR v_email <> lower(btrim(COALESCE(v_user.email, ''))) THEN
    IF EXISTS (SELECT 1 FROM public.account_link_resets r
               WHERE r.user_id = NEW.user_id AND r.created_at > v_now - interval '1 hour') THEN
      RAISE EXCEPTION 'account_link_reset: linking another address is paused for an hour';
    END IF;
    RETURN NULL;
  END IF;

  -- Only a provider that vouches for the address proves anything.
  IF NOT public.account_link_vouches(NEW.provider, NEW.identity_data) THEN
    RETURN NULL;
  END IF;

  -- Already proven for this address.
  IF EXISTS (SELECT 1 FROM public.account_link_resets r
             WHERE r.user_id = NEW.user_id AND r.email = v_email)
     OR EXISTS (SELECT 1 FROM auth.identities i
                WHERE i.user_id = NEW.user_id AND i.id <> NEW.id
                AND   i.provider NOT IN ('email', 'phone') AND i.provider NOT LIKE 'sso:%'
                AND   lower(btrim(i.identity_data->>'email')) = v_email
                AND   public.account_link_vouches(i.provider, i.identity_data)) THEN
    RETURN NULL;
  END IF;

  -- No password, and either this identity created the account or the only other
  -- way in was a link emailed to this address. A provider that did not vouch
  -- for the address is neither.
  IF COALESCE(v_user.encrypted_password, '') = ''
     AND (NOT EXISTS (SELECT 1 FROM auth.identities i
                      WHERE i.user_id = NEW.user_id AND i.id <> NEW.id)
          OR EXISTS (SELECT 1 FROM auth.identities i
                     WHERE i.user_id = NEW.user_id AND i.provider = 'email'
                     AND   lower(btrim(i.identity_data->>'email')) = v_email)) THEN
    RETURN NULL;
  END IF;

  -- Sign-in. Token columns are '' and not NULL: Supabase Auth reads them as
  -- plain strings.
  UPDATE auth.users SET
    encrypted_password = NULL,
    confirmation_token = '', recovery_token = '',
    email_change = '', email_change_token_new = '', email_change_token_current = '',
    email_change_confirm_status = 0,
    phone_change = '', phone_change_token = '', reauthentication_token = ''
  WHERE id = NEW.user_id;
  DELETE FROM auth.one_time_tokens WHERE user_id = NEW.user_id;
  DELETE FROM auth.mfa_factors WHERE user_id = NEW.user_id;
  IF to_regclass('auth.webauthn_credentials') IS NOT NULL THEN
    EXECUTE 'DELETE FROM auth.webauthn_credentials WHERE user_id = $1' USING NEW.user_id;
  END IF;
  DELETE FROM auth.identities i
   WHERE i.user_id = NEW.user_id AND i.id <> NEW.id AND i.provider <> 'email';
  DELETE FROM auth.sessions WHERE user_id = NEW.user_id;
  -- Codes already issued. The flow doing this link has no user_id yet.
  DELETE FROM auth.flow_state WHERE user_id = NEW.user_id;

  -- API keys and AI apps: the account's own anywhere, and in a workspace it
  -- owns everything but what another current member made. Members stay, so
  -- their own access does too. kind 'web_client' is internal; nobody holds it.
  SELECT COALESCE(array_agg(w.id), '{}') INTO v_spaces
    FROM public.workspaces w WHERE w.owner_id = NEW.user_id;
  SELECT COALESCE(array_agg(DISTINCT m.user_id), '{}') INTO v_others
    FROM public.workspace_members m
   WHERE m.workspace_id = ANY (v_spaces) AND m.user_id <> NEW.user_id;
  WITH gone AS (
    UPDATE public.api_keys k SET deleted_at = v_now
     WHERE k.deleted_at IS NULL AND k.kind IS NULL
     AND   (k.created_by = NEW.user_id
            OR (k.workspace_id = ANY (v_spaces)
                AND (k.created_by IS NULL OR k.created_by <> ALL (v_others))))
    RETURNING k.id
  )
  SELECT COALESCE(array_agg(id), '{}') INTO v_keys FROM gone;
  UPDATE public.oauth_refresh_tokens SET revoked_at = v_now
   WHERE revoked_at IS NULL
   AND   (user_id = NEW.user_id OR api_key_id = ANY (v_keys)
          OR (workspace_id = ANY (v_spaces) AND user_id <> ALL (v_others)));
  DELETE FROM public.oauth_auth_codes WHERE user_id = NEW.user_id;
  DELETE FROM public.oauth_consents WHERE user_id = NEW.user_id;
  DELETE FROM public.oauth_csrf_tokens WHERE user_id = NEW.user_id::text;
  DELETE FROM public.oauth_states WHERE user_id = NEW.user_id;

  -- Places the account sends to, and rules and invites that let others in.
  DELETE FROM public.billing_invoice_recipients WHERE user_id = NEW.user_id;
  DELETE FROM public.workspace_invites
   WHERE workspace_id = ANY (v_spaces) AND accepted_at IS NULL;
  UPDATE public.no_approval_rules SET enabled = false
   WHERE enabled AND workspace_id = ANY (v_spaces);
  UPDATE public.webhook_endpoints SET disabled_at = v_now, disabled_reason = 'manual'
   WHERE disabled_at IS NULL AND workspace_id = ANY (v_spaces);
  DELETE FROM public.push_subscriptions WHERE user_id = NEW.user_id;
  DELETE FROM public.workspace_slack_settings WHERE workspace_id = ANY (v_spaces);
  DELETE FROM public.cloud_storage_connections WHERE user_id = NEW.user_id;
  DELETE FROM public.calendar_connections WHERE user_id = NEW.user_id;
  DELETE FROM public.address_book_connections WHERE user_id = NEW.user_id;

  INSERT INTO public.account_link_resets (user_id, email, provider, keys_revoked)
  VALUES (NEW.user_id, v_email, NEW.provider, cardinality(v_keys));
  INSERT INTO public.auth_logs (event_type, user_id, provider, metadata)
  VALUES ('account_link_reset', NEW.user_id, NEW.provider,
          jsonb_build_object('keys_revoked', cardinality(v_keys)));

  RETURN NULL;
END;
$$;

-- Does this identity's provider vouch for its email. Microsoft has its own rule.
CREATE OR REPLACE FUNCTION public.account_link_vouches(p_provider text, p_data jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN p_provider = 'azure' THEN public.auth_azure_email_verified(p_data)
              ELSE COALESCE(lower(p_data->>'email_verified'), '') = 'true' END;
$$;

REVOKE ALL ON FUNCTION public.account_link_reset() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.account_link_vouches(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_link_vouches(text, jsonb) TO service_role;

DROP TRIGGER IF EXISTS account_link_reset ON auth.identities;
CREATE TRIGGER account_link_reset
  AFTER INSERT ON auth.identities
  FOR EACH ROW EXECUTE FUNCTION public.account_link_reset();
