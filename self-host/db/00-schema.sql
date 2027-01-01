-- ============================================================
-- MCPEmails, Self-host schema
-- ============================================================
-- A consolidated, dependency-free schema for running the MCP server
-- against a plain PostgreSQL + PostgREST stack, no Supabase Auth,
-- Storage, Realtime, Vault, pg_cron, or Stripe required.
--
-- It contains ONLY what the mcp-server edge function reads or writes:
--   • workspaces        (tenancy container; one is seeded for you)
--   • users             (key/inbox owner; one operator is seeded)
--   • inboxes           (connected mailboxes; encrypted credentials)
--   • api_keys          (hashed, scoped MCP keys)
--   • activity_log      (append-only tool-call log)
--   • scheduled_sends   (future-delivery queue)
--   • rate_limit_buckets + rate_limit_check()
--   • the tables behind send approvals, bulk plans/runs, automations,
--     idempotency keys, the usage meter and client capabilities, plus the
--     RPCs the server calls (workspace_action_allowance() and friends)
--
-- Tables the server only touches on hosted paths (billing emails, funnel
-- events, OAuth refresh tokens) are here too, so those lookups return an
-- empty result instead of a PostgREST "relation does not exist" error.
--
-- The server authenticates with API keys and talks to the database as
-- the service_role (bypassing RLS), so the user-facing RLS policies and
-- billing/OAuth-client machinery from the hosted product are intentionally
-- omitted. This file is applied automatically on first container start
-- (docker-entrypoint-initdb.d).
--
-- KEEP IT RE-RUNNABLE. `make migrate` pipes this whole file into an existing
-- database to upgrade it, so every statement must be a no-op the second time:
-- CREATE ... IF NOT EXISTS, CREATE OR REPLACE, ADD COLUMN IF NOT EXISTS,
-- ON CONFLICT DO NOTHING. A column added to a table that already exists goes
-- in an ALTER TABLE ... ADD COLUMN IF NOT EXISTS block below its CREATE TABLE,
-- never into the CREATE TABLE itself (an existing install skips that).
--
-- KEEP IT IN SYNC. When a migration in supabase/migrations adds a column,
-- table or RPC that mcp-server reads, add it here in the same PR.
-- supabase/functions/mcp-server/self-host-schema.test.ts fails CI when a
-- table, RPC or selected column the server names is missing from this file.
-- ============================================================

-- ── PostgREST roles ─────────────────────────────────────────────────────────
-- PostgREST connects as `authenticator` and SET ROLEs to the role named in the
-- request JWT's `role` claim. The MCP server presents a service_role JWT, so it
-- runs as service_role (BYPASSRLS). anon is the fallback role for tokenless
-- requests (the server never makes those, but PostgREST requires the role).
--
-- The authenticator password is injected from AUTHENTICATOR_PASSWORD by
-- 01-roles.sh so it is never hard-coded here.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticator') THEN
    CREATE ROLE authenticator NOINHERIT LOGIN;
  END IF;
END
$$;

GRANT anon, authenticated, service_role TO authenticator;

-- ── updated_at trigger helper (no extension dependency) ──────────────────────
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ============================================================
-- TABLE: users  (standalone, no auth.users dependency)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  display_name  text,
  avatar_url    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE TRIGGER users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================
-- TABLE: workspaces
-- ============================================================
CREATE TABLE IF NOT EXISTS public.workspaces (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text NOT NULL UNIQUE,
  display_name  text NOT NULL,
  owner_id      uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  plan          text NOT NULL DEFAULT 'free',
  grandfathered boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- Columns the server reads or writes that postdate the first self-host release.
-- free_action_cap_exempt feeds workspace_action_allowance(); the analytics and
-- onboarding markers are written once, on the first tool call.
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS deleted_at                         timestamptz,
  ADD COLUMN IF NOT EXISTS free_action_cap_exempt             boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS draft_editor_enabled               boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS draft_editor_hidden                boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bulk_undo_hidden                   boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS card_diagnostics                   boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS chat_send_confirm_enabled          boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pro_features_enabled               boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS subscription_cleanup_enabled       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sends_frozen_at                    timestamptz,
  ADD COLUMN IF NOT EXISTS fanout_recipient_limit             integer CHECK (fanout_recipient_limit IS NULL OR fanout_recipient_limit > 0),
  ADD COLUMN IF NOT EXISTS payment_issue_since                timestamptz,
  ADD COLUMN IF NOT EXISTS payment_issue_kind                 text CHECK (payment_issue_kind IS NULL OR payment_issue_kind IN ('declined', 'confirm')),
  ADD COLUMN IF NOT EXISTS payment_notice_shown_on            date,
  ADD COLUMN IF NOT EXISTS chat_checkout_link_enabled         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS analytics_first_tool_name          text,
  ADD COLUMN IF NOT EXISTS analytics_first_tool_provider      text,
  ADD COLUMN IF NOT EXISTS analytics_first_tool_client        text,
  ADD COLUMN IF NOT EXISTS analytics_first_tool_path          text,
  ADD COLUMN IF NOT EXISTS analytics_first_tool_used_at       timestamptz,
  ADD COLUMN IF NOT EXISTS onboarding_stage                   text NOT NULL DEFAULT 'started',
  ADD COLUMN IF NOT EXISTS onboarding_client                  text,
  ADD COLUMN IF NOT EXISTS onboarding_technical_activated_at  timestamptz,
  ADD COLUMN IF NOT EXISTS onboarding_value_activated_at      timestamptz,
  ADD COLUMN IF NOT EXISTS onboarding_welcome_shown_at        timestamptz,
  ADD COLUMN IF NOT EXISTS acquisition_country                text;
CREATE INDEX IF NOT EXISTS idx_workspaces_owner_id ON public.workspaces (owner_id);

-- First-result welcome line (hosted: 20261026221917_onboarding_connect_steps.sql).
-- Hosted, it shows to internal accounts only; self-host has none, so never.
CREATE OR REPLACE FUNCTION public.claim_onboarding_welcome(p_workspace_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT false; $$;
-- Onboarding Flow B (hosted: 20261026233917_onboarding_flow_b.sql). Hosted, it
-- runs for workspaces in the onb_convert experiment arm; self-host has none.
CREATE OR REPLACE FUNCTION public.onboarding_convert_on(p_workspace_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT false; $$;
CREATE OR REPLACE FUNCTION public.claim_usage_meter_note(p_workspace_id uuid, p_level integer, p_period_start timestamptz) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT false; $$;
CREATE OR REPLACE FUNCTION public.usage_month_summary(p_workspace_id uuid, p_since timestamptz)
    RETURNS TABLE (reads integer, drafts integer, sends integer)
    LANGUAGE sql STABLE
    AS $$ SELECT 0, 0, 0 WHERE false; $$;
CREATE OR REPLACE TRIGGER workspaces_updated_at
  BEFORE UPDATE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================
-- TABLE: inboxes  (connected mailboxes; AES-256-GCM creds at rest)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.inboxes (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id            uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  provider                text NOT NULL,                    -- 'gmail' | 'outlook' | 'imap' | 'fastmail'
  service                 text,                             -- branded IMAP: icloud|yahoo|zoho|yandex|generic|fastmail
  email_address           text NOT NULL,
  display_name            text,
  -- OAuth providers (Gmail, Outlook). Unused by the IMAP/SMTP self-host path.
  oauth_access_token      text,
  oauth_refresh_token     text,
  oauth_token_expires_at  timestamptz,
  oauth_scope             text,
  oauth_refresh_lock_until timestamptz,                     -- refresh lease, rotating refresh tokens (Fastmail)
  -- IMAP/SMTP providers
  imap_host               text,
  imap_port               integer,
  imap_tls                boolean NOT NULL DEFAULT true,
  imap_username           text,                             -- COALESCE(imap_username, email_address)
  smtp_host               text,
  smtp_port               integer,
  smtp_tls                boolean NOT NULL DEFAULT true,
  imap_password           text,                             -- AES-256-GCM, base64url
  -- Per-inbox signature (plaintext; not secret)
  signature_html          text,
  signature_text          text,
  signature_enabled       boolean NOT NULL DEFAULT true,
  signature_reply_mode    text NOT NULL DEFAULT 'first_only'
                            CHECK (signature_reply_mode IN ('always', 'first_only', 'never')),
  signature_source        text CHECK (signature_source IS NULL OR signature_source IN ('manual', 'gmail_import')),
  signature_updated_at    timestamptz,
  -- Connection state
  status                  text NOT NULL DEFAULT 'pending',  -- 'pending' | 'active' | 'error' | 'revoked'
  last_sync_at            timestamptz,
  last_error              text,
  deleted_at              timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inboxes_service_check
    CHECK (service IS NULL OR service IN ('icloud', 'yahoo', 'zoho', 'yandex', 'generic', 'fastmail', 'gmail', 'aol'))
);
-- The encrypted credentials are base64url TEXT, as in the hosted schema since
-- migration 20260524200000. They were bytea here, so PostgREST returned them
-- hex-encoded ("\x7678...") and every IMAP/SMTP call failed with "Failed to
-- decode base64". The CLI always wrote the base64url string, so converting the
-- bytes back to text recovers it exactly.
DO $$
DECLARE
  c text;
BEGIN
  FOREACH c IN ARRAY ARRAY['oauth_access_token', 'oauth_refresh_token', 'imap_password'] LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inboxes'
        AND column_name = c AND data_type = 'bytea'
    ) THEN
      EXECUTE format('ALTER TABLE public.inboxes ALTER COLUMN %I TYPE text USING encode(%I, ''escape'')', c, c);
    END IF;
  END LOOP;
END
$$;
-- Columns the server reads or writes that postdate the first self-host release.
-- Every inbox lookup selects the security and review columns, so without them
-- each tool that resolves an inbox fails with "No inbox matches" (issue #82).
ALTER TABLE public.inboxes
  ADD COLUMN IF NOT EXISTS imap_security          text NOT NULL DEFAULT 'tls'
    CONSTRAINT inboxes_imap_security_check CHECK (imap_security IN ('tls', 'starttls')),
  ADD COLUMN IF NOT EXISTS smtp_security          text NOT NULL DEFAULT 'tls'
    CONSTRAINT inboxes_smtp_security_check CHECK (smtp_security IN ('tls', 'starttls')),
  ADD COLUMN IF NOT EXISTS send_approval_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS send_review_mode       text NOT NULL DEFAULT 'off'
    CONSTRAINT inboxes_send_review_mode_check CHECK (send_review_mode IN ('off', 'chat', 'inline', 'dashboard')),
  ADD COLUMN IF NOT EXISTS bulk_review_mode       text NOT NULL DEFAULT 'off'
    CONSTRAINT inboxes_bulk_review_mode_check CHECK (bulk_review_mode IN ('off', 'plan')),
  ADD COLUMN IF NOT EXISTS draft_editor_hidden    boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS signature_embed_images boolean NOT NULL DEFAULT false,  -- send signature images inline (cid:) instead of as https URLs
  ADD COLUMN IF NOT EXISTS folder_overrides       jsonb,  -- per-role IMAP folder picked by the user, NULL = automatic (20261020230000)
  ADD COLUMN IF NOT EXISTS ai_instructions        text,   -- owner's standing instructions for AI clients, Pro feature (20261024235300)
  ADD COLUMN IF NOT EXISTS ai_instructions_updated_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS parked_at              timestamptz,  -- NULL = active; set when a lower plan parks the inbox (20261024173000)
  ADD COLUMN IF NOT EXISTS parked_reason          text;         -- 'plan_limit' while parked, else NULL
-- Connection route (20261208170000): auto, direct (never via the mail relay) or
-- relay (always via its fixed address). A self-host stack has no relay unless
-- SMTP_RELAY_URL is set; without one all three values dial directly.
ALTER TABLE public.inboxes
  ADD COLUMN IF NOT EXISTS relay_mode             text NOT NULL DEFAULT 'auto'
    CONSTRAINT inboxes_relay_mode_check CHECK (relay_mode IN ('auto', 'direct', 'relay'));
-- Inbox ownership and visibility (20261111190000). Single-tenant self-host
-- defaults to 'company' so every key in the workspace keeps every inbox.
ALTER TABLE public.inboxes
  ADD COLUMN IF NOT EXISTS owner_user_id          uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS visibility             text NOT NULL DEFAULT 'company'
                                                    CHECK (visibility IN ('private', 'company'));
-- Per-mailbox access (20261201220000). Self-host keeps every mailbox open to
-- every key: company-wide, everyone can send, no per-person rows.
ALTER TABLE public.inboxes
  ADD COLUMN IF NOT EXISTS everyone_access        text DEFAULT 'send'
                                                    CHECK (everyone_access IS NULL OR everyone_access IN ('read', 'send'));
CREATE TABLE IF NOT EXISTS public.inbox_access (
  inbox_id    uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  access      text NOT NULL CHECK (access IN ('read', 'send')),
  granted_by  uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (inbox_id, user_id)
);
-- Workspace AI instructions and the company signature
-- (20261201210000_workspace_instructions_and_company_signature).
ALTER TABLE public.inboxes
  ADD COLUMN IF NOT EXISTS workspace_instructions_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS signature_title        text,  -- {title} in the company signature
  ADD COLUMN IF NOT EXISTS signature_phone        text;  -- {phone} in the company signature
CREATE TABLE IF NOT EXISTS public.workspace_mail_settings (
  workspace_id     uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  ai_instructions  text CHECK (ai_instructions IS NULL OR char_length(ai_instructions) BETWEEN 1 AND 2000),
  signature_html   text,
  signature_text   text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid REFERENCES public.users(id) ON DELETE SET NULL
);
-- The rules for folder_overrides, as in the hosted migration 20261020230000:
-- keys sent/drafts/trash/spam/archive, string values of 1 to 512 characters,
-- never INBOX, never one folder for two roles.
CREATE OR REPLACE FUNCTION public.inbox_folder_overrides_valid(overrides jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT overrides IS NULL OR (
    jsonb_typeof(overrides) = 'object'
    AND (overrides - ARRAY['sent', 'drafts', 'trash', 'spam', 'archive']) = '{}'::jsonb
    AND NOT EXISTS (
      SELECT 1
        FROM jsonb_each(overrides) AS e(key, value)
       WHERE jsonb_typeof(e.value) <> 'string'
          OR char_length(e.value #>> '{}') NOT BETWEEN 1 AND 512
          OR upper(e.value #>> '{}') = 'INBOX'
    )
    AND (SELECT count(*) FROM jsonb_each(overrides))
      = (SELECT count(DISTINCT e.value) FROM jsonb_each(overrides) AS e(key, value))
  );
$$;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.inboxes'::regclass
       AND conname = 'inboxes_folder_overrides_check'
  ) THEN
    ALTER TABLE public.inboxes
      ADD CONSTRAINT inboxes_folder_overrides_check
      CHECK (public.inbox_folder_overrides_valid(folder_overrides));
  END IF;
END
$$;
-- The rule for ai_instructions, as in the hosted migration 20261024235300:
-- trimmed, 1 to 2000 characters, or NULL.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.inboxes'::regclass
       AND conname = 'inboxes_ai_instructions_check'
  ) THEN
    ALTER TABLE public.inboxes
      ADD CONSTRAINT inboxes_ai_instructions_check
      CHECK (
        ai_instructions IS NULL
        OR (char_length(ai_instructions) BETWEEN 1 AND 2000
            AND ai_instructions = btrim(ai_instructions, E' \t\r\n'))
      );
  END IF;
END
$$;
-- Parking, as in the hosted migration 20261024173000: both NULL, or both set
-- with a known reason.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.inboxes'::regclass
       AND conname = 'inboxes_parked_reason_check'
  ) THEN
    ALTER TABLE public.inboxes
      ADD CONSTRAINT inboxes_parked_reason_check
      CHECK (
        (parked_at IS NULL AND parked_reason IS NULL)
        OR (parked_at IS NOT NULL AND parked_reason IS NOT NULL AND parked_reason IN ('plan_limit'))
      );
  END IF;
END
$$;
CREATE INDEX IF NOT EXISTS idx_inboxes_workspace_id_status   ON public.inboxes (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_inboxes_workspace_id_provider ON public.inboxes (workspace_id, provider);
-- Full (non-partial) unique index so `provision-inbox` can upsert by this pair
-- via ON CONFLICT. Single-tenant self-host never keeps duplicate soft-deleted
-- rows for one address, reconnecting the same address updates the row in place
-- (clearing deleted_at). The hosted product uses a partial index instead to
-- allow many soft-deleted rows per address.
CREATE UNIQUE INDEX IF NOT EXISTS idx_inboxes_workspace_email
  ON public.inboxes (workspace_id, email_address);
CREATE OR REPLACE TRIGGER inboxes_updated_at
  BEFORE UPDATE ON public.inboxes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================
-- TABLE: api_keys  (SHA-256 hash only; scoped; inbox-restricted)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.api_keys (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by    uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  name          text NOT NULL,
  key_prefix    text NOT NULL,        -- first 8 chars, for display
  key_hash      text NOT NULL UNIQUE, -- SHA-256 hex of the full key
  scopes        text[] NOT NULL DEFAULT '{}',
  inbox_ids     uuid[],               -- null = all inboxes; array = restrict
  expires_at    timestamptz,
  last_used_at  timestamptz,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- Columns the server reads or writes that postdate the first self-host release.
ALTER TABLE public.api_keys
  ADD COLUMN IF NOT EXISTS directory_grant uuid[],
  ADD COLUMN IF NOT EXISTS card_build_notified text,  -- card build last announced on tools/list
  ADD COLUMN IF NOT EXISTS card_listed         boolean,  -- last tools/list carried the draft card
  ADD COLUMN IF NOT EXISTS kind                text
    CONSTRAINT api_keys_kind_check CHECK (kind IS NULL OR kind = 'web_client');
CREATE INDEX IF NOT EXISTS idx_api_keys_workspace_id_active ON public.api_keys (workspace_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_api_keys_key_prefix          ON public.api_keys (key_prefix);
CREATE OR REPLACE TRIGGER api_keys_updated_at
  BEFORE UPDATE ON public.api_keys
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================
-- TABLE: activity_log  (append-only tool-call log)
-- Non-partitioned here, the hosted product range-partitions by month for
-- retention; a single self-host instance does not need that machinery.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.activity_log (
  id            uuid NOT NULL DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  api_key_id    uuid REFERENCES public.api_keys(id) ON DELETE SET NULL,
  inbox_id      uuid REFERENCES public.inboxes(id) ON DELETE SET NULL,
  tool_name     text NOT NULL,
  status        text NOT NULL,        -- 'success' | 'error' | 'rate_limited'
  error_code    text,
  duration_ms   integer,
  ip_address    inet,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
ALTER TABLE public.activity_log
  ADD COLUMN IF NOT EXISTS error_details jsonb;
-- The person the call acted as (hosted migration 20261111190100). The hosted
-- trigger that fills it for a key with no creator is not needed here: the
-- server writes the key's creator, and a NULL means the workspace owner.
ALTER TABLE public.activity_log
  ADD COLUMN IF NOT EXISTS user_id uuid;
CREATE INDEX IF NOT EXISTS idx_activity_log_workspace_created ON public.activity_log (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_log_api_key_created   ON public.activity_log (api_key_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_log_tool_created      ON public.activity_log (tool_name, created_at);
-- An outbound call's send record (hosted migration 20261208160000, MCPE-21):
-- read by email_read { action: "send_status" }. Ids only, never content.
ALTER TABLE public.activity_log
  ADD COLUMN IF NOT EXISTS send_id uuid,
  ADD COLUMN IF NOT EXISTS message_id text,
  ADD COLUMN IF NOT EXISTS idempotency_key_digest text,
  ADD COLUMN IF NOT EXISTS approval_id uuid,
  ADD COLUMN IF NOT EXISTS scheduled_send_id uuid;
CREATE INDEX IF NOT EXISTS idx_activity_log_send_id ON public.activity_log (workspace_id, send_id) WHERE send_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activity_log_idempotency_digest ON public.activity_log (workspace_id, idempotency_key_digest, created_at DESC) WHERE idempotency_key_digest IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activity_log_message_id ON public.activity_log (workspace_id, message_id) WHERE message_id IS NOT NULL;

-- ============================================================
-- TABLE: scheduled_sends  (future-delivery queue)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.scheduled_sends (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  inbox_id          uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  payload           jsonb NOT NULL,
  payload_encrypted boolean NOT NULL DEFAULT false,
  send_at           timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'sending', 'sent', 'error', 'cancelled')),
  sent_at           timestamptz,
  error_detail      text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
-- Who the send acts as at dispatch time (20261111190000). NULL = the workspace owner.
ALTER TABLE public.scheduled_sends ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.users(id) ON DELETE SET NULL;
-- When a row an outbound brake deferred may be tried again (20261203140000).
ALTER TABLE public.scheduled_sends
  ADD COLUMN IF NOT EXISTS retry_after timestamptz;
-- When the dispatcher handed a row to the provider (20261213120000).
ALTER TABLE public.scheduled_sends
  ADD COLUMN IF NOT EXISTS handed_off_at timestamptz;
CREATE INDEX IF NOT EXISTS scheduled_sends_pending_idx   ON public.scheduled_sends (send_at ASC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS scheduled_sends_workspace_idx ON public.scheduled_sends (workspace_id, send_at ASC) WHERE status IN ('pending', 'sending');
CREATE INDEX IF NOT EXISTS scheduled_sends_inbox_idx     ON public.scheduled_sends (inbox_id, created_at DESC);
CREATE OR REPLACE TRIGGER scheduled_sends_updated_at
  BEFORE UPDATE ON public.scheduled_sends
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================
-- Rate limiting: rate_limit_buckets + rate_limit_check()
-- ============================================================
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  key          text        PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count        integer     NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION public.rate_limit_check(
  p_key        text,
  p_max_count  integer,
  p_window_ms  bigint
)
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  v_now    timestamptz := now();
  v_cutoff timestamptz := v_now - (p_window_ms || ' milliseconds')::interval;
  v_count  integer;
BEGIN
  INSERT INTO public.rate_limit_buckets (key, window_start, count)
  VALUES (p_key, v_now, 1)
  ON CONFLICT (key) DO UPDATE
    SET window_start = CASE
          WHEN rate_limit_buckets.window_start <= v_cutoff THEN v_now
          ELSE rate_limit_buckets.window_start
        END,
        count = CASE
          WHEN rate_limit_buckets.window_start <= v_cutoff THEN 1
          ELSE rate_limit_buckets.count + 1
        END
  RETURNING count INTO v_count;

  RETURN v_count <= p_max_count;
END;
$$;

-- ============================================================
-- Outbound abuse brakes: outbound_send_events, inbox_send_brakes,
-- outbound_send_gate(), outbound_send_refusal()
-- (migrations 20261024130000_outbound_abuse_brakes.sql and
-- 20261103120000_fanout_brake_scope.sql). The hosted
-- schema runs purge_outbound_send_events() hourly with pg_cron; self-host has
-- no pg_cron, so run it from your own scheduler to keep the table small.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.outbound_send_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id   uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  inbox_id       uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('message', 'recipient', 'refusal')),
  messages       integer NOT NULL DEFAULT 1 CHECK (messages >= 1),
  content_hash   text CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'),
  recipient_hash text CHECK (recipient_hash IS NULL OR recipient_hash ~ '^[0-9a-f]{64}$'),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_outbound_send_events_inbox_kind_time
  ON public.outbound_send_events (inbox_id, kind, created_at);
CREATE INDEX IF NOT EXISTS idx_outbound_send_events_inbox_content_time
  ON public.outbound_send_events (inbox_id, content_hash, created_at)
  WHERE kind = 'recipient';
CREATE INDEX IF NOT EXISTS idx_outbound_send_events_created_at
  ON public.outbound_send_events (created_at);
CREATE INDEX IF NOT EXISTS idx_outbound_send_events_workspace_id
  ON public.outbound_send_events (workspace_id);

ALTER TABLE public.outbound_send_events ENABLE ROW LEVEL SECURITY;

-- Current brake state per inbox. A row exists only once a brake has tripped.
CREATE TABLE IF NOT EXISTS public.inbox_send_brakes (
  inbox_id            uuid PRIMARY KEY REFERENCES public.inboxes(id) ON DELETE CASCADE,
  workspace_id        uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  fanout_hold_until   timestamptz,
  fanout_content_hash text CHECK (fanout_content_hash IS NULL OR fanout_content_hash ~ '^[0-9a-f]{64}$'),
  refusal_pause_until timestamptz,
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inbox_send_brakes_workspace_id
  ON public.inbox_send_brakes (workspace_id);

ALTER TABLE public.inbox_send_brakes ENABLE ROW LEVEL SECURITY;

-- ── outbound_send_gate ──────────────────────────────────────────────────────
-- Decide one send and, when it is allowed and p_commit is true, record it, in
-- one transaction serialised per inbox (advisory lock), so two concurrent
-- sends cannot both slip under a ceiling.
--
-- Returns jsonb { decision, retry_at?, newly_tripped? } where decision is one
-- of: allow | frozen | paused | daily_limit | hold.
--
-- p_human_approved: the send is already a human's decision (an approved send
-- being dispatched). It skips the fan-out brake, which exists to put a human
-- in the loop, and is still counted and still subject to the other three.
CREATE OR REPLACE FUNCTION public.outbound_send_gate(
  p_workspace_id     uuid,
  p_inbox_id         uuid,
  p_messages         integer,
  p_content_hash     text,
  p_recipient_hashes text[],
  p_daily_limit      integer,
  p_fanout_limit     integer,
  p_fanout_window_ms bigint,
  p_human_approved   boolean,
  p_commit           boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now        timestamptz := now();
  v_messages   integer := GREATEST(COALESCE(p_messages, 1), 1);
  v_frozen     timestamptz;
  v_brake      public.inbox_send_brakes%ROWTYPE;
  v_sent       bigint;
  v_oldest     timestamptz;
  v_distinct   bigint;
  v_hold_until timestamptz;
  v_limit      integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('outbound_send_gate:' || p_inbox_id::text, 0));

  SELECT sends_frozen_at, COALESCE(fanout_recipient_limit, p_fanout_limit)
    INTO v_frozen, v_limit
    FROM public.workspaces WHERE id = p_workspace_id;
  v_limit := COALESCE(v_limit, p_fanout_limit);
  IF v_frozen IS NOT NULL THEN
    RETURN jsonb_build_object('decision', 'frozen');
  END IF;

  SELECT * INTO v_brake FROM public.inbox_send_brakes WHERE inbox_id = p_inbox_id;
  IF v_brake.refusal_pause_until IS NOT NULL AND v_brake.refusal_pause_until > v_now THEN
    RETURN jsonb_build_object('decision', 'paused', 'retry_at', v_brake.refusal_pause_until);
  END IF;

  SELECT COALESCE(sum(messages), 0), min(created_at) INTO v_sent, v_oldest
    FROM public.outbound_send_events
   WHERE inbox_id = p_inbox_id AND kind = 'message' AND created_at > v_now - interval '24 hours';
  IF v_sent + v_messages > p_daily_limit THEN
    RETURN jsonb_build_object(
      'decision', 'daily_limit',
      'retry_at', COALESCE(v_oldest, v_now) + interval '24 hours'
    );
  END IF;

  IF NOT COALESCE(p_human_approved, false) THEN
    -- Only the message that tripped the brake is held. Other mail from the
    -- inbox goes out. A row from before fanout_content_hash existed has no
    -- hash, so it holds nothing.
    IF v_brake.fanout_hold_until IS NOT NULL AND v_brake.fanout_hold_until > v_now
       AND p_content_hash IS NOT NULL AND v_brake.fanout_content_hash = p_content_hash THEN
      RETURN jsonb_build_object('decision', 'hold', 'reason', 'fanout', 'retry_at', v_brake.fanout_hold_until, 'newly_tripped', false);
    END IF;

    IF p_content_hash IS NOT NULL AND COALESCE(cardinality(p_recipient_hashes), 0) > 0 THEN
      SELECT count(*) INTO v_distinct FROM (
        SELECT recipient_hash FROM public.outbound_send_events
         WHERE inbox_id = p_inbox_id
           AND kind = 'recipient'
           AND content_hash = p_content_hash
           AND created_at > v_now - (p_fanout_window_ms || ' milliseconds')::interval
        UNION
        SELECT unnest(p_recipient_hashes)
      ) AS recipients;
      IF v_distinct > v_limit THEN
        -- Held for one window, the same span the count looks back over.
        v_hold_until := v_now + (p_fanout_window_ms || ' milliseconds')::interval;
        INSERT INTO public.inbox_send_brakes (inbox_id, workspace_id, fanout_hold_until, fanout_content_hash, updated_at)
        VALUES (p_inbox_id, p_workspace_id, v_hold_until, p_content_hash, v_now)
        ON CONFLICT (inbox_id) DO UPDATE
          SET fanout_hold_until = EXCLUDED.fanout_hold_until,
              fanout_content_hash = EXCLUDED.fanout_content_hash,
              updated_at = v_now;
        RETURN jsonb_build_object('decision', 'hold', 'reason', 'fanout', 'retry_at', v_hold_until, 'newly_tripped', true);
      END IF;
    END IF;
  END IF;

  IF COALESCE(p_commit, true) THEN
    INSERT INTO public.outbound_send_events (workspace_id, inbox_id, kind, messages)
    VALUES (p_workspace_id, p_inbox_id, 'message', v_messages);
    IF p_content_hash IS NOT NULL AND COALESCE(cardinality(p_recipient_hashes), 0) > 0 THEN
      INSERT INTO public.outbound_send_events (workspace_id, inbox_id, kind, content_hash, recipient_hash)
      SELECT p_workspace_id, p_inbox_id, 'recipient', p_content_hash, r
        FROM (SELECT DISTINCT unnest(p_recipient_hashes) AS r) AS distinct_recipients
       WHERE r IS NOT NULL;
    END IF;
  END IF;

  RETURN jsonb_build_object('decision', 'allow');
END;
$$;

-- ── outbound_send_refusal ───────────────────────────────────────────────────
-- Count one provider spam/policy refusal for an inbox. The p_threshold-th
-- refusal inside p_window_ms pauses the inbox for p_pause_ms. Returns jsonb
-- { paused, newly_tripped, retry_at? }.
CREATE OR REPLACE FUNCTION public.outbound_send_refusal(
  p_workspace_id uuid,
  p_inbox_id     uuid,
  p_threshold    integer,
  p_window_ms    bigint,
  p_pause_ms     bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now    timestamptz := now();
  v_count  bigint;
  v_until  timestamptz;
  v_active timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('outbound_send_gate:' || p_inbox_id::text, 0));

  INSERT INTO public.outbound_send_events (workspace_id, inbox_id, kind)
  VALUES (p_workspace_id, p_inbox_id, 'refusal');

  SELECT refusal_pause_until INTO v_active FROM public.inbox_send_brakes WHERE inbox_id = p_inbox_id;
  IF v_active IS NOT NULL AND v_active > v_now THEN
    RETURN jsonb_build_object('paused', true, 'newly_tripped', false, 'retry_at', v_active);
  END IF;

  SELECT count(*) INTO v_count FROM public.outbound_send_events
   WHERE inbox_id = p_inbox_id AND kind = 'refusal'
     AND created_at > v_now - (p_window_ms || ' milliseconds')::interval;
  IF v_count < p_threshold THEN
    RETURN jsonb_build_object('paused', false, 'newly_tripped', false);
  END IF;

  v_until := v_now + (p_pause_ms || ' milliseconds')::interval;
  INSERT INTO public.inbox_send_brakes (inbox_id, workspace_id, refusal_pause_until, updated_at)
  VALUES (p_inbox_id, p_workspace_id, v_until, v_now)
  ON CONFLICT (inbox_id) DO UPDATE
    SET refusal_pause_until = EXCLUDED.refusal_pause_until, updated_at = v_now;
  RETURN jsonb_build_object('paused', true, 'newly_tripped', true, 'retry_at', v_until);
END;
$$;

-- ── outbound_send_refusal (with a message key) ─────────────────────────────
-- Same as the five-argument version, but one message refused several times
-- counts once. p_message_key is a SHA-256 hex digest of what identifies the
-- message (mcp-server/outbound-brakes.ts#refusalMessageKey): a draft id, a
-- forwarded message id plus recipients, or a subject, body and recipients.
-- A refusal whose key is already counted inside the window records nothing
-- and answers { paused, newly_tripped: false, duplicate: true }. A null key
-- counts every refusal, as before.
CREATE OR REPLACE FUNCTION public.outbound_send_refusal(
  p_workspace_id uuid,
  p_inbox_id     uuid,
  p_threshold    integer,
  p_window_ms    bigint,
  p_pause_ms     bigint,
  p_message_key  text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now    timestamptz := now();
  v_window timestamptz := now() - (p_window_ms || ' milliseconds')::interval;
  v_count  bigint;
  v_until  timestamptz;
  v_active timestamptz;
  v_key    text := CASE WHEN p_message_key ~ '^[0-9a-f]{64}$' THEN p_message_key END;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('outbound_send_gate:' || p_inbox_id::text, 0));

  SELECT refusal_pause_until INTO v_active FROM public.inbox_send_brakes WHERE inbox_id = p_inbox_id;

  IF v_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.outbound_send_events
     WHERE inbox_id = p_inbox_id AND kind = 'refusal' AND content_hash = v_key AND created_at > v_window
  ) THEN
    IF v_active IS NOT NULL AND v_active > v_now THEN
      RETURN jsonb_build_object('paused', true, 'newly_tripped', false, 'retry_at', v_active, 'duplicate', true);
    END IF;
    RETURN jsonb_build_object('paused', false, 'newly_tripped', false, 'duplicate', true);
  END IF;

  INSERT INTO public.outbound_send_events (workspace_id, inbox_id, kind, content_hash)
  VALUES (p_workspace_id, p_inbox_id, 'refusal', v_key);

  IF v_active IS NOT NULL AND v_active > v_now THEN
    RETURN jsonb_build_object('paused', true, 'newly_tripped', false, 'retry_at', v_active);
  END IF;

  SELECT count(*) INTO v_count FROM public.outbound_send_events
   WHERE inbox_id = p_inbox_id AND kind = 'refusal' AND created_at > v_window;
  IF v_count < p_threshold THEN
    RETURN jsonb_build_object('paused', false, 'newly_tripped', false);
  END IF;

  v_until := v_now + (p_pause_ms || ' milliseconds')::interval;
  INSERT INTO public.inbox_send_brakes (inbox_id, workspace_id, refusal_pause_until, updated_at)
  VALUES (p_inbox_id, p_workspace_id, v_until, v_now)
  ON CONFLICT (inbox_id) DO UPDATE
    SET refusal_pause_until = EXCLUDED.refusal_pause_until, updated_at = v_now;
  RETURN jsonb_build_object('paused', true, 'newly_tripped', true, 'retry_at', v_until);
END;
$$;


CREATE OR REPLACE FUNCTION public.purge_outbound_send_events()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_events bigint;
  v_brakes bigint;
BEGIN
  DELETE FROM public.outbound_send_events WHERE created_at < now() - interval '2 days';
  GET DIAGNOSTICS v_events = ROW_COUNT;
  DELETE FROM public.inbox_send_brakes
   WHERE COALESCE(fanout_hold_until, '-infinity') < now() - interval '1 day'
     AND COALESCE(refusal_pause_until, '-infinity') < now() - interval '1 day';
  GET DIAGNOSTICS v_brakes = ROW_COUNT;
  RETURN jsonb_build_object('outbound_send_events', v_events, 'inbox_send_brakes', v_brakes);
END;
$$;

-- ============================================================
-- Send history retention: purge_send_history()
-- (migration 20261030120000_retention_low_risk.sql, identical body). Clears
-- the stored message of finished scheduled sends and decided approvals after
-- 7 days, deletes approvals after 90 days, and drops expired idempotency keys
-- and bulk plans. The hosted schema runs it daily from pg_cron; self-host has
-- no pg_cron, so run `SELECT public.purge_send_history();` daily from your own
-- scheduler. Some tables it names are created further down; plpgsql
-- resolves names at call time, so that order is fine.
-- ============================================================
CREATE OR REPLACE FUNCTION public.purge_send_history()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_batch    constant integer := 1000;
  v_n        integer;
  v_sends    integer := 0;
  v_retired  integer := 0;
  v_cleared  integer := 0;
  v_deleted  integer := 0;
  v_idem     integer := 0;
  v_plans    integer := 0;
BEGIN
  -- scheduled_sends: message body of finished sends.
  LOOP
    UPDATE public.scheduled_sends
    SET    payload = '{}'::jsonb,
           payload_encrypted = true
    WHERE  id IN (
      SELECT s.id
      FROM   public.scheduled_sends s
      WHERE  s.status IN ('sent', 'error', 'cancelled')
        AND  s.updated_at < now() - interval '7 days'
        AND  s.payload <> '{}'::jsonb
        AND  NOT (s.payload_encrypted = false
                  AND jsonb_typeof(s.payload) = 'object'
                  AND s.payload ? 'approval_id')
      LIMIT  c_batch
    );
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_sends := v_sends + v_n;
    EXIT WHEN v_n < c_batch;
  END LOOP;

  -- send_approvals: retire requests that expired while nobody looked.
  UPDATE public.send_approvals
  SET    status = 'expired',
         decided_at = coalesce(expires_at, created_at + interval '24 hours')
  WHERE  status = 'pending'
    AND  coalesce(expires_at, created_at + interval '24 hours') < now() - interval '1 day';
  GET DIAGNOSTICS v_retired = ROW_COUNT;

  -- send_approvals: message body 7 days after the decision.
  LOOP
    UPDATE public.send_approvals
    SET    payload = '{}'::jsonb
    WHERE  id IN (
      SELECT a.id
      FROM   public.send_approvals a
      WHERE  a.status IN ('approved', 'rejected', 'cancelled', 'expired')
        AND  coalesce(a.decided_at, a.created_at) < now() - interval '7 days'
        AND  a.payload <> '{}'::jsonb
        AND  NOT EXISTS (
               SELECT 1 FROM public.scheduled_sends s
               WHERE  s.status IN ('pending', 'sending')
                 AND  (s.id = a.dispatch_scheduled_send_id
                       OR (s.payload_encrypted = false
                           AND jsonb_typeof(s.payload) = 'object'
                           AND s.payload ->> 'approval_id' = a.id::text))
             )
      LIMIT  c_batch
    );
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_cleared := v_cleared + v_n;
    EXIT WHEN v_n < c_batch;
  END LOOP;

  -- send_approvals: the record itself after 90 days.
  LOOP
    DELETE FROM public.send_approvals
    WHERE  id IN (
      SELECT a.id
      FROM   public.send_approvals a
      WHERE  a.status <> 'pending'
        AND  a.created_at < now() - interval '90 days'
        AND  NOT EXISTS (
               SELECT 1 FROM public.scheduled_sends s
               WHERE  s.status IN ('pending', 'sending')
                 AND  (s.id = a.dispatch_scheduled_send_id
                       OR (s.payload_encrypted = false
                           AND jsonb_typeof(s.payload) = 'object'
                           AND s.payload ->> 'approval_id' = a.id::text))
             )
      LIMIT  c_batch
    );
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_deleted := v_deleted + v_n;
    EXIT WHEN v_n < c_batch;
  END LOOP;

  LOOP
    DELETE FROM public.outbound_idempotency
    WHERE  id IN (
      SELECT id FROM public.outbound_idempotency
      WHERE  expires_at < now() - interval '1 day'
      LIMIT  c_batch * 5
    );
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_idem := v_idem + v_n;
    EXIT WHEN v_n < c_batch * 5;
  END LOOP;

  LOOP
    DELETE FROM public.bulk_plans
    WHERE  id IN (
      SELECT id FROM public.bulk_plans
      WHERE  expires_at < now() - interval '7 days'
      LIMIT  c_batch * 5
    );
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_plans := v_plans + v_n;
    EXIT WHEN v_n < c_batch * 5;
  END LOOP;

  RETURN jsonb_build_object(
    'scheduled_sends_cleared', v_sends,
    'send_approvals_retired', v_retired,
    'send_approvals_cleared', v_cleared,
    'send_approvals_deleted', v_deleted,
    'outbound_idempotency', v_idem,
    'bulk_plans', v_plans
  );
END;
$$;

REVOKE ALL ON FUNCTION public.purge_send_history() FROM PUBLIC, anon, authenticated;

-- ============================================================
-- The rest of the data plane, copied from the hosted schema (pg_dump of
-- public, 2026-10-15) with RLS policies, grants to anon/authenticated and
-- auth.users foreign keys removed (they point at public.users here).
--
--   usage meter      action_usage, action_usage_reservations,
--                    usage_limit_events, workspace_usage_exemptions,
--                    user_usage_entitlements, user_billing
--   send review      send_approvals, outbound_idempotency
--   drafts           draft_lineage, draft_card_activity, draft_events
--   bulk operations  bulk_plans, bulk_runs
--   subscriptions    subscription_plans, unsubscribe_requests
--   automations      triage_rules, triage_runs, triage_run_items,
--                    triage_seen_messages
--   clients          mcp_client_capabilities, workspace_members
--   hosted-only      billing_email_sends, product_funnel_events,
--                    oauth_refresh_tokens, system_events
-- ============================================================

CREATE TABLE IF NOT EXISTS public.action_usage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    tool_name text NOT NULL,
    billable boolean NOT NULL,
    quantity integer DEFAULT 0 NOT NULL,
    meter_version integer DEFAULT 1 NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT action_usage_billable_quantity_check CHECK (((billable AND (quantity > 0)) OR ((NOT billable) AND (quantity = 0)))),
    CONSTRAINT action_usage_meter_version_check CHECK ((meter_version > 0)),
    CONSTRAINT action_usage_quantity_check CHECK ((quantity >= 0)),
    CONSTRAINT action_usage_pkey PRIMARY KEY (id),
    CONSTRAINT action_usage_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS action_usage_billable_workspace_occurred_idx ON public.action_usage (workspace_id, occurred_at DESC) WHERE billable;
CREATE INDEX IF NOT EXISTS action_usage_workspace_meter_occurred_idx ON public.action_usage (workspace_id, meter_version, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.action_usage_reservations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    tool_name text NOT NULL,
    meter_version integer NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT action_usage_reservations_meter_version_check CHECK ((meter_version > 0)),
    CONSTRAINT action_usage_reservations_pkey PRIMARY KEY (id),
    CONSTRAINT action_usage_reservations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS action_usage_reservations_workspace_expiry_idx ON public.action_usage_reservations (workspace_id, expires_at);

CREATE TABLE IF NOT EXISTS public.usage_limit_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    effective_plan text NOT NULL,
    used_actions integer NOT NULL,
    cap integer NOT NULL,
    meter_version integer DEFAULT 1 NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT usage_limit_events_cap_check CHECK ((cap > 0)),
    CONSTRAINT usage_limit_events_meter_version_check CHECK ((meter_version > 0)),
    CONSTRAINT usage_limit_events_used_actions_check CHECK ((used_actions >= 0)),
    CONSTRAINT usage_limit_events_pkey PRIMARY KEY (id),
    CONSTRAINT usage_limit_events_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS usage_limit_events_occurred_idx ON public.usage_limit_events (occurred_at DESC);
-- limit_kind: 'actions' (the MCP action cap) or 'inboxes' (the hosted Pro
-- inbox cap). mcp-server filters on it; an install created before the column
-- existed gets it here.
ALTER TABLE public.usage_limit_events
  ADD COLUMN IF NOT EXISTS limit_kind text DEFAULT 'actions' NOT NULL;
CREATE INDEX IF NOT EXISTS usage_limit_events_workspace_occurred_idx ON public.usage_limit_events (workspace_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.user_billing (
    user_id uuid NOT NULL,
    stripe_customer_id text,
    stripe_subscription_id text,
    subscription_status text,
    plan text DEFAULT 'free'::text NOT NULL,
    current_period_end timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    current_period_start timestamp with time zone,
    -- Pause / downgrade state (20261024233000). Hosted-only in practice (a
    -- self-host stack has no Stripe), mirrored because
    -- workspace_action_allowance() reads paused_from.
    paused_from timestamp with time zone,
    pause_resumes_at timestamp with time zone,
    pending_plan text,
    pending_plan_effective_at timestamp with time zone,
    inbox_keep_order jsonb,
    pause_history jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT user_billing_pkey PRIMARY KEY (user_id),
    CONSTRAINT user_billing_stripe_customer_id_key UNIQUE (stripe_customer_id),
    CONSTRAINT user_billing_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_billing_stripe_customer_id ON public.user_billing (stripe_customer_id) WHERE (stripe_customer_id IS NOT NULL);
ALTER TABLE public.user_billing
  ADD COLUMN IF NOT EXISTS last_decline_code text;

CREATE TABLE IF NOT EXISTS public.user_usage_entitlements (
    user_id uuid NOT NULL,
    kind text NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL,
    granted_by uuid,
    reason text NOT NULL,
    source text NOT NULL,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    unlimited_inboxes boolean DEFAULT false NOT NULL,
    referral_personal_until timestamp with time zone,
    CONSTRAINT user_usage_entitlements_kind_check CHECK ((kind = ANY (ARRAY['standard'::text, 'comped_scale'::text, 'referral_personal'::text]))),
    CONSTRAINT user_usage_entitlements_source_check CHECK ((source = ANY (ARRAY['migration'::text, 'support'::text, 'promotion'::text, 'referral'::text]))),
    CONSTRAINT user_usage_entitlements_pkey PRIMARY KEY (user_id),
    CONSTRAINT user_usage_entitlements_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT user_usage_entitlements_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE
);


-- Runtime switches (hosted: 20261019150000). The server reads
-- pro_features_public through workspace_pro_features(); a missing row is off.
CREATE TABLE IF NOT EXISTS public.pricing_switches (
    key text NOT NULL,
    enabled boolean NOT NULL,
    note text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pricing_switches_pkey PRIMARY KEY (key)
);


CREATE TABLE IF NOT EXISTS public.workspace_usage_exemptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    reason text NOT NULL,
    ticket_id text NOT NULL,
    granted_by uuid,
    granted_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    revoked_at timestamp with time zone,
    revoked_by uuid,
    revoke_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspace_usage_exemptions_expiry_after_grant CHECK (((expires_at IS NULL) OR (expires_at > granted_at))),
    CONSTRAINT workspace_usage_exemptions_reason_check CHECK (((char_length(reason) >= 1) AND (char_length(reason) <= 500))),
    CONSTRAINT workspace_usage_exemptions_revoke_reason_check CHECK (((revoke_reason IS NULL) OR ((char_length(revoke_reason) >= 1) AND (char_length(revoke_reason) <= 500)))),
    CONSTRAINT workspace_usage_exemptions_ticket_id_check CHECK (((char_length(ticket_id) >= 1) AND (char_length(ticket_id) <= 200))),
    CONSTRAINT workspace_usage_exemptions_pkey PRIMARY KEY (id),
    CONSTRAINT workspace_usage_exemptions_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT workspace_usage_exemptions_revoked_by_fkey FOREIGN KEY (revoked_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT workspace_usage_exemptions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workspace_usage_exemptions_active_idx ON public.workspace_usage_exemptions (workspace_id, expires_at) WHERE (revoked_at IS NULL);

CREATE TABLE IF NOT EXISTS public.workspace_members (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text DEFAULT 'owner'::text NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspace_members_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'member'::text, 'viewer'::text]))),
    CONSTRAINT workspace_members_pkey PRIMARY KEY (workspace_id, user_id),
    CONSTRAINT workspace_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT workspace_members_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id ON public.workspace_members (user_id);

CREATE TABLE IF NOT EXISTS public.product_funnel_events (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    workspace_id uuid NOT NULL,
    stage text NOT NULL,
    outcome text NOT NULL,
    category text NOT NULL,
    error_category text,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    phase text,
    connection_type text,
    auth_reason text,
    CONSTRAINT product_funnel_events_category_check CHECK ((category = ANY (ARRAY['gmail'::text, 'outlook'::text, 'fastmail'::text, 'icloud'::text, 'yahoo'::text, 'zoho'::text, 'yandex'::text, 'generic_imap'::text, 'api_key'::text, 'oauth'::text, 'claude'::text, 'chatgpt'::text, 'cursor'::text, 'vscode'::text, 'cline'::text, 'windsurf'::text, 'gemini'::text, 'zed'::text, 'jetbrains'::text, 'raycast'::text, 'warp'::text, 'curl'::text, 'unknown'::text, 'muse'::text, 'claude_code'::text, 'cowork'::text, 'codex'::text, 'gemini_cli'::text, 'grok'::text, 'grok_bot'::text, 'perplexity'::text, 'copilot'::text, 'github_copilot'::text, 'copilot_cli'::text, 'kimi'::text, 'workbuddy'::text, 'doubao'::text, 'deepseek'::text, 'qwenwork'::text, 'qwen'::text, 'qwen_code'::text, 'trae'::text, 'cherry_studio'::text, 'openclaw'::text, 'hermes'::text, 'other'::text, 'personal_month'::text, 'personal_year'::text, 'solo_month'::text, 'solo_year'::text, 'pro_month'::text, 'pro_year'::text, 'free'::text, 'personal'::text, 'solo'::text, 'pro'::text, 'pricing_page'::text, 'dashboard_billing'::text]))),
    CONSTRAINT product_funnel_events_connection_type_check CHECK (((connection_type IS NULL) OR (connection_type = ANY (ARRAY['first_connect'::text, 'reconnect'::text])))),
    CONSTRAINT product_funnel_events_error_category_check CHECK (((error_category IS NULL) OR (error_category = ANY (ARRAY['auth_failed'::text, 'validation_failed'::text, 'provider_denied'::text, 'token_exchange_failed'::text, 'plan_limit'::text, 'conflict'::text, 'persistence_failed'::text, 'unknown'::text, 'consent_required'::text, 'price_not_configured'::text, 'subscription_exists'::text, 'stripe_error'::text, 'no_customer'::text])))),
    CONSTRAINT product_funnel_events_outcome_check CHECK ((outcome = ANY (ARRAY['started'::text, 'success'::text, 'failure'::text]))),
    CONSTRAINT product_funnel_events_phase_check CHECK (((phase IS NULL) OR (phase = ANY (ARRAY['tcp'::text, 'tls'::text, 'greeting'::text, 'authentication'::text, 'smtp_tcp'::text, 'smtp_tls'::text, 'smtp_greeting'::text, 'smtp_authentication'::text, 'authorization'::text, 'token_exchange'::text, 'persistence'::text, 'complete'::text])))),
    CONSTRAINT product_funnel_events_stage_check CHECK ((stage = ANY (ARRAY['onboarding_started'::text, 'client_selected'::text, 'provider_selected'::text, 'inbox_connection'::text, 'connection_verified'::text, 'credential_created'::text, 'technical_activation'::text, 'value_activation'::text, 'first_tool_call'::text, 'paywall_reached'::text, 'pricing_viewed'::text, 'checkout_started'::text, 'checkout_completed'::text, 'billing_portal_opened'::text, 'plan_upgraded'::text, 'plan_downgraded'::text, 'multi_inbox_prompt'::text]))),
    CONSTRAINT product_funnel_events_terminal_error_check CHECK ((((outcome = ANY (ARRAY['started'::text, 'success'::text])) AND (error_category IS NULL)) OR (outcome = 'failure'::text))),
    CONSTRAINT product_funnel_events_pkey PRIMARY KEY (id),
    CONSTRAINT product_funnel_events_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS product_funnel_events_auth_reason_idx ON public.product_funnel_events (auth_reason, occurred_at DESC) WHERE (auth_reason IS NOT NULL);
CREATE INDEX IF NOT EXISTS product_funnel_events_billing_idx ON public.product_funnel_events (stage, occurred_at DESC) WHERE (stage = ANY (ARRAY['paywall_reached'::text, 'pricing_viewed'::text, 'checkout_started'::text, 'checkout_completed'::text, 'billing_portal_opened'::text, 'plan_upgraded'::text, 'plan_downgraded'::text]));
CREATE INDEX IF NOT EXISTS product_funnel_events_stage_outcome_occurred_idx ON public.product_funnel_events (stage, outcome, occurred_at DESC);
CREATE INDEX IF NOT EXISTS product_funnel_events_workspace_stage_occurred_idx ON public.product_funnel_events (workspace_id, stage, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.billing_email_sends (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    stripe_customer_id text,
    user_id uuid,
    recipient text NOT NULL,
    template text NOT NULL,
    scope_key text NOT NULL,
    send_after timestamp with time zone NOT NULL,
    sent_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    cancel_reason text,
    claimed_at timestamp with time zone,
    attempts smallint DEFAULT 0 NOT NULL,
    last_error text,
    resend_id text,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid,
    period_start timestamp with time zone,
    category text GENERATED ALWAYS AS (
CASE
    WHEN (template ~~ 'winback\_%'::text) THEN 'marketing'::text
    WHEN (template = ANY (ARRAY['usage_warning_80'::text, 'usage_limit_reached'::text, 'automation_paused_limit'::text])) THEN 'transactional'::text
    ELSE 'transactional'::text
END) STORED,
    CONSTRAINT billing_email_sends_keyed CHECK (((stripe_customer_id IS NOT NULL) OR (workspace_id IS NOT NULL))),
    CONSTRAINT billing_email_sends_single_outcome CHECK (((sent_at IS NULL) OR (cancelled_at IS NULL))),
    CONSTRAINT billing_email_sends_template_check CHECK ((template = ANY (ARRAY['dunning_1'::text, 'dunning_3'::text, 'dunning_7'::text, 'dunning_14'::text, 'card_expiry_30'::text, 'card_expiry_7'::text, 'cancel_ask'::text, 'winback_14'::text, 'winback_30'::text, 'usage_warning_80'::text, 'usage_limit_reached'::text, 'automation_paused_limit'::text]))),
    CONSTRAINT billing_email_sends_pkey PRIMARY KEY (id),
    CONSTRAINT billing_email_sends_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT billing_email_sends_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS billing_email_sends_due ON public.billing_email_sends (send_after) WHERE ((sent_at IS NULL) AND (cancelled_at IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS billing_email_sends_identity ON public.billing_email_sends (stripe_customer_id, template, scope_key);
CREATE INDEX IF NOT EXISTS billing_email_sends_open_scope ON public.billing_email_sends (stripe_customer_id, scope_key) WHERE ((sent_at IS NULL) AND (cancelled_at IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS billing_email_sends_workspace_template_period_idx ON public.billing_email_sends (workspace_id, template, period_start) WHERE (workspace_id IS NOT NULL);

CREATE TABLE IF NOT EXISTS public.system_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_type text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    CONSTRAINT system_events_payload_check CHECK ((jsonb_typeof(payload) = 'object'::text)),
    CONSTRAINT system_events_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text]))),
    CONSTRAINT system_events_pkey PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS system_events_event_type_created_at_idx ON public.system_events (event_type, created_at DESC);

CREATE TABLE IF NOT EXISTS public.mcp_client_capabilities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    api_key_id uuid NOT NULL,
    client_name text DEFAULT 'unknown'::text NOT NULL,
    client_version text DEFAULT 'unknown'::text NOT NULL,
    protocol_version text DEFAULT 'unknown'::text NOT NULL,
    capabilities jsonb DEFAULT '{}'::jsonb NOT NULL,
    supports_ui boolean DEFAULT false NOT NULL,
    first_seen timestamp with time zone DEFAULT now() NOT NULL,
    last_seen timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mcp_client_capabilities_pkey PRIMARY KEY (id),
    CONSTRAINT mcp_client_capabilities_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE CASCADE,
    CONSTRAINT mcp_client_capabilities_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS mcp_client_capabilities_identity_key ON public.mcp_client_capabilities (api_key_id, client_name, client_version, protocol_version);
CREATE INDEX IF NOT EXISTS mcp_client_capabilities_workspace_last_seen_idx ON public.mcp_client_capabilities (workspace_id, last_seen DESC);

CREATE TABLE IF NOT EXISTS public.oauth_refresh_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    refresh_hash text NOT NULL,
    client_id text NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    client_name text NOT NULL,
    scopes text[] DEFAULT '{}'::text[] NOT NULL,
    inbox_ids uuid[],
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    api_key_id uuid,
    resource text,
    CONSTRAINT oauth_refresh_tokens_pkey PRIMARY KEY (id),
    CONSTRAINT oauth_refresh_tokens_refresh_hash_key UNIQUE (refresh_hash),
    CONSTRAINT oauth_refresh_tokens_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE CASCADE,
    CONSTRAINT oauth_refresh_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT oauth_refresh_tokens_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_api_key_id_idx ON public.oauth_refresh_tokens (api_key_id);
CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_expires_at_idx ON public.oauth_refresh_tokens (expires_at);
CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_refresh_hash_idx ON public.oauth_refresh_tokens (refresh_hash);
CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_workspace_client_idx ON public.oauth_refresh_tokens (workspace_id, client_id);

CREATE TABLE IF NOT EXISTS public.send_approvals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    inbox_id uuid NOT NULL,
    api_key_id uuid,
    operation text NOT NULL,
    payload jsonb NOT NULL,
    payload_encrypted boolean DEFAULT true NOT NULL,
    summary jsonb DEFAULT '{}'::jsonb NOT NULL,
    send_at timestamp with time zone,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    decided_by uuid,
    decision_note text,
    decided_via text,
    decided_by_api_key_id uuid,
    expires_at timestamp with time zone,
    CONSTRAINT send_approvals_decided_via_check CHECK (((decided_via IS NULL) OR (decided_via = ANY (ARRAY['dashboard'::text, 'review_page'::text, 'mcp_app'::text])))),
    CONSTRAINT send_approvals_operation_check CHECK ((operation = ANY (ARRAY['email_send'::text, 'email_reply'::text, 'email_forward'::text, 'draft_send'::text, 'schedule_create'::text]))),
    CONSTRAINT send_approvals_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text, 'expired'::text]))),
    CONSTRAINT send_approvals_pkey PRIMARY KEY (id),
    CONSTRAINT send_approvals_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL,
    CONSTRAINT send_approvals_decided_by_api_key_id_fkey FOREIGN KEY (decided_by_api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL,
    CONSTRAINT send_approvals_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT send_approvals_inbox_id_fkey FOREIGN KEY (inbox_id) REFERENCES public.inboxes(id) ON DELETE CASCADE,
    CONSTRAINT send_approvals_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS send_approvals_pending_expiry_idx ON public.send_approvals (expires_at) WHERE (status = 'pending'::text);
CREATE INDEX IF NOT EXISTS send_approvals_workspace_pending_idx ON public.send_approvals (workspace_id, created_at DESC) WHERE (status = 'pending'::text);

-- Business recipient rule (hosted migration 20261111190100). NULL = any
-- recipient; otherwise a send outside these exact domains is held for approval.
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS allowed_recipient_domains text[];

-- Hours a held send stays decidable (hosted migration 20261114110000).
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS approval_window_hours integer NOT NULL DEFAULT 24;

-- Why a send was held and whose it is (hosted migration 20261111190100).
ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS hold_reason  text CHECK (hold_reason IS NULL OR hold_reason IN ('recipient_rule')),
  ADD COLUMN IF NOT EXISTS requested_by uuid REFERENCES public.users(id) ON DELETE SET NULL;

-- Fan-out brake: one held copy per send (hosted migration 20261117120000).
ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS dedupe_key text CHECK (dedupe_key IS NULL OR dedupe_key ~ '^[0-9a-f]{64}$');
CREATE INDEX IF NOT EXISTS send_approvals_pending_dedupe_idx
  ON public.send_approvals (inbox_id, dedupe_key)
  WHERE status = 'pending' AND dedupe_key IS NOT NULL;

-- Single-use approval dispatch (hosted migration 20261016160400). The
-- dispatcher binds an approval to the one scheduled_sends row allowed to send
-- it, and refuses (defers) every approved send while this column is missing.
ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS dispatch_scheduled_send_id uuid REFERENCES public.scheduled_sends(id) ON DELETE SET NULL;

-- scheduled_sends row integrity (hosted migration 20261016160400), for every
-- writer: the inbox belongs to the row's workspace, and a plaintext payload is
-- only ever an approval marker naming an approved approval of the same
-- workspace and inbox. The hosted grant/RLS half of that migration has no
-- counterpart here: anon/authenticated hold no table privileges in this schema
-- and the server talks to it as service_role.
CREATE OR REPLACE FUNCTION public.scheduled_sends_enforce_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_approval text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.inboxes i
    WHERE  i.id = NEW.inbox_id
      AND  i.workspace_id = NEW.workspace_id
  ) THEN
    RAISE EXCEPTION 'scheduled_sends: inbox % does not belong to workspace %',
      NEW.inbox_id, NEW.workspace_id
      USING ERRCODE = '23514';
  END IF;

  IF NOT NEW.payload_encrypted THEN
    v_approval := NULL;
    IF jsonb_typeof(NEW.payload) = 'object' THEN
      IF (SELECT count(*) FROM jsonb_object_keys(NEW.payload)) = 1 THEN
        v_approval := NEW.payload ->> 'approval_id';
      END IF;
    END IF;
    IF v_approval IS NULL
       OR v_approval !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'scheduled_sends: a plaintext payload must be an approval marker'
        USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.send_approvals a
      WHERE  a.id = v_approval::uuid
        AND  a.workspace_id = NEW.workspace_id
        AND  a.inbox_id = NEW.inbox_id
        AND  (TG_OP = 'UPDATE' OR a.status = 'approved')
    ) THEN
      RAISE EXCEPTION 'scheduled_sends: approval % is not an approved request of this workspace and inbox',
        v_approval
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS scheduled_sends_enforce_integrity ON public.scheduled_sends;
CREATE TRIGGER scheduled_sends_enforce_integrity
  BEFORE INSERT OR UPDATE OF workspace_id, inbox_id, payload, payload_encrypted
  ON public.scheduled_sends
  FOR EACH ROW
  EXECUTE FUNCTION public.scheduled_sends_enforce_integrity();

-- What a reviewer was shown (supabase/migrations/20261016160600). Bumped by the
-- trigger on every payload/summary/send_at change; approving requires the
-- revision the reviewer rendered.
ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
ALTER TABLE public.send_approvals DROP CONSTRAINT IF EXISTS send_approvals_revision_check;
ALTER TABLE public.send_approvals ADD CONSTRAINT send_approvals_revision_check CHECK (revision >= 1);
CREATE OR REPLACE FUNCTION public.send_approvals_bump_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.payload IS DISTINCT FROM OLD.payload
     OR NEW.summary IS DISTINCT FROM OLD.summary
     OR NEW.send_at IS DISTINCT FROM OLD.send_at
     OR NEW.operation IS DISTINCT FROM OLD.operation
     OR NEW.inbox_id IS DISTINCT FROM OLD.inbox_id THEN
    NEW.revision := OLD.revision + 1;
  ELSE
    NEW.revision := OLD.revision;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS send_approvals_bump_revision ON public.send_approvals;
CREATE TRIGGER send_approvals_bump_revision
  BEFORE UPDATE ON public.send_approvals
  FOR EACH ROW
  EXECUTE FUNCTION public.send_approvals_bump_revision();

CREATE TABLE IF NOT EXISTS public.outbound_idempotency (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    api_key_id uuid NOT NULL,
    operation text NOT NULL,
    key_digest text NOT NULL,
    request_digest text NOT NULL,
    status text DEFAULT 'processing'::text NOT NULL,
    completed_at timestamp with time zone,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    approval_id uuid,
    result_snapshot jsonb,
    CONSTRAINT outbound_idempotency_operation_check CHECK ((operation = ANY (ARRAY['email_send'::text, 'email_reply'::text, 'email_forward'::text, 'draft_send'::text, 'schedule_create'::text, 'email_move'::text, 'email_copy'::text, 'email_move_batch'::text, 'email_copy_batch'::text, 'email_delete'::text, 'email_delete_batch'::text, 'email_flag'::text, 'email_archive'::text, 'email_search_and_move'::text, 'email_search_and_delete'::text, 'draft_create'::text, 'draft_reply'::text, 'draft_update'::text, 'draft_delete'::text]))),
    CONSTRAINT outbound_idempotency_status_check CHECK ((status = ANY (ARRAY['processing'::text, 'pending_approval'::text, 'succeeded'::text, 'failed'::text, 'unknown'::text]))),
    CONSTRAINT outbound_idempotency_api_key_id_operation_key_digest_key UNIQUE (api_key_id, operation, key_digest),
    CONSTRAINT outbound_idempotency_pkey PRIMARY KEY (id),
    CONSTRAINT outbound_idempotency_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE CASCADE,
    CONSTRAINT outbound_idempotency_approval_id_fkey FOREIGN KEY (approval_id) REFERENCES public.send_approvals(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS outbound_idempotency_approval_id_idx ON public.outbound_idempotency (approval_id) WHERE (approval_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS outbound_idempotency_expires_at_idx ON public.outbound_idempotency (expires_at);

CREATE TABLE IF NOT EXISTS public.draft_lineage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    inbox_id uuid NOT NULL,
    line_id uuid NOT NULL,
    draft_id text NOT NULL,
    revision integer NOT NULL,
    written_by text NOT NULL,
    written_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    closed_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT draft_lineage_closed_reason_check CHECK (((closed_reason IS NULL) OR (closed_reason = ANY (ARRAY['sent'::text, 'sent_kept'::text, 'deleted'::text])))),
    CONSTRAINT draft_lineage_closed_together CHECK (((closed_at IS NULL) = (closed_reason IS NULL))),
    CONSTRAINT draft_lineage_draft_id_check CHECK (((char_length(draft_id) >= 1) AND (char_length(draft_id) <= 1024))),
    CONSTRAINT draft_lineage_revision_check CHECK ((revision >= 1)),
    CONSTRAINT draft_lineage_written_by_check CHECK ((written_by = ANY (ARRAY['agent'::text, 'user'::text]))),
    CONSTRAINT draft_lineage_inbox_draft_key UNIQUE (inbox_id, draft_id),
    CONSTRAINT draft_lineage_line_revision_key UNIQUE (inbox_id, line_id, revision),
    CONSTRAINT draft_lineage_pkey PRIMARY KEY (id),
    CONSTRAINT draft_lineage_inbox_id_fkey FOREIGN KEY (inbox_id) REFERENCES public.inboxes(id) ON DELETE CASCADE,
    CONSTRAINT draft_lineage_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS draft_lineage_workspace_idx ON public.draft_lineage (workspace_id);

-- Draft card activity (hosted migration 20261015220000). Saves and sends made
-- through the draft editor, for the next draft result on the same API key. No
-- mail content.
CREATE TABLE IF NOT EXISTS public.draft_card_activity (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    inbox_id uuid NOT NULL,
    api_key_id uuid NOT NULL,
    draft_id text NOT NULL,
    line_id uuid,
    action text NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    revision integer,
    fields text[] DEFAULT '{}'::text[] NOT NULL,
    to_count smallint,
    cc_count smallint,
    bcc_count smallint,
    reported_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT draft_card_activity_action_check CHECK ((action = ANY (ARRAY['saved'::text, 'sent'::text, 'deleted'::text]))),
    CONSTRAINT draft_card_activity_draft_id_check CHECK (((char_length(draft_id) >= 1) AND (char_length(draft_id) <= 1024))),
    CONSTRAINT draft_card_activity_fields_check CHECK ((fields <@ ARRAY['to'::text, 'cc'::text, 'bcc'::text, 'subject'::text, 'body'::text])),
    CONSTRAINT draft_card_activity_revision_check CHECK (((revision IS NULL) OR (revision >= 0))),
    CONSTRAINT draft_card_activity_to_count_check CHECK (((to_count IS NULL) OR (to_count >= 0))),
    CONSTRAINT draft_card_activity_cc_count_check CHECK (((cc_count IS NULL) OR (cc_count >= 0))),
    CONSTRAINT draft_card_activity_bcc_count_check CHECK (((bcc_count IS NULL) OR (bcc_count >= 0))),
    CONSTRAINT draft_card_activity_pkey PRIMARY KEY (id),
    CONSTRAINT draft_card_activity_inbox_id_fkey FOREIGN KEY (inbox_id) REFERENCES public.inboxes(id) ON DELETE CASCADE,
    CONSTRAINT draft_card_activity_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE CASCADE,
    CONSTRAINT draft_card_activity_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS draft_card_activity_unreported_idx ON public.draft_card_activity (api_key_id, inbox_id, occurred_at) WHERE reported_at IS NULL;
CREATE INDEX IF NOT EXISTS draft_card_activity_occurred_idx ON public.draft_card_activity (occurred_at);
CREATE INDEX IF NOT EXISTS draft_card_activity_workspace_idx ON public.draft_card_activity (workspace_id);

-- Draft events (hosted migration 20261027120000): drafted / saved / sent /
-- deleted / hidden, with via_card, for the hosted growth board. Ids only.
CREATE TABLE IF NOT EXISTS public.draft_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    inbox_id uuid,
    api_key_id uuid,
    line_id uuid,
    event text NOT NULL,
    via_card boolean DEFAULT false NOT NULL,
    card_offered boolean,
    source text DEFAULT 'live'::text NOT NULL,
    CONSTRAINT draft_events_event_check CHECK ((event = ANY (ARRAY['drafted'::text, 'saved'::text, 'sent'::text, 'deleted'::text, 'hidden'::text]))),
    CONSTRAINT draft_events_source_check CHECK ((source = ANY (ARRAY['live'::text, 'backfill'::text]))),
    CONSTRAINT draft_events_pkey PRIMARY KEY (id),
    CONSTRAINT draft_events_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE,
    CONSTRAINT draft_events_inbox_id_fkey FOREIGN KEY (inbox_id) REFERENCES public.inboxes(id) ON DELETE SET NULL,
    CONSTRAINT draft_events_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS draft_events_occurred_idx ON public.draft_events (occurred_at);
CREATE INDEX IF NOT EXISTS draft_events_workspace_idx ON public.draft_events (workspace_id, occurred_at);

-- Mail relay registry (hosted migration 20261015180000). Read and written only
-- when the server has a relay configured (SMTP_RELAY_URL), which a self-hosted
-- install normally does not; created so the calls are valid if one is added.
CREATE TABLE IF NOT EXISTS public.mail_relay_hosts (
  host text NOT NULL,
  protocol text NOT NULL CHECK (protocol IN ('imap', 'smtp')),
  source text NOT NULL DEFAULT 'auto' CHECK (source IN ('auto', 'manual')),
  reason text,
  learned_by text CHECK (learned_by IS NULL OR learned_by IN ('web', 'edge')),
  first_learned_at timestamptz NOT NULL DEFAULT now(),
  last_learned_at timestamptz NOT NULL DEFAULT now(),
  times_learned integer NOT NULL DEFAULT 1,
  PRIMARY KEY (host, protocol),
  CONSTRAINT mail_relay_hosts_host_shape CHECK (host ~ '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$')
);

CREATE TABLE IF NOT EXISTS public.mail_relay_stats (
  hour timestamptz NOT NULL,
  runtime text NOT NULL CHECK (runtime IN ('web', 'edge')),
  protocol text NOT NULL CHECK (protocol IN ('imap', 'smtp')),
  host text NOT NULL,
  route text NOT NULL CHECK (route IN ('listed', 'learned', 'fallback')),
  outcome text NOT NULL CHECK (outcome IN ('ok', 'relay_down', 'host_refused')),
  count integer NOT NULL DEFAULT 0,
  total_ms bigint NOT NULL DEFAULT 0,
  last_detail text,
  last_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hour, runtime, protocol, host, route, outcome)
);

CREATE TABLE IF NOT EXISTS public.mail_relay_candidates (
  host text NOT NULL,
  protocol text NOT NULL CHECK (protocol IN ('imap', 'smtp')),
  rescues integer NOT NULL DEFAULT 1,
  first_rescue_at timestamptz NOT NULL DEFAULT now(),
  last_rescue_at timestamptz NOT NULL DEFAULT now(),
  last_reason text,
  last_runtime text CHECK (last_runtime IS NULL OR last_runtime IN ('web', 'edge')),
  direct_successes integer NOT NULL DEFAULT 0,
  refused boolean NOT NULL DEFAULT false,
  PRIMARY KEY (host, protocol)
);

CREATE TABLE IF NOT EXISTS public.bulk_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    inbox_id uuid NOT NULL,
    api_key_id uuid,
    operation text NOT NULL,
    action text NOT NULL,
    scope jsonb NOT NULL,
    scope_encrypted boolean DEFAULT true NOT NULL,
    match_count integer NOT NULL,
    scope_kind text NOT NULL,
    permanent boolean DEFAULT false NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    cancelled_at timestamp with time zone,
    cancelled_by_api_key_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    executed_at timestamp with time zone,
    executed_by_api_key_id uuid,
    affected_count integer,
    error_code text,
    CONSTRAINT bulk_plans_action_check CHECK ((action = ANY (ARRAY['delete_batch'::text, 'search_and_delete'::text, 'move_batch'::text, 'search_and_move'::text]))),
    CONSTRAINT bulk_plans_affected_count_check CHECK (((affected_count IS NULL) OR (affected_count >= 0))),
    CONSTRAINT bulk_plans_match_count_check CHECK ((match_count >= 0)),
    CONSTRAINT bulk_plans_operation_check CHECK ((operation = ANY (ARRAY['email_delete'::text, 'email_organize'::text]))),
    CONSTRAINT bulk_plans_scope_kind_check CHECK ((scope_kind = ANY (ARRAY['explicit_ids'::text, 'search'::text, 'undo'::text]))),
    CONSTRAINT bulk_plans_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'executing'::text, 'executed'::text, 'cancelled'::text, 'expired'::text, 'failed'::text]))),
    CONSTRAINT bulk_plans_pkey PRIMARY KEY (id),
    CONSTRAINT bulk_plans_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL,
    CONSTRAINT bulk_plans_cancelled_by_api_key_id_fkey FOREIGN KEY (cancelled_by_api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL,
    CONSTRAINT bulk_plans_executed_by_api_key_id_fkey FOREIGN KEY (executed_by_api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL,
    CONSTRAINT bulk_plans_inbox_id_fkey FOREIGN KEY (inbox_id) REFERENCES public.inboxes(id) ON DELETE CASCADE,
    CONSTRAINT bulk_plans_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS bulk_plans_pending_expiry_idx ON public.bulk_plans (expires_at) WHERE (status = 'pending'::text);
CREATE INDEX IF NOT EXISTS bulk_plans_workspace_created_idx ON public.bulk_plans (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.bulk_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    api_key_id uuid,
    inbox_id uuid NOT NULL,
    operation text NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    total integer NOT NULL,
    processed integer DEFAULT 0 NOT NULL,
    succeeded integer DEFAULT 0 NOT NULL,
    failed integer DEFAULT 0 NOT NULL,
    cancel_requested_at timestamp with time zone,
    completed_at timestamp with time zone,
    error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bulk_runs_counts_valid CHECK (((processed = (succeeded + failed)) AND (processed <= total))),
    CONSTRAINT bulk_runs_failed_check CHECK ((failed >= 0)),
    CONSTRAINT bulk_runs_operation_check CHECK ((operation = ANY (ARRAY['move_batch'::text, 'flag'::text, 'search_and_move'::text]))),
    CONSTRAINT bulk_runs_processed_check CHECK ((processed >= 0)),
    CONSTRAINT bulk_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'cancelling'::text, 'completed'::text, 'completed_with_errors'::text, 'cancelled_partial'::text, 'failed'::text]))),
    CONSTRAINT bulk_runs_succeeded_check CHECK ((succeeded >= 0)),
    CONSTRAINT bulk_runs_total_check CHECK ((total >= 0)),
    CONSTRAINT bulk_runs_pkey PRIMARY KEY (id),
    CONSTRAINT bulk_runs_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL,
    CONSTRAINT bulk_runs_inbox_id_fkey FOREIGN KEY (inbox_id) REFERENCES public.inboxes(id) ON DELETE CASCADE,
    CONSTRAINT bulk_runs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS bulk_runs_running_inbox_idx ON public.bulk_runs (inbox_id, created_at DESC) WHERE (status = ANY (ARRAY['running'::text, 'cancelling'::text]));
CREATE INDEX IF NOT EXISTS bulk_runs_workspace_created_idx ON public.bulk_runs (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.triage_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    inbox_id uuid NOT NULL,
    api_key_id uuid NOT NULL,
    created_by uuid,
    name text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    filter jsonb NOT NULL,
    action jsonb NOT NULL,
    interval_minutes integer NOT NULL,
    max_messages_per_run integer DEFAULT 25 NOT NULL,
    next_run_at timestamp with time zone,
    last_run_at timestamp with time zone,
    running_since timestamp with time zone,
    consecutive_failures integer DEFAULT 0 NOT NULL,
    disabled_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    paused_reason text,
    paused_until timestamp with time zone,
    include_past_mail boolean DEFAULT false NOT NULL,
    active_from timestamp with time zone,
    deep_scan_floor timestamp with time zone,
    scan_drained_at timestamp with time zone,
    CONSTRAINT triage_rules_paused_reason_check CHECK (((paused_reason IS NULL) OR (paused_reason = ANY (ARRAY['plan_limit'::text, 'inbox_parked'::text])))),
    CONSTRAINT triage_rules_interval_minutes_check CHECK ((interval_minutes = ANY (ARRAY[15, 30, 60, 180, 360, 720, 1440]))),
    CONSTRAINT triage_rules_interval_required_check CHECK ((interval_minutes IS NOT NULL)),
    CONSTRAINT triage_rules_max_messages_check CHECK (((max_messages_per_run >= 1) AND (max_messages_per_run <= 200))),
    CONSTRAINT triage_rules_name_length_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 80))),
    CONSTRAINT triage_rules_pkey PRIMARY KEY (id),
    CONSTRAINT triage_rules_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE CASCADE,
    CONSTRAINT triage_rules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT triage_rules_inbox_id_fkey FOREIGN KEY (inbox_id) REFERENCES public.inboxes(id) ON DELETE CASCADE,
    CONSTRAINT triage_rules_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS triage_rules_due_idx ON public.triage_rules (next_run_at) WHERE (enabled AND (deleted_at IS NULL) AND (running_since IS NULL));
CREATE INDEX IF NOT EXISTS triage_rules_workspace_idx ON public.triage_rules (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS triage_rules_running_idx
  ON public.triage_rules (inbox_id)
  WHERE running_since IS NOT NULL;

CREATE INDEX IF NOT EXISTS triage_rules_failing_idx
  ON public.triage_rules (inbox_id, last_run_at)
  WHERE consecutive_failures > 0;

-- The dispatcher's claim (hosted: 20261224100000_triage_claim_dead_and_failing_runs.sql).
CREATE OR REPLACE FUNCTION public.claim_due_triage_rule(
  p_prefer_inbox uuid DEFAULT NULL,
  p_max_per_host integer DEFAULT 4
)
RETURNS SETOF public.triage_rules
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('claim_due_triage_rule', 0));

  -- A separate statement, so its snapshot is taken after the lock is held and
  -- includes the claim that was just released.
  WITH running AS (
    -- Any lease, stale or not, keeps its own mailbox shut: one the sweep has
    -- not released yet may still belong to a run with a live connection.
    SELECT b.inbox_id, b.running_since, lower(coalesce(bi.imap_host, bi.provider)) AS host
      FROM public.triage_rules b
      LEFT JOIN public.inboxes bi ON bi.id = b.inbox_id
     WHERE b.running_since IS NOT NULL
  ), full_hosts AS (
    SELECT host FROM running
     WHERE host IS NOT NULL
       -- Runs stop by 40 s. An older lease is almost always a killed worker's,
       -- and must not keep the host's other mailboxes waiting.
       AND running_since > now() - interval '2 minutes'
     GROUP BY host
    HAVING count(*) >= p_max_per_host
  )
  SELECT r.id
    INTO v_id
    FROM public.triage_rules r
    LEFT JOIN public.inboxes i ON i.id = r.inbox_id
   -- The predicate of dispatch_triage_rules(). Keep them in step.
   WHERE r.enabled
     AND r.deleted_at IS NULL
     AND r.running_since IS NULL
     AND r.next_run_at IS NOT NULL
     AND r.next_run_at <= now()
     AND (r.paused_until IS NULL OR r.paused_until <= now())
     AND NOT EXISTS (SELECT 1 FROM running x WHERE x.inbox_id = r.inbox_id)
     -- A mailbox that could not be searched rests for five minutes. While a
     -- server refuses a login each try holds a host slot for about 21 s. The
     -- run is checked because the counter outlives the failure: a rule whose
     -- folder is missing keeps it through its empty runs.
     AND NOT EXISTS (
           SELECT 1
             FROM public.triage_rules f
             JOIN public.triage_runs t ON t.rule_id = f.id
            WHERE f.inbox_id = r.inbox_id
              AND f.consecutive_failures > 0
              AND f.last_run_at > now() - interval '5 minutes'
              AND t.started_at > now() - interval '10 minutes'
              AND t.completed_at > now() - interval '5 minutes'
              AND t.status = 'failed'
              AND t.error_code IN ('search_failed', 'folder_unresolved'))
     AND NOT EXISTS (
           SELECT 1 FROM full_hosts h
            WHERE h.host = lower(coalesce(i.imap_host, i.provider)))
   ORDER BY (r.inbox_id = p_prefer_inbox) IS TRUE DESC, r.next_run_at
   LIMIT 1
     FOR UPDATE OF r SKIP LOCKED;

  IF v_id IS NULL THEN
    RETURN;
  END IF;

  -- The claim is also where a lifted pause is cleared: the predicate above
  -- proved paused_until has passed, so the resume needs no other write.
  RETURN QUERY
    UPDATE public.triage_rules
       SET running_since = clock_timestamp(), paused_reason = NULL, paused_until = NULL
     WHERE id = v_id
    RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_triage_rule(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_triage_rule(uuid, integer) TO service_role;

CREATE TABLE IF NOT EXISTS public.triage_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rule_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    status text NOT NULL,
    trigger text DEFAULT 'schedule'::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    duration_ms integer,
    matched integer DEFAULT 0 NOT NULL,
    processed integer DEFAULT 0 NOT NULL,
    succeeded integer DEFAULT 0 NOT NULL,
    failed integer DEFAULT 0 NOT NULL,
    skipped integer DEFAULT 0 NOT NULL,
    error_code text,
    error_detail text,
    queued integer DEFAULT 0 NOT NULL,
    CONSTRAINT triage_runs_completed_at_check CHECK (((status = 'running'::text) = (completed_at IS NULL))),
    CONSTRAINT triage_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'completed'::text, 'completed_with_errors'::text, 'failed'::text, 'skipped'::text]))),
    CONSTRAINT triage_runs_trigger_check CHECK ((trigger = ANY (ARRAY['schedule'::text, 'manual'::text]))),
    CONSTRAINT triage_runs_pkey PRIMARY KEY (id),
    CONSTRAINT triage_runs_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.triage_rules(id) ON DELETE CASCADE,
    CONSTRAINT triage_runs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS triage_runs_rule_idx ON public.triage_runs (rule_id, started_at DESC);

-- When a rule starts, and when the dedupe ledger's coverage resets. See
-- supabase/migrations/20261031210000_triage_engine_start_and_ledger.sql. The
-- ledger has no age-based delete: it lasts as long as the rule.
CREATE OR REPLACE FUNCTION public.triage_rules_set_start()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.active_from := CASE WHEN NEW.enabled THEN now() ELSE NULL END;
    NEW.scan_drained_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.active_from IS NULL AND NEW.enabled AND (
       NOT OLD.enabled
       OR (OLD.include_past_mail AND NOT NEW.include_past_mail)
     ) THEN
    NEW.active_from := now();
  END IF;
  IF NEW.filter IS DISTINCT FROM OLD.filter
     OR NEW.inbox_id IS DISTINCT FROM OLD.inbox_id
     OR NEW.include_past_mail IS DISTINCT FROM OLD.include_past_mail THEN
    NEW.scan_drained_at := NULL;
  END IF;
  IF NEW.include_past_mail AND NOT OLD.include_past_mail THEN
    NEW.deep_scan_floor := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS triage_rules_set_start ON public.triage_rules;
CREATE TRIGGER triage_rules_set_start
  BEFORE INSERT OR UPDATE ON public.triage_rules
  FOR EACH ROW EXECUTE FUNCTION public.triage_rules_set_start();

CREATE TABLE IF NOT EXISTS public.triage_run_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    message_digest text NOT NULL,
    subject_redacted text,
    sender_redacted text,
    outcome text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    undo_state jsonb,
    undone_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT triage_run_items_outcome_check CHECK ((outcome = ANY (ARRAY['applied'::text, 'queued_for_approval'::text, 'failed'::text, 'skipped_duplicate'::text, 'skipped_loop'::text]))),
    CONSTRAINT triage_run_items_pkey PRIMARY KEY (id),
    CONSTRAINT triage_run_items_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.triage_rules(id) ON DELETE CASCADE,
    CONSTRAINT triage_run_items_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.triage_runs(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS triage_run_items_run_idx ON public.triage_run_items (run_id, created_at);

-- The rule that queued a held forward (hosted migration 20261031150000). Added
-- here because send_approvals is created before triage_rules.
ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS triage_rule_id uuid REFERENCES public.triage_rules(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS triage_rule_name text;
CREATE INDEX IF NOT EXISTS send_approvals_triage_rule_idx ON public.send_approvals (triage_rule_id, status, created_at DESC) WHERE (triage_rule_id IS NOT NULL);
-- "Forward again" on an expired rule forward (hosted migration 20261031170000).
ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS reforward_of uuid REFERENCES public.send_approvals(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS send_approvals_reforward_of_key ON public.send_approvals (reforward_of) WHERE (reforward_of IS NOT NULL);

CREATE TABLE IF NOT EXISTS public.triage_seen_messages (
    rule_id uuid NOT NULL,
    message_digest text NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT triage_seen_messages_pkey PRIMARY KEY (rule_id, message_digest),
    CONSTRAINT triage_seen_messages_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.triage_rules(id) ON DELETE CASCADE
);

-- Send As addresses for IMAP inboxes (hosted: 20261018120000). The server only
-- reads rows with verified_at set. Self-host has no dashboard to verify one, so
-- an operator inserts the row by hand with verified_at = now(), and only for an
-- address the inbox's SMTP login is allowed to send from.
CREATE TABLE IF NOT EXISTS public.inbox_sender_aliases (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inbox_id         uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  workspace_id     uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  email_address    text NOT NULL,
  display_name     text,
  verified_at      timestamptz,
  code_hash        text,
  code_expires_at  timestamptz,
  code_attempts    integer NOT NULL DEFAULT 0,
  code_sent_at     timestamptz,
  created_by       uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS inbox_sender_aliases_inbox_address_key
  ON public.inbox_sender_aliases (inbox_id, lower(email_address));

-- Subscription cleanup (20261024210000). senders and progress are ciphertext.
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id         uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  inbox_id             uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  api_key_id           uuid REFERENCES public.api_keys(id) ON DELETE SET NULL,
  senders              jsonb NOT NULL,
  senders_encrypted    boolean NOT NULL DEFAULT true,
  sender_count         integer NOT NULL CHECK (sender_count >= 0),
  summary              jsonb NOT NULL DEFAULT '{}'::jsonb,
  window_days          integer NOT NULL CHECK (window_days BETWEEN 1 AND 365),
  scanned              integer NOT NULL DEFAULT 0 CHECK (scanned >= 0),
  truncated            boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  expires_at           timestamptz NOT NULL,
  used_at              timestamptz,
  used_by_api_key_id   uuid REFERENCES public.api_keys(id) ON DELETE SET NULL,
  progress             jsonb,
  backlog_action       text CHECK (backlog_action IS NULL OR backlog_action IN ('archive', 'keep')),
  backlog_moved        integer NOT NULL DEFAULT 0 CHECK (backlog_moved >= 0),
  backlog_remaining    integer NOT NULL DEFAULT 0 CHECK (backlog_remaining >= 0),
  backlog_leased_until timestamptz
);
CREATE INDEX IF NOT EXISTS subscription_plans_workspace_created_idx
  ON public.subscription_plans (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.unsubscribe_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  inbox_id         uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  plan_id          uuid REFERENCES public.subscription_plans(id) ON DELETE SET NULL,
  api_key_id       uuid REFERENCES public.api_keys(id) ON DELETE SET NULL,
  sender_key       text NOT NULL,
  sender_domain    text,
  display_name     text,
  from_address     text,
  method           text NOT NULL CHECK (method IN ('one_click', 'mailto', 'link', 'none')),
  status           text NOT NULL CHECK (status IN ('pending', 'requested', 'failed', 'draft_ready', 'needs_user', 'filtered', 'skipped_unsafe', 'stopped', 'still_sending')),
  http_status      integer,
  error            text,
  url_host         text,
  draft_id         text,
  idempotency_key  text NOT NULL UNIQUE,
  requested_at     timestamptz,
  check_after      timestamptz,
  checked_at       timestamptz,
  check_leased_at  timestamptz,
  check_attempts   integer NOT NULL DEFAULT 0,
  claimed_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS unsubscribe_requests_follow_up_idx
  ON public.unsubscribe_requests (check_after)
  WHERE checked_at IS NULL AND check_after IS NOT NULL;


CREATE OR REPLACE TRIGGER billing_email_sends_updated_at
  BEFORE UPDATE ON public.billing_email_sends
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER bulk_runs_updated_at
  BEFORE UPDATE ON public.bulk_runs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER triage_rules_updated_at
  BEFORE UPDATE ON public.triage_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER user_billing_updated_at
  BEFORE UPDATE ON public.user_billing
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER user_usage_entitlements_updated_at
  BEFORE UPDATE ON public.user_usage_entitlements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================
-- RPCs the server calls. Bodies match the hosted functions; only
-- emit_system_event differs (see its comment).
-- ============================================================

-- Pro feature gate inputs (hosted: 20261024235100_pro_features_gate.sql).
CREATE OR REPLACE FUNCTION public.workspace_pro_features(p_workspace_id uuid) RETURNS TABLE(plan text, comped_scale boolean, rollout_enabled boolean, public_launch boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT
    CASE WHEN e.kind = 'comped_scale'
      AND (e.expires_at IS NULL OR e.expires_at > now()) THEN 'pro'
      ELSE w.plan
    END AS plan,
    COALESCE(e.kind = 'comped_scale' AND (e.expires_at IS NULL OR e.expires_at > now()), false) AS comped_scale,
    w.pro_features_enabled AS rollout_enabled,
    COALESCE(
      (SELECT s.enabled FROM public.pricing_switches s WHERE s.key = 'pro_features_public'),
      false
    ) AS public_launch
  FROM public.workspaces w
  LEFT JOIN public.user_usage_entitlements e ON e.user_id = w.owner_id
  WHERE w.id = p_workspace_id
    AND w.deleted_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.workspace_action_allowance(p_workspace_id uuid) RETURNS TABLE(plan text, owner_id uuid, exempt boolean, exempt_reason text, cap integer, period_start timestamp with time zone, period_end timestamp with time zone, grace_ends_at timestamp with time zone, in_grace boolean, used integer, remaining integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  -- THE two product constants. apps/web/src/lib/stripe/plans.ts mirrors them
  -- as FREE_ACTION_ALLOWANCE / FREE_ACTION_GRACE_DAYS for copy only; the
  -- number a customer reads on /pricing must be the number that blocks them,
  -- and that number is this one.
  c_free_cap        constant integer  := 150;
  c_grace           constant interval := interval '3 days';
  -- Silent abuse ceilings for paid plans. NOT a pricing lever; mirrors
  -- SHADOW_ACTION_CAPS in supabase/functions/mcp-server/index.ts and
  -- maxMonthlyToolCalls in plans.ts. Never named in customer-facing copy.
  c_cap_personal    constant integer  := 100000;
  c_cap_solo        constant integer  := 100000;
  c_cap_pro         constant integer  := 500000;
  c_cap_other       constant integer  := 5000;
  c_meter_version   constant integer  := 1;

  v_plan            text;
  v_owner_id        uuid;
  v_created_at      timestamptz;
  v_early_member    boolean;
  v_exempt          boolean := false;
  v_exempt_reason   text;
  v_cap             integer;
  v_now             timestamptz := now();
  v_month_start     timestamptz;
  v_month_end       timestamptz;
  v_period_start    timestamptz;
  v_period_end      timestamptz;
  v_grace_ends_at   timestamptz;
  v_in_grace        boolean := false;
  v_used            integer := 0;
  v_remaining       integer;
  v_ub_start        timestamptz;
  v_ub_end          timestamptz;
  v_paused_from     timestamptz;
BEGIN
  -- (a) The workspace. deleted_at is irrelevant: a soft-deleted workspace
  -- cannot make tool calls, and if it is restored its allowance must not have
  -- silently changed meanwhile.
  SELECT w.plan, w.owner_id, w.created_at, w.free_action_cap_exempt
    INTO v_plan, v_owner_id, v_created_at, v_early_member
  FROM public.workspaces w
  WHERE w.id = p_workspace_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- The UTC calendar month containing now(), as timestamptz at 00:00 UTC on
  -- the 1st. now() AT TIME ZONE 'UTC' is a plain timestamp in UTC wall-clock;
  -- date_trunc gives the 1st at midnight; the second AT TIME ZONE 'UTC' reads
  -- that wall-clock back as a UTC instant. This is the same month the edge
  -- function's calendarMonthUsageWindow() computes with Date.UTC.
  v_month_start := date_trunc('month', v_now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_month_end   := v_month_start + interval '1 month';

  -- (b) Exemptions, in precedence order.
  IF v_early_member THEN
    v_exempt := true;
    v_exempt_reason := 'early_member';
  ELSIF EXISTS (
    SELECT 1 FROM public.user_usage_entitlements e
    WHERE e.user_id = v_owner_id
      AND e.kind = 'comped_scale'
      AND (e.expires_at IS NULL OR e.expires_at > v_now)
  ) THEN
    v_exempt := true;
    v_exempt_reason := 'comped';
  ELSIF EXISTS (
    SELECT 1 FROM public.workspace_usage_exemptions x
    WHERE x.workspace_id = p_workspace_id
      AND x.revoked_at IS NULL
      AND (x.expires_at IS NULL OR x.expires_at > v_now)
  ) THEN
    v_exempt := true;
    v_exempt_reason := 'exemption';
  END IF;

  IF v_exempt THEN
    -- Nothing to run out of. The month is reported so a dashboard can still
    -- say "42 actions this month" next to the exempt badge.
    v_cap := NULL;
    v_period_start := v_month_start;
    v_period_end := v_month_end;
    v_grace_ends_at := NULL;
    v_in_grace := false;

  ELSIF v_plan IS DISTINCT FROM 'free' THEN
    -- (c) Paid: Stripe's stored cycle when it is live, else the calendar
    -- month. Same rule as growth_inventory_rpcs and the edge function's
    -- resolveUsageBillingWindow.
    SELECT ub.current_period_start, ub.current_period_end
      INTO v_ub_start, v_ub_end
    FROM public.user_billing ub
    WHERE ub.user_id = v_owner_id
    LIMIT 1;
    IF v_ub_start IS NOT NULL AND v_ub_end IS NOT NULL
       AND v_ub_start <= v_now AND v_now < v_ub_end THEN
      v_period_start := v_ub_start;
      v_period_end := v_ub_end;
    ELSE
      v_period_start := v_month_start;
      v_period_end := v_month_end;
    END IF;
    v_cap := CASE v_plan
      WHEN 'personal' THEN c_cap_personal
      WHEN 'solo'     THEN c_cap_solo
      WHEN 'pro'      THEN c_cap_pro
      ELSE c_cap_other
    END;
    v_grace_ends_at := NULL;
    v_in_grace := false;

  ELSE
    -- (d) Free, created after launch. The first 7 days are not counted, so
    -- the counting window opens at the LATER of the month start and the end
    -- of grace, and never after the month ends. A workspace created on the
    -- 28th is in grace until the 5th of next month: this month's window is
    -- empty (period_start = period_end, used = 0), next month's starts on
    -- the 5th.
    v_grace_ends_at := v_created_at + c_grace;
    v_in_grace := v_now < v_grace_ends_at;
    v_period_end := v_month_end;
    -- A paused subscriber's window opens no earlier than paused_from
    -- (20261024233000). Always NULL on a self-host stack.
    SELECT ub.paused_from INTO v_paused_from
    FROM public.user_billing ub
    WHERE ub.user_id = v_owner_id AND ub.paused_from <= v_now
    LIMIT 1;
    v_period_start := LEAST(GREATEST(v_month_start, v_grace_ends_at, v_paused_from), v_month_end);
    v_cap := c_free_cap;
  END IF;

  -- (e) The meter. An empty window (Free, still in grace past month end)
  -- counts nothing; the half-open range would return 0 anyway, this just
  -- makes the intent visible.
  IF v_period_start < v_period_end THEN
    SELECT count(*)::integer INTO v_used
    FROM public.action_usage au
    WHERE au.workspace_id = p_workspace_id
      AND au.billable
      AND au.meter_version = c_meter_version
      AND au.occurred_at >= v_period_start
      AND au.occurred_at <  v_period_end;
  ELSE
    v_used := 0;
  END IF;

  v_remaining := CASE WHEN v_cap IS NULL THEN NULL
                      ELSE GREATEST(v_cap - v_used, 0) END;

  RETURN QUERY SELECT
    v_plan, v_owner_id, v_exempt, v_exempt_reason, v_cap,
    v_period_start, v_period_end, v_grace_ends_at, v_in_grace,
    v_used, v_remaining;
END;
$$;

-- tools/call pre-handler reads in one round trip (migration 20261020100000).
CREATE OR REPLACE FUNCTION public.mcp_tools_call_preflight(
  p_key_hash text,
  p_key_window_starts timestamptz[],
  p_workspace_window_start timestamptz,
  p_include_allowance boolean
)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_key           jsonb;
  v_key_id        uuid;
  v_workspace_id  uuid;
  v_workspace     jsonb;
  v_owner_id      uuid;
  v_entitlement   jsonb;
  v_allowance     jsonb;
  v_key_counts    jsonb;
  v_ws_count      bigint;
BEGIN
  -- (a) The key. key_hash is UNIQUE, so at most one row.
  SELECT jsonb_build_object(
           'id', k.id,
           'workspace_id', k.workspace_id,
           'created_by', k.created_by,
           'name', k.name,
           'key_prefix', k.key_prefix,
           'key_hash', k.key_hash,
           'scopes', k.scopes,
           'inbox_ids', k.inbox_ids,
           'expires_at', k.expires_at,
           'last_used_at', k.last_used_at,
           'deleted_at', k.deleted_at,
           'created_at', k.created_at,
           'card_build_notified', k.card_build_notified
         ),
         k.id,
         k.workspace_id
    INTO v_key, v_key_id, v_workspace_id
  FROM public.api_keys k
  WHERE k.key_hash = p_key_hash
    AND k.deleted_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at > now());

  IF v_key IS NULL THEN
    RETURN jsonb_build_object('key', NULL);
  END IF;

  -- (b) Per-key activity_log counts, one per window start, in the caller's
  -- order. Same filter as checkRateLimit's HEAD count=exact queries.
  SELECT COALESCE(jsonb_agg(c.n ORDER BY c.ord), '[]'::jsonb)
    INTO v_key_counts
  FROM (
    SELECT t.ord,
           (SELECT count(*) FROM public.activity_log a
             WHERE a.api_key_id = v_key_id AND a.created_at >= t.s AND (t.s >= p_workspace_window_start OR a.status <> 'rate_limited')) AS n
    FROM unnest(p_key_window_starts) WITH ORDINALITY AS t(s, ord)
  ) c;

  -- (c) The workspace row checkPlanQuota reads, with the two activation
  -- markers markFirstProductUse rides on.
  SELECT jsonb_build_object(
           'plan', w.plan,
           'grandfathered', w.grandfathered,
           'owner_id', w.owner_id,
           'analytics_first_tool_used_at', w.analytics_first_tool_used_at,
           'onboarding_value_activated_at', w.onboarding_value_activated_at
         ),
         w.owner_id
    INTO v_workspace, v_owner_id
  FROM public.workspaces w
  WHERE w.id = v_workspace_id;

  IF v_workspace IS NOT NULL THEN
    -- (d) The owner's entitlement (user_id is the primary key).
    SELECT jsonb_build_object('kind', e.kind, 'expires_at', e.expires_at)
      INTO v_entitlement
    FROM public.user_usage_entitlements e
    WHERE e.user_id = v_owner_id;

    -- (e) The workspace's trailing-minute count for the plan ceiling.
    SELECT count(*) INTO v_ws_count
    FROM public.activity_log a
    WHERE a.workspace_id = v_workspace_id
      AND a.created_at >= p_workspace_window_start;
  END IF;

  -- (f) The allowance row, only when the call may be metered.
  IF p_include_allowance THEN
    SELECT to_jsonb(a) INTO v_allowance
    FROM public.workspace_action_allowance(v_workspace_id) a
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'key', v_key,
    'key_counts', v_key_counts,
    'workspace', v_workspace,
    'entitlement', v_entitlement,
    'workspace_count', v_ws_count,
    'allowance', v_allowance
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.reserve_action_usage(p_workspace_id uuid, p_tool_name text, p_meter_version integer, p_cap integer, p_period_start timestamp with time zone, p_period_end timestamp with time zone) RETURNS TABLE(reservation_id uuid, allowed boolean, used_actions integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_used integer;
  v_reservation_id uuid;
BEGIN
  IF p_period_start IS NULL OR p_period_end IS NULL OR p_period_start >= p_period_end THEN
    RAISE EXCEPTION 'invalid_usage_billing_window' USING ERRCODE = '22007';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));
  DELETE FROM public.action_usage_reservations
    WHERE workspace_id = p_workspace_id AND expires_at <= now();
  SELECT count(*)::integer INTO v_used FROM (
    SELECT id FROM public.action_usage
      WHERE workspace_id = p_workspace_id AND billable = true
        AND meter_version = p_meter_version
        AND occurred_at >= p_period_start AND occurred_at < p_period_end
    UNION ALL
    SELECT id FROM public.action_usage_reservations
      WHERE workspace_id = p_workspace_id AND meter_version = p_meter_version
        AND expires_at > now()
  ) AS occupied;
  IF v_used >= p_cap THEN
    RETURN QUERY SELECT NULL::uuid, false, v_used;
    RETURN;
  END IF;
  INSERT INTO public.action_usage_reservations (workspace_id, tool_name, meter_version, expires_at)
  VALUES (p_workspace_id, p_tool_name, p_meter_version, LEAST(now() + interval '15 minutes', p_period_end))
  RETURNING id INTO v_reservation_id;
  RETURN QUERY SELECT v_reservation_id, true, v_used + 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_action_usage_reservation(p_reservation_id uuid, p_succeeded boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_reservation public.action_usage_reservations%ROWTYPE;
BEGIN
  DELETE FROM public.action_usage_reservations
    WHERE id = p_reservation_id
    RETURNING * INTO v_reservation;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_succeeded THEN
    INSERT INTO public.action_usage (workspace_id, tool_name, billable, quantity, meter_version)
    VALUES (v_reservation.workspace_id, v_reservation.tool_name, true, 1, v_reservation.meter_version);
  END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_usage_limit_event(p_workspace_id uuid, p_plan text, p_used_actions integer, p_cap integer, p_meter_version integer, p_period_start timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_funnel_rows integer;
BEGIN
  INSERT INTO public.usage_limit_events
    (workspace_id, effective_plan, used_actions, cap, meter_version)
  VALUES
    (p_workspace_id, p_plan, p_used_actions, p_cap, p_meter_version);

  -- Serialised per workspace so two concurrent rejections cannot both pass the
  -- NOT EXISTS check. Same lock key as reserve_action_usage, so a rejection and
  -- a reservation for one workspace never interleave here.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));

  INSERT INTO public.product_funnel_events (workspace_id, stage, outcome, category)
  SELECT
    p_workspace_id,
    'paywall_reached',
    'success',
    CASE WHEN p_plan IN ('personal', 'solo', 'pro') THEN p_plan ELSE 'free' END
  WHERE NOT EXISTS (
    SELECT 1 FROM public.product_funnel_events e
    WHERE e.workspace_id = p_workspace_id
      AND e.stage = 'paywall_reached'
      AND e.occurred_at >= p_period_start
  );

  -- product_funnel_events.id is a bigint identity; never RETURNING INTO a
  -- uuid here (20260819160000 is the scar).
  GET DIAGNOSTICS v_funnel_rows = ROW_COUNT;
  RETURN v_funnel_rows > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_mail_relay_use(
  p_runtime text,
  p_protocol text,
  p_host text,
  p_route text,
  p_outcome text,
  p_ms integer,
  p_detail text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
BEGIN
  INSERT INTO public.mail_relay_stats AS s
    (hour, runtime, protocol, host, route, outcome, count, total_ms, last_detail, last_at)
  VALUES (
    date_trunc('hour', now()), p_runtime, p_protocol, lower(p_host), p_route, p_outcome,
    1, GREATEST(COALESCE(p_ms, 0), 0), left(p_detail, 300), now()
  )
  ON CONFLICT (hour, runtime, protocol, host, route, outcome) DO UPDATE SET
    count = s.count + 1,
    total_ms = s.total_ms + GREATEST(COALESCE(p_ms, 0), 0),
    last_detail = COALESCE(left(EXCLUDED.last_detail, 300), s.last_detail),
    last_at = now();

  -- Self-trimming, about once in two hundred writes. Cheap: the table holds a
  -- handful of rows per relayed host per hour.
  IF random() < 0.005 THEN
    DELETE FROM public.mail_relay_stats WHERE last_at < now() - interval '120 days';
  END IF;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.learn_mail_relay_host(
  p_host text,
  p_protocol text,
  p_reason text,
  p_runtime text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  c_max_direct_successes constant integer := 5;
  c_rescues_needed constant integer := 2;
  c_min_spread constant interval := interval '5 minutes';
  c_window constant interval := interval '7 days';
  c_learned_for constant interval := interval '30 days';
  c_send_tools constant text[] := ARRAY['email_send', 'email_reply', 'email_forward', 'draft_send', 'email_compose'];

  v_host text := lower(trim(p_host));
  v_known public.mail_relay_hosts%ROWTYPE;
  v_since timestamptz := now() - c_window;
  v_calls bigint;
  v_rescued bigint;
  v_ok bigint;
  v_candidate public.mail_relay_candidates%ROWTYPE;
BEGIN
  SELECT * INTO v_known FROM public.mail_relay_hosts WHERE host = v_host AND protocol = p_protocol;

  -- Still relayed (manual, or learned and not expired): nothing to decide.
  IF FOUND AND (v_known.source = 'manual' OR v_known.last_learned_at > now() - c_learned_for) THEN
    RETURN true;
  END IF;

  -- Calls made while an earlier learning was in force went through the relay.
  IF FOUND THEN
    v_since := GREATEST(v_since, v_known.last_learned_at + c_learned_for);
  END IF;

  SELECT count(*)
    INTO v_calls
    FROM public.activity_log a
    JOIN public.inboxes i ON i.id = a.inbox_id
   WHERE a.created_at > v_since
     AND a.status = 'success'
     AND CASE
           WHEN p_protocol = 'smtp' THEN
             lower(i.smtp_host) = v_host
             AND a.tool_name = ANY (c_send_tools)
           ELSE
             lower(i.imap_host) = v_host
             AND NOT (a.tool_name = ANY (c_send_tools))
             AND a.tool_name NOT LIKE 'signature\_%'
             AND a.tool_name NOT LIKE 'schedule\_%'
             AND a.tool_name NOT LIKE 'automation\_%'
             AND a.tool_name <> 'contact_search'
         END;

  -- Unattended IMAP work: automation runs that got past the provider search.
  IF p_protocol = 'imap' THEN
    SELECT v_calls + count(*)
      INTO v_calls
      FROM public.triage_runs r
      JOIN public.triage_rules t ON t.id = r.rule_id
      JOIN public.inboxes i ON i.id = t.inbox_id
     WHERE r.started_at > v_since
       AND r.status IN ('completed', 'completed_with_errors', 'skipped')
       AND lower(i.imap_host) = v_host;
  END IF;

  -- Successes the relay carried are not evidence that the host works directly.
  SELECT COALESCE(sum(s.count), 0)
    INTO v_rescued
    FROM public.mail_relay_stats s
   WHERE s.host = v_host
     AND s.protocol = p_protocol
     AND s.route IN ('fallback', 'learned')
     AND s.outcome = 'ok'
     AND s.hour >= date_trunc('hour', v_since);

  v_ok := GREATEST(v_calls - v_rescued, 0);

  -- Rule 1: a host that works directly is never learned.
  IF v_ok >= c_max_direct_successes THEN
    INSERT INTO public.mail_relay_candidates AS c
      (host, protocol, rescues, last_reason, last_runtime, direct_successes, refused)
    VALUES (v_host, p_protocol, 1, left(p_reason, 300), p_runtime, v_ok, true)
    ON CONFLICT (host, protocol) DO UPDATE SET
      rescues = CASE WHEN c.first_rescue_at < now() - c_window THEN 1 ELSE c.rescues + 1 END,
      first_rescue_at = CASE WHEN c.first_rescue_at < now() - c_window THEN now() ELSE c.first_rescue_at END,
      last_rescue_at = now(),
      last_reason = EXCLUDED.last_reason,
      last_runtime = EXCLUDED.last_runtime,
      direct_successes = EXCLUDED.direct_successes,
      refused = true;
    RETURN false;
  END IF;

  -- Rule 2: count this rescue. Evidence older than the window starts over.
  INSERT INTO public.mail_relay_candidates AS c
    (host, protocol, rescues, last_reason, last_runtime, direct_successes, refused)
  VALUES (v_host, p_protocol, 1, left(p_reason, 300), p_runtime, v_ok, false)
  ON CONFLICT (host, protocol) DO UPDATE SET
    rescues = CASE WHEN c.first_rescue_at < now() - c_window THEN 1 ELSE c.rescues + 1 END,
    first_rescue_at = CASE WHEN c.first_rescue_at < now() - c_window THEN now() ELSE c.first_rescue_at END,
    last_rescue_at = now(),
    last_reason = EXCLUDED.last_reason,
    last_runtime = EXCLUDED.last_runtime,
    direct_successes = EXCLUDED.direct_successes,
    refused = false
  RETURNING * INTO v_candidate;

  IF v_candidate.rescues < c_rescues_needed OR v_candidate.last_rescue_at - v_candidate.first_rescue_at < c_min_spread THEN
    RETURN false;
  END IF;

  INSERT INTO public.mail_relay_hosts (host, protocol, source, reason, learned_by)
  VALUES (v_host, p_protocol, 'auto', left(p_reason, 300), p_runtime)
  ON CONFLICT (host, protocol) DO UPDATE SET
    last_learned_at = now(),
    times_learned = public.mail_relay_hosts.times_learned + 1,
    reason = EXCLUDED.reason,
    learned_by = EXCLUDED.learned_by;
  DELETE FROM public.mail_relay_candidates WHERE host = v_host AND protocol = p_protocol;
  RETURN true;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.draft_lineage_record(p_workspace_id uuid, p_inbox_id uuid, p_draft_id text, p_written_by text, p_line_id uuid DEFAULT NULL::uuid, p_expected_revision integer DEFAULT NULL::integer, p_seed_draft_id text DEFAULT NULL::text, p_adopt boolean DEFAULT false, p_written_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS TABLE(recorded_line_id uuid, recorded_revision integer, contended boolean)
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_line        uuid;
  v_head_rev    integer;
  v_head_closed boolean;
  v_contended   boolean := false;
  v_next        integer;
  v_at          timestamptz := coalesce(p_written_at, now());
  v_rows        integer;
BEGIN
  IF p_workspace_id IS NULL OR p_inbox_id IS NULL OR p_draft_id IS NULL OR p_written_by IS NULL THEN
    RAISE EXCEPTION 'draft_lineage_record: workspace, inbox, draft id and writer are required'
      USING ERRCODE = '22004';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.draft_lineage:' || p_inbox_id::text, 0)
  );

  -- 1. The line the caller resolved, if it is still open.
  IF p_line_id IS NOT NULL THEN
    SELECT l.revision, l.closed_at IS NOT NULL
      INTO v_head_rev, v_head_closed
      FROM public.draft_lineage l
     WHERE l.workspace_id = p_workspace_id
       AND l.inbox_id = p_inbox_id
       AND l.line_id = p_line_id
     ORDER BY l.revision DESC
     LIMIT 1;
    IF FOUND AND NOT v_head_closed THEN
      v_line := p_line_id;
      v_contended := p_expected_revision IS DISTINCT FROM v_head_rev;
    ELSE
      v_contended := true;
    END IF;
  END IF;

  -- 2. A line somebody else started for this very id meanwhile.
  IF v_line IS NULL AND p_adopt THEN
    SELECT l.line_id, l.revision
      INTO v_line, v_head_rev
      FROM public.draft_lineage l
     WHERE l.workspace_id = p_workspace_id
       AND l.inbox_id = p_inbox_id
       AND l.draft_id = p_draft_id
       AND l.closed_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.draft_lineage h
          WHERE h.inbox_id = l.inbox_id
            AND h.line_id = l.line_id
            AND h.revision > l.revision
       );
    IF v_line IS NOT NULL THEN
      v_contended := true;
    END IF;
  END IF;

  -- 3. Otherwise a new line, seeded with the older id when there is one.
  IF v_line IS NULL THEN
    v_line := gen_random_uuid();
    v_head_rev := 0;
    IF p_seed_draft_id IS NOT NULL AND p_seed_draft_id <> p_draft_id THEN
      INSERT INTO public.draft_lineage
        (workspace_id, inbox_id, line_id, draft_id, revision, written_by, written_at)
      VALUES
        (p_workspace_id, p_inbox_id, v_line, p_seed_draft_id, 1, p_written_by, v_at)
      ON CONFLICT (inbox_id, draft_id) DO UPDATE
        SET line_id = EXCLUDED.line_id,
            revision = EXCLUDED.revision,
            written_by = EXCLUDED.written_by,
            written_at = EXCLUDED.written_at,
            closed_at = NULL,
            closed_reason = NULL
        WHERE public.draft_lineage.workspace_id = EXCLUDED.workspace_id;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows = 0 THEN
        RAISE EXCEPTION 'draft_lineage_record: draft id belongs to another workspace'
          USING ERRCODE = '42501';
      END IF;
      v_head_rev := 1;
    END IF;
  END IF;

  v_next := v_head_rev + 1;
  INSERT INTO public.draft_lineage
    (workspace_id, inbox_id, line_id, draft_id, revision, written_by, written_at)
  VALUES
    (p_workspace_id, p_inbox_id, v_line, p_draft_id, v_next, p_written_by, v_at)
  ON CONFLICT (inbox_id, draft_id) DO UPDATE
    SET line_id = EXCLUDED.line_id,
        revision = EXCLUDED.revision,
        written_by = EXCLUDED.written_by,
        written_at = EXCLUDED.written_at,
        closed_at = NULL,
        closed_reason = NULL
    WHERE public.draft_lineage.workspace_id = EXCLUDED.workspace_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RAISE EXCEPTION 'draft_lineage_record: draft id belongs to another workspace'
      USING ERRCODE = '42501';
  END IF;

  recorded_line_id := v_line;
  recorded_revision := v_next;
  contended := v_contended;
  RETURN NEXT;
END;
$$;

-- The hosted version also POSTs the event to an alerting webhook through
-- pg_net with secrets from Vault. Neither exists here, so a self-host install
-- only records the event.
CREATE OR REPLACE FUNCTION public.emit_system_event(p_event_type text, p_payload jsonb)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  INSERT INTO public.system_events (event_type, payload, status)
  VALUES (p_event_type, COALESCE(p_payload, '{}'::jsonb), 'pending');
$$;

-- ============================================================
-- TABLE: reminders  (Pro follow-ups and snoozes; hosted migration
-- 20261024235200). message_ref and summary are AES-256-GCM wrappers
-- {"v":1,"data":...} under ENCRYPTION_KEY. The hosted pg_cron job that drives
-- /reminders-dispatch is not part of self-host: POST that route with
-- X-Dispatch-Secret from your own scheduler (every minute) to run reminders.
-- =====================================================

-- ============================================================
CREATE TABLE IF NOT EXISTS public.reminders (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id         uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  inbox_id             uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  api_key_id           uuid REFERENCES public.api_keys(id) ON DELETE SET NULL,
  kind                 text NOT NULL CHECK (kind IN ('follow_up', 'snooze')),
  status               text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'due', 'replied', 'returned', 'done', 'cancelled', 'failed')),
  condition            text NOT NULL DEFAULT 'always' CHECK (condition IN ('always', 'no_reply')),
  due_at               timestamptz NOT NULL,
  next_check_at        timestamptz,
  message_digest       text NOT NULL,
  message_ref          jsonb NOT NULL,
  summary              jsonb,
  folder               text,
  claimed_at           timestamptz,
  lease_token          uuid,
  consecutive_failures integer NOT NULL DEFAULT 0,
  last_error_code      text,
  last_checked_at      timestamptz,
  replied_at           timestamptz,
  returned_at          timestamptz,
  completed_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
-- Who set the reminder up (20261111190000). NULL = the key's creator.
ALTER TABLE public.reminders
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS reminders_due_idx ON public.reminders (next_check_at)
  WHERE status IN ('pending', 'due') AND claimed_at IS NULL AND next_check_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS reminders_inbox_open_idx ON public.reminders (inbox_id, next_check_at)
  WHERE status IN ('pending', 'due');
CREATE INDEX IF NOT EXISTS reminders_workspace_status_idx ON public.reminders (workspace_id, status, due_at);
CREATE UNIQUE INDEX IF NOT EXISTS reminders_open_message_uniq ON public.reminders (inbox_id, kind, message_digest)
  WHERE status IN ('pending', 'due', 'failed');
CREATE OR REPLACE TRIGGER reminders_updated_at
  BEFORE UPDATE ON public.reminders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ── Re-arm on reconnect ─────────────────────────────────────────────────────
-- A snooze never goes 'failed' on an auth, inbox or transport error: it backs
-- off (5 min, 15 min, 1 h, 4 h, then daily) and keeps trying, because giving up
-- would leave the message hidden. When the user reconnects or re-authorises the
-- inbox, every backed-off reminder of it is due again at once, so a snoozed
-- message comes back within a minute of the fix rather than at the next daily
-- retry. Snoozes only once their own time has come; open follow-ups always.
-- Fires on the inbox becoming active, or on a new password / refresh token
-- while active. Harmless when nothing has failed (no row matches).
CREATE OR REPLACE FUNCTION public.reminders_rearm_on_reconnect()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.reminders
     SET next_check_at = now()
   WHERE inbox_id = NEW.id
     AND status IN ('pending', 'due')
     AND consecutive_failures > 0
     AND claimed_at IS NULL
     AND next_check_at > now()
     AND (kind = 'follow_up' OR due_at <= now());
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reminders_rearm_on_reconnect() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS reminders_rearm_on_reconnect ON public.inboxes;
CREATE TRIGGER reminders_rearm_on_reconnect
  AFTER UPDATE OF status, imap_password, oauth_refresh_token ON public.inboxes
  FOR EACH ROW
  WHEN (
    NEW.status = 'active' AND (
      OLD.status IS DISTINCT FROM NEW.status
      OR OLD.imap_password IS DISTINCT FROM NEW.imap_password
      OR OLD.oauth_refresh_token IS DISTINCT FROM NEW.oauth_refresh_token
    )
  )
  EXECUTE FUNCTION public.reminders_rearm_on_reconnect();
-- ============================================================
-- Checkout link in the Free-cap refusal (hosted migrations
-- 20260903120000_experiments and 20261024180000_chat_checkout_links).
--
-- The seeded workspace is exempt from the Free cap, so a self-host install
-- never refuses for it and never reaches these. They are here because the
-- server names them (self-host-schema.test.ts holds every .from/.rpc to this
-- file), and so an operator who sets CHAT_CHECKOUT_LINK by mistake gets a
-- quiet "no link" instead of a PostgREST error on every refusal. Only the
-- columns and functions the server uses; the hosted read-out and redeem RPCs
-- belong to the web app and are not copied.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.experiments (
  key                   text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{2,64}$'),
  name                  text NOT NULL,
  description           text,
  status                text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'running', 'concluded')),
  variants              jsonb NOT NULL,
  winner_variant_id     text,
  retention_goal        text NOT NULL DEFAULT 'mailbox_activity',
  retention_window_days int NOT NULL DEFAULT 7,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  started_at            timestamptz,
  concluded_at          timestamptz
);
ALTER TABLE public.experiments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.experiments FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.experiment_assignments (
  experiment_key    text NOT NULL REFERENCES public.experiments(key) ON DELETE CASCADE,
  subject_id        text NOT NULL CHECK (subject_id ~ '^[a-f0-9]{32}$'),
  variant_id        text NOT NULL,
  first_assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (experiment_key, subject_id)
);
ALTER TABLE public.experiment_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.experiment_assignments FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.experiment_assign(p_key text, p_subject_id text, p_variant_id text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_stored text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.experiments e, jsonb_array_elements(e.variants) AS v(value)
    WHERE e.key = p_key AND v.value ->> 'id' = p_variant_id
  ) THEN
    RAISE EXCEPTION 'variant % is not part of experiment %', p_variant_id, p_key
      USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.experiment_assignments (experiment_key, subject_id, variant_id)
  VALUES (p_key, p_subject_id, p_variant_id)
  ON CONFLICT (experiment_key, subject_id) DO NOTHING;
  SELECT a.variant_id INTO v_stored FROM public.experiment_assignments a
  WHERE a.experiment_key = p_key AND a.subject_id = p_subject_id;
  RETURN v_stored;
END;
$$;
REVOKE ALL ON FUNCTION public.experiment_assign(text, text, text) FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.checkout_links (
  id                        uuid PRIMARY KEY,
  token_hash                bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  workspace_id              uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_user_id             uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  plan_id                   text NOT NULL DEFAULT 'personal' CHECK (plan_id IN ('personal')),
  billing_interval          text NOT NULL DEFAULT 'month' CHECK (billing_interval IN ('month')),
  client_label              text NOT NULL DEFAULT 'unknown' CHECK (client_label ~ '^[a-z0-9_.-]{1,40}$'),
  blocked_tool              text CHECK (blocked_tool IS NULL OR blocked_tool ~ '^[a-z0-9_]{1,64}$'),
  variant                   text NOT NULL DEFAULT 'link' CHECK (variant ~ '^[a-z0-9_]{1,32}$'),
  created_at                timestamptz NOT NULL DEFAULT now(),
  expires_at                timestamptz NOT NULL,
  first_opened_at           timestamptz,
  open_count                int NOT NULL DEFAULT 0,
  stripe_session_id         text,
  stripe_session_expires_at timestamptz,
  completed_at              timestamptz
);
CREATE INDEX IF NOT EXISTS checkout_links_workspace_live_idx ON public.checkout_links (workspace_id, expires_at DESC);
ALTER TABLE public.checkout_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_links FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.checkout_link_issue(
  p_id uuid,
  p_token_hash bytea,
  p_workspace_id uuid,
  p_owner_user_id uuid,
  p_client_label text,
  p_blocked_tool text,
  p_variant text,
  p_ttl_minutes int DEFAULT 30
)
RETURNS TABLE (id uuid, expires_at timestamptz, reused boolean)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_expires timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('checkout_link:' || p_workspace_id::text, 0));
  SELECT l.id, l.expires_at INTO v_id, v_expires
  FROM public.checkout_links l
  WHERE l.workspace_id = p_workspace_id
    AND l.owner_user_id = p_owner_user_id
    AND l.completed_at IS NULL
    AND l.expires_at > now() + interval '2 minutes'
  ORDER BY l.expires_at DESC
  LIMIT 1;
  IF v_id IS NOT NULL THEN
    RETURN QUERY SELECT v_id, v_expires, true;
    RETURN;
  END IF;
  INSERT INTO public.checkout_links
    (id, token_hash, workspace_id, owner_user_id, client_label, blocked_tool, variant, expires_at)
  VALUES
    (p_id, p_token_hash, p_workspace_id, p_owner_user_id,
     coalesce(nullif(p_client_label, ''), 'unknown'), p_blocked_tool,
     coalesce(nullif(p_variant, ''), 'link'),
     now() + make_interval(mins => greatest(5, least(p_ttl_minutes, 60))))
  RETURNING checkout_links.expires_at INTO v_expires;
  RETURN QUERY SELECT p_id, v_expires, false;
END;
$$;
REVOKE ALL ON FUNCTION public.checkout_link_issue(uuid, bytea, uuid, uuid, text, text, text, int) FROM PUBLIC, anon, authenticated;

-- ============================================================
-- TABLE: morning_briefs  (Pro daily brief settings and schedule; hosted
-- migration 20261024235400). The hosted pg_cron job that drives
-- /morning-brief-dispatch is not part of self-host: POST that route with
-- X-Dispatch-Secret from your own scheduler (every 5 minutes).
-- ============================================================
CREATE TABLE IF NOT EXISTS public.morning_briefs (
  workspace_id         uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  enabled              boolean NOT NULL DEFAULT false,
  hour                 smallint NOT NULL DEFAULT 7 CHECK (hour BETWEEN 0 AND 23),
  timezone             text NOT NULL DEFAULT 'UTC',
  locale               text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'nb', 'fr', 'es', 'de')),
  inbox_id             uuid REFERENCES public.inboxes(id) ON DELETE SET NULL,
  vip_senders          text[] NOT NULL DEFAULT '{}',
  next_due_at          timestamptz,
  last_local_date      date,
  last_sent_at         timestamptz,
  last_run_at          timestamptz,
  last_outcome         text,
  last_error_code      text,
  consecutive_failures integer NOT NULL DEFAULT 0,
  paused_at            timestamptz,
  claimed_at           timestamptz,
  lease_token          uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS morning_briefs_due_idx ON public.morning_briefs (next_due_at NULLS FIRST)
  WHERE enabled AND paused_at IS NULL AND claimed_at IS NULL;
CREATE OR REPLACE TRIGGER morning_briefs_updated_at
  BEFORE UPDATE ON public.morning_briefs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================
-- Grants, service_role bypasses RLS and owns the data plane.
-- ============================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;

-- ============================================================
-- Inbox visibility (hosted migration 20261111190000). What a credential acting
-- as p_user_id may reach; see the hosted migration for the contract. NULL user
-- acts as the workspace owner.
-- ============================================================
CREATE OR REPLACE FUNCTION public.inbox_level_of(
  p_visibility text,
  p_owner_user_id uuid,
  p_everyone_access text,
  p_grant text,
  p_user_id uuid
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
           WHEN p_user_id IS NULL THEN NULL
           WHEN p_visibility = 'private' THEN
             CASE WHEN p_owner_user_id = p_user_id THEN 'send' END
           WHEN p_visibility = 'company' THEN
             COALESCE(p_grant, p_everyone_access)
         END;
$$;

-- Hosted 20261201220000: adds send_restricted / send_inbox_ids when the user
-- can only read some mailbox the key reaches.
CREATE OR REPLACE FUNCTION public.credential_inbox_scope(
  p_workspace_id uuid,
  p_user_id uuid,
  p_inbox_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_user      uuid;
  v_hidden    uuid[];
  v_readonly  uuid[];
  v_ids       uuid[];
  v_send      uuid[];
  v_out       jsonb;
BEGIN
  SELECT COALESCE(p_user_id, w.owner_id) INTO v_user
    FROM public.workspaces w WHERE w.id = p_workspace_id;
  IF v_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
     WHERE wm.workspace_id = p_workspace_id AND wm.user_id = v_user
  ) THEN
    RETURN jsonb_build_object('restricted', true, 'inbox_ids', '[]'::jsonb);
  END IF;
  SELECT
    COALESCE(array_agg(i.id) FILTER (WHERE public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, v_user) IS NULL), '{}'),
    COALESCE(array_agg(i.id) FILTER (WHERE public.inbox_level_of(i.visibility, i.owner_user_id, i.everyone_access, a.access, v_user) = 'read'), '{}')
    INTO v_hidden, v_readonly
    FROM public.inboxes i
    LEFT JOIN public.inbox_access a ON a.inbox_id = i.id AND a.user_id = v_user
   WHERE i.workspace_id = p_workspace_id;
  IF cardinality(v_hidden) = 0 THEN
    v_out := jsonb_build_object('restricted', false, 'inbox_ids', to_jsonb(p_inbox_ids));
    IF p_inbox_ids IS NOT NULL AND cardinality(p_inbox_ids) > 0 THEN
      v_ids := p_inbox_ids;
    ELSE
      v_ids := ARRAY(SELECT i.id FROM public.inboxes i WHERE i.workspace_id = p_workspace_id ORDER BY i.id);
    END IF;
  ELSE
    IF p_inbox_ids IS NOT NULL AND cardinality(p_inbox_ids) > 0 THEN
      v_ids := ARRAY(SELECT x FROM unnest(p_inbox_ids) AS x WHERE NOT (x = ANY (v_hidden)));
    ELSE
      v_ids := ARRAY(SELECT i.id FROM public.inboxes i
                      WHERE i.workspace_id = p_workspace_id AND NOT (i.id = ANY (v_hidden))
                      ORDER BY i.id);
    END IF;
    v_out := jsonb_build_object('restricted', true, 'inbox_ids', to_jsonb(v_ids));
  END IF;
  IF cardinality(v_readonly) > 0 THEN
    v_send := ARRAY(SELECT x FROM unnest(v_ids) AS x WHERE NOT (x = ANY (v_readonly)));
    v_out := v_out || jsonb_build_object('send_restricted', true, 'send_inbox_ids', to_jsonb(v_send));
  END IF;
  RETURN v_out;
END;
$$;

-- The same scope looked up by the bearer key's hash (asked alongside the
-- tools/call gate). NULL for an unknown, revoked or expired key.
CREATE OR REPLACE FUNCTION public.credential_inbox_scope_for_key(p_key_hash text)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT public.credential_inbox_scope(k.workspace_id, k.created_by, k.inbox_ids)
         || jsonb_build_object('key_id', k.id)
    FROM public.api_keys k
   WHERE k.key_hash = p_key_hash
     AND k.deleted_at IS NULL
     AND (k.expires_at IS NULL OR k.expires_at > now())
   LIMIT 1;
$$;

-- ============================================================
-- Upload slots for email attachments (20261119120000_attachment_uploads).
-- The self-host stack has no Storage service, so 'upload_link' answers
-- "uploads are unavailable"; the table exists so the lookups stay valid.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.attachment_uploads (
  id                  uuid PRIMARY KEY,
  workspace_id        uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  api_key_id          uuid REFERENCES public.api_keys(id) ON DELETE SET NULL,
  inbox_id            uuid REFERENCES public.inboxes(id) ON DELETE SET NULL,
  filename            text NOT NULL,
  mime_type           text NOT NULL,
  declared_size_bytes bigint,
  storage_path        text NOT NULL UNIQUE,
  created_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL DEFAULT now() + interval '2 hours',
  consumed_at         timestamptz
);
CREATE INDEX IF NOT EXISTS attachment_uploads_expires_idx ON public.attachment_uploads (expires_at);

-- Durable attach-route counts (20261206170000_attachment_usage_events).
-- mcp-server writes the ChatGPT `files` rows; the hosted triggers that count
-- upload slots are left out, since self-host has no upload storage.
CREATE TABLE IF NOT EXISTS public.attachment_usage_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  workspace_id uuid,
  source       text NOT NULL,
  event        text NOT NULL,
  tool         text,
  size_bytes   bigint,
  reason       text
);

-- ============================================================
-- Download links for files too large to inline (20261207120000_download_links).
-- A reference to a file in the mailbox, fetched live when the link is opened.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.download_links (
  id               text PRIMARY KEY,
  workspace_id     uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  api_key_id       uuid NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
  inbox_id         uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  message_id       text NOT NULL,
  attachment_index integer,
  content_id       text,
  sha_prefix       text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS download_links_expires_idx ON public.download_links (expires_at);

-- ============================================================
-- Google Drive / OneDrive grants for email_save_to_cloud
-- (20261206213000_cloud_storage_connections). The self-host stack has no
-- connect flow for them, so the table stays empty and the tool answers
-- "not connected"; it exists so the lookup stays valid.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.cloud_storage_connections (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id           uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id                uuid NOT NULL,
  provider               text NOT NULL CHECK (provider IN ('google_drive', 'onedrive')),
  account_email          text,
  oauth_access_token     text NOT NULL,
  oauth_refresh_token    text NOT NULL,
  oauth_token_expires_at timestamptz,
  oauth_scope            text,
  status                 text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'error')),
  last_error             text,
  last_used_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id, provider)
);

-- ============================================================
-- Seed: one operator user + one workspace (fixed UUIDs).
-- Single-tenant self-host: every inbox and API key you provision
-- belongs to this workspace. plan='pro' + grandfathered keeps the
-- per-workspace fair-use ceiling high for a solo operator, and
-- free_action_cap_exempt takes it out of the monthly action meter
-- (workspace_action_allowance() reports it as exempt).
-- ============================================================
INSERT INTO public.users (id, email, display_name)
VALUES ('00000000-0000-0000-0000-000000000001', 'operator@localhost', 'Self-host operator')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.workspaces (id, slug, display_name, owner_id, plan, grandfathered, free_action_cap_exempt)
VALUES ('00000000-0000-0000-0000-000000000001', 'self-hosted', 'Self-hosted', '00000000-0000-0000-0000-000000000001', 'pro', true, true)
ON CONFLICT (id) DO NOTHING;

-- An install seeded before free_action_cap_exempt existed gets it here.
UPDATE public.workspaces SET free_action_cap_exempt = true
WHERE id = '00000000-0000-0000-0000-000000000001' AND NOT free_action_cap_exempt;

INSERT INTO public.workspace_members (workspace_id, user_id, role)
VALUES ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'owner')
ON CONFLICT (workspace_id, user_id) DO NOTHING;

-- Reply collision check (hosted migration 20261201170000, mcp-server/reply-collision.ts).
CREATE TABLE IF NOT EXISTS public.reply_thread_sends (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  inbox_id     uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  thread_hash  text NOT NULL CHECK (thread_hash ~ '^[0-9a-f]{64}$'),
  sent_by      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  api_key_id   uuid,
  sent_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reply_thread_sends_inbox_thread_time
  ON public.reply_thread_sends (inbox_id, thread_hash, sent_at);
CREATE INDEX IF NOT EXISTS idx_reply_thread_sends_sent_at
  ON public.reply_thread_sends (sent_at);
CREATE INDEX IF NOT EXISTS idx_reply_thread_sends_workspace_id
  ON public.reply_thread_sends (workspace_id);
CREATE INDEX IF NOT EXISTS idx_reply_thread_sends_sent_by
  ON public.reply_thread_sends (sent_by);

ALTER TABLE public.reply_thread_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reply_thread_sends FROM PUBLIC, anon, authenticated;

-- ── inbox_reply_shared ─────────────────────────────────────────────────────
-- Can more than one person send from this mailbox? A live company-wide
-- mailbox in a workspace with at least two members.
CREATE OR REPLACE FUNCTION public.inbox_reply_shared(p_inbox_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.inboxes i
     WHERE i.id = p_inbox_id
       AND i.deleted_at IS NULL
       AND i.visibility = 'company'
       AND (SELECT count(*) FROM public.workspace_members wm WHERE wm.workspace_id = i.workspace_id) >= 2
  );
$$;
REVOKE EXECUTE ON FUNCTION public.inbox_reply_shared(uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.inbox_reply_shared(uuid) TO service_role;

-- ── reply_thread_recent ────────────────────────────────────────────────────
-- Replies by someone else in this conversation after p_since (at most 24
-- hours back), newest first, with the sender's name. "Someone else" is a
-- different person; a row with no person (deleted user, unattended send) is
-- someone else unless it came from the same key.
CREATE OR REPLACE FUNCTION public.reply_thread_recent(
  p_inbox_id    uuid,
  p_thread_hash text,
  p_since       timestamptz,
  p_user_id     uuid,
  p_api_key_id  uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'sent_at', r.sent_at,
           'sent_by', r.sent_by,
           'name', nullif(btrim(coalesce(u.display_name, '')), ''),
           'email', u.email
         ) ORDER BY r.sent_at DESC), '[]'::jsonb)
    FROM (
      SELECT * FROM public.reply_thread_sends s
       WHERE s.inbox_id = p_inbox_id
         AND s.thread_hash = p_thread_hash
         AND s.sent_at > greatest(coalesce(p_since, now() - interval '24 hours'), now() - interval '24 hours')
         AND CASE
               WHEN s.sent_by IS NOT NULL AND p_user_id IS NOT NULL THEN s.sent_by <> p_user_id
               WHEN s.api_key_id IS NOT NULL AND p_api_key_id IS NOT NULL THEN s.api_key_id <> p_api_key_id
               ELSE true
             END
       ORDER BY s.sent_at DESC
       LIMIT 5
    ) r
    LEFT JOIN public.users u ON u.id = r.sent_by;
$$;
REVOKE EXECUTE ON FUNCTION public.reply_thread_recent(uuid, text, timestamptz, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.reply_thread_recent(uuid, text, timestamptz, uuid, uuid) TO service_role;

-- ── reply_thread_record ────────────────────────────────────────────────────
-- Record one sent reply, and prune this mailbox's rows older than 7 days.
CREATE OR REPLACE FUNCTION public.reply_thread_record(
  p_workspace_id uuid,
  p_inbox_id     uuid,
  p_thread_hash  text,
  p_user_id      uuid,
  p_api_key_id   uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.reply_thread_sends (workspace_id, inbox_id, thread_hash, sent_by, api_key_id)
  SELECT p_workspace_id, p_inbox_id, p_thread_hash,
         (SELECT u.id FROM public.users u WHERE u.id = p_user_id),
         p_api_key_id;
  DELETE FROM public.reply_thread_sends
   WHERE inbox_id = p_inbox_id
     AND sent_at < now() - interval '7 days';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reply_thread_record(uuid, uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.reply_thread_record(uuid, uuid, text, uuid, uuid) TO service_role;

-- ============================================================
-- No-approval rules. A self-hosted install has no dashboard to set one in, so these
-- tables stay empty and every rule forward waits for approval. The functions are
-- here because mcp-server calls them. See 20261031230000_no_approval_rules.sql.
-- ============================================================
CREATE OR REPLACE FUNCTION public.no_approval_recipients_valid(p_recipients text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT cardinality(p_recipients) BETWEEN 1 AND 20
     AND NOT EXISTS (
       SELECT 1 FROM unnest(p_recipients) AS r(address)
       WHERE address IS NULL
          OR char_length(address) > 254
          OR address <> lower(btrim(address))
          OR address !~ '^[a-z0-9.!#$&''+^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$'
     );
$fn$;

CREATE TABLE IF NOT EXISTS public.no_approval_rules (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  recipients   text[] NOT NULL CHECK (public.no_approval_recipients_valid(recipients)),
  scope        text NOT NULL DEFAULT 'all_automations'
               CHECK (scope IN ('all_automations', 'chosen_automations')),
  -- NULL: every inbox in the workspace.
  inbox_ids    uuid[],
  daily_limit  integer NOT NULL DEFAULT 25 CHECK (daily_limit BETWEEN 1 AND 100),
  -- The zone "today" is counted in, taken from the browser of the person saving.
  -- Workspaces have no zone of their own.
  time_zone    text NOT NULL DEFAULT 'UTC' CHECK (char_length(time_zone) BETWEEN 1 AND 64),
  verified_senders_only boolean NOT NULL DEFAULT true,
  enabled      boolean NOT NULL DEFAULT false,
  -- Mail dated before this keeps waiting: turning a rule on never sends old mail.
  enabled_at   timestamptz,
  -- Set when repeated send failures stop this rule. A person resumes it.
  paused_at    timestamptz,
  paused_reason text,
  consecutive_failures integer NOT NULL DEFAULT 0,
  created_by   uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by   uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.no_approval_rule_automations (
  no_approval_rule_id uuid NOT NULL REFERENCES public.no_approval_rules(id) ON DELETE CASCADE,
  triage_rule_id      uuid NOT NULL REFERENCES public.triage_rules(id) ON DELETE CASCADE,
  workspace_id        uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  fingerprint         text NOT NULL,
  confirmed_by        uuid REFERENCES public.users(id) ON DELETE SET NULL,
  confirmed_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (no_approval_rule_id, triage_rule_id)
);

CREATE TABLE IF NOT EXISTS public.no_approval_usage (
  no_approval_rule_id uuid NOT NULL REFERENCES public.no_approval_rules(id) ON DELETE CASCADE,
  day                 date NOT NULL,
  used                integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  PRIMARY KEY (no_approval_rule_id, day)
);

CREATE TABLE IF NOT EXISTS public.no_approval_workspace_state (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  paused_at    timestamptz,
  paused_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.send_approvals
  ADD COLUMN IF NOT EXISTS no_approval_rule_id uuid REFERENCES public.no_approval_rules(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS no_approval_rule_name text,
  ADD COLUMN IF NOT EXISTS no_approval_usage jsonb,
  ADD COLUMN IF NOT EXISTS no_approval_wait_reason text,
  ADD COLUMN IF NOT EXISTS receipt_notice_id uuid;
ALTER TABLE public.send_approvals DROP CONSTRAINT IF EXISTS send_approvals_decided_via_check;
ALTER TABLE public.send_approvals ADD CONSTRAINT send_approvals_decided_via_check
  CHECK (decided_via IS NULL OR decided_via IN ('dashboard', 'review_page', 'mcp_app', 'no_approval_rule'));

CREATE OR REPLACE FUNCTION public.triage_rule_fingerprint(
  p_filter jsonb, p_action jsonb, p_inbox_id uuid, p_api_key_id uuid
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT encode(
    pg_catalog.sha256(convert_to(jsonb_build_array(p_filter, p_action, p_inbox_id, p_api_key_id)::text, 'UTF8')),
    'hex'
  );
$fn$;

CREATE OR REPLACE FUNCTION public.no_approval_evaluate(
  p_triage_rule_id uuid,
  p_recipients     text[],
  p_sender_verdict text DEFAULT NULL,
  p_message_date   timestamptz DEFAULT NULL,
  p_check_limit    boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_rule       record;
  v_candidate  record;
  v_recipients text[];
  v_to         text[];
  v_remaining  text[];
  v_reachable  text[] := '{}';
  v_chosen     uuid[] := '{}';
  v_primary    record;
  v_has_primary boolean := false;
  v_voided     boolean := false;
  v_over       boolean := false;
  v_unverified boolean := false;
  v_past       boolean := false;
  v_paused     boolean := false;
  v_paused_all boolean;
  v_off        text[];
  v_used       integer;
  v_reason     text;
BEGIN
  SELECT id, workspace_id, inbox_id, api_key_id, filter, action, deleted_at
    INTO v_rule
    FROM public.triage_rules
   WHERE id = p_triage_rule_id;
  IF NOT FOUND OR v_rule.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('covered', false, 'reason', 'rule_gone');
  END IF;

  SELECT coalesce(array_agg(DISTINCT lower(btrim(r))), '{}') INTO v_recipients
    FROM unnest(p_recipients) AS r WHERE r IS NOT NULL AND btrim(r) <> '';
  IF cardinality(v_recipients) = 0 THEN
    RETURN jsonb_build_object('covered', false, 'reason', NULL);
  END IF;

  IF v_rule.action->>'type' IS DISTINCT FROM 'forward' THEN
    RETURN jsonb_build_object('covered', false, 'reason', NULL);
  END IF;
  IF jsonb_typeof(v_rule.action->'to') = 'array' THEN
    SELECT coalesce(array_agg(lower(btrim(value))), '{}') INTO v_to
      FROM jsonb_array_elements_text(v_rule.action->'to');
  ELSE
    v_to := '{}';
  END IF;
  IF NOT (v_recipients <@ v_to) THEN
    RETURN jsonb_build_object('covered', false, 'reason', 'recipients_changed');
  END IF;

  -- Pause all stops everything, but it only explains a wait for a forward that
  -- would otherwise have gone: checked at the very end, below.
  v_paused_all := EXISTS (SELECT 1 FROM public.no_approval_workspace_state s
                          WHERE s.workspace_id = v_rule.workspace_id AND s.paused_at IS NOT NULL);

  v_remaining := v_recipients;
  FOR v_candidate IN
    SELECT r.*
      FROM public.no_approval_rules r
     WHERE r.workspace_id = v_rule.workspace_id
       AND r.enabled
       AND (r.inbox_ids IS NULL OR v_rule.inbox_id = ANY (r.inbox_ids))
       AND r.recipients && v_recipients
     ORDER BY r.created_at, r.id
  LOOP
    IF v_candidate.scope = 'chosen_automations' THEN
      -- Not on the list: this rule says nothing about this automation.
      CONTINUE WHEN NOT EXISTS (
        SELECT 1 FROM public.no_approval_rule_automations a
         WHERE a.no_approval_rule_id = v_candidate.id AND a.triage_rule_id = v_rule.id
      );
    END IF;
    v_reachable := v_reachable || v_candidate.recipients;

    IF p_sender_verdict = 'unverified' AND v_candidate.verified_senders_only THEN
      v_unverified := true;
      CONTINUE;
    END IF;

    IF v_candidate.scope = 'chosen_automations' AND NOT EXISTS (
      SELECT 1 FROM public.no_approval_rule_automations a
       WHERE a.no_approval_rule_id = v_candidate.id
         AND a.triage_rule_id = v_rule.id
         AND a.fingerprint = public.triage_rule_fingerprint(v_rule.filter, v_rule.action, v_rule.inbox_id, v_rule.api_key_id)
    ) THEN
      v_voided := true;
      CONTINUE;
    END IF;
    IF v_candidate.paused_at IS NOT NULL THEN
      v_paused := true;
      CONTINUE;
    END IF;
    IF p_message_date IS NOT NULL AND (v_candidate.enabled_at IS NULL OR p_message_date < v_candidate.enabled_at) THEN
      v_past := true;
      CONTINUE;
    END IF;
    IF p_check_limit THEN
      SELECT u.used INTO v_used
        FROM public.no_approval_usage u
       WHERE u.no_approval_rule_id = v_candidate.id
         AND u.day = (now() AT TIME ZONE v_candidate.time_zone)::date;
      IF coalesce(v_used, 0) >= v_candidate.daily_limit THEN
        v_over := true;
        CONTINUE;
      END IF;
    END IF;

    -- Greedy: the oldest rule that still adds an address. A rule adding nothing
    -- is not counted against.
    IF v_remaining && v_candidate.recipients THEN
      v_chosen := v_chosen || v_candidate.id;
      v_remaining := ARRAY(SELECT unnest(v_remaining) EXCEPT SELECT unnest(v_candidate.recipients));
      IF NOT v_has_primary THEN
        v_primary := v_candidate;
        v_has_primary := true;
      END IF;
    END IF;
  END LOOP;

  IF cardinality(v_remaining) > 0 THEN
    -- What a rule that is switched off would add. It covers nothing; it only says
    -- why this forward waits.
    SELECT coalesce(array_agg(DISTINCT x.address), '{}') INTO v_off
      FROM public.no_approval_rules r, unnest(r.recipients) AS x(address)
     WHERE r.workspace_id = v_rule.workspace_id
       AND NOT r.enabled
       AND (r.inbox_ids IS NULL OR v_rule.inbox_id = ANY (r.inbox_ids))
       AND (r.scope = 'all_automations' OR EXISTS (
             SELECT 1 FROM public.no_approval_rule_automations a
              WHERE a.no_approval_rule_id = r.id AND a.triage_rule_id = v_rule.id));
    IF NOT (v_recipients <@ (v_reachable || v_off)) THEN
      -- Nothing to say about an address nobody trusted, unless another was trusted.
      v_reason := CASE WHEN v_recipients && (v_reachable || v_off) THEN 'address_not_covered' END;
    -- A person has to see these whatever else is in the way, so they come first: a
    -- failed sender over the daily limit must not read as only over the limit, and
    -- then be approved in bulk.
    ELSIF p_sender_verdict = 'failed' THEN v_reason := 'sender_failed';
    ELSIF p_sender_verdict = 'unreadable' OR v_unverified THEN v_reason := 'sender_unverified';
    ELSIF NOT (v_recipients <@ v_reachable) THEN v_reason := 'coverage_off';
    ELSIF v_voided THEN v_reason := 'coverage_voided';
    ELSIF v_paused THEN v_reason := 'coverage_paused';
    ELSIF v_past THEN v_reason := 'past_mail';
    ELSIF v_over THEN v_reason := 'daily_limit';
    END IF;
    RETURN jsonb_build_object('covered', false, 'reason', v_reason);
  END IF;

  -- Fails whatever the setting. A verdict that could not be read fails closed.
  IF p_sender_verdict = 'failed' THEN
    RETURN jsonb_build_object('covered', false, 'reason', 'sender_failed');
  END IF;
  IF p_sender_verdict = 'unreadable' THEN
    RETURN jsonb_build_object('covered', false, 'reason', 'sender_unverified');
  END IF;

  -- Covered in every way but this. After the sender checks, so a mail that failed
  -- them says so, and stays out of "Approve all", whatever the pause says.
  IF v_paused_all THEN
    RETURN jsonb_build_object('covered', false, 'reason', 'paused_all');
  END IF;

  RETURN jsonb_build_object(
    'covered', true,
    'reason', NULL,
    'rule_ids', to_jsonb(v_chosen),
    'primary_rule_id', v_primary.id,
    'primary_rule_name', v_primary.name
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.no_approval_auto_decide(
  p_approval_id    uuid,
  p_revision       integer,
  p_recipients     text[],
  p_sender_verdict text,
  p_message_date   timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_approval public.send_approvals%ROWTYPE;
  v_result   jsonb;
  v_rule_id  uuid;
  v_rule     public.no_approval_rules%ROWTYPE;
  v_day      date;
  v_usage    jsonb := '[]'::jsonb;
BEGIN
  IF p_sender_verdict IS NULL THEN
    RETURN jsonb_build_object('decided', false, 'reason', 'sender_unverified');
  END IF;

  SELECT * INTO v_approval FROM public.send_approvals WHERE id = p_approval_id FOR UPDATE;
  IF NOT FOUND
     OR v_approval.status <> 'pending'
     OR v_approval.operation <> 'email_forward'
     OR v_approval.triage_rule_id IS NULL
     OR v_approval.reforward_of IS NOT NULL
     OR v_approval.revision IS DISTINCT FROM p_revision
     OR (v_approval.expires_at IS NOT NULL AND v_approval.expires_at <= now()) THEN
    RETURN jsonb_build_object('decided', false, 'reason', NULL);
  END IF;

  -- Serialises the daily count for this workspace. Always the same order.
  PERFORM 1 FROM public.no_approval_rules
    WHERE workspace_id = v_approval.workspace_id ORDER BY id FOR UPDATE;

  v_result := public.no_approval_evaluate(v_approval.triage_rule_id, p_recipients, p_sender_verdict, p_message_date, true);
  IF NOT coalesce((v_result->>'covered')::boolean, false) THEN
    UPDATE public.send_approvals
       SET no_approval_wait_reason = v_result->>'reason'
     WHERE id = p_approval_id;
    RETURN jsonb_build_object('decided', false, 'reason', v_result->>'reason');
  END IF;

  FOR v_rule_id IN SELECT (value #>> '{}')::uuid FROM jsonb_array_elements(v_result->'rule_ids') LOOP
    SELECT * INTO v_rule FROM public.no_approval_rules WHERE id = v_rule_id;
    v_day := (now() AT TIME ZONE v_rule.time_zone)::date;
    INSERT INTO public.no_approval_usage (no_approval_rule_id, day, used)
    VALUES (v_rule_id, v_day, 1)
    ON CONFLICT (no_approval_rule_id, day) DO UPDATE SET used = public.no_approval_usage.used + 1;
    v_usage := v_usage || jsonb_build_object('rule_id', v_rule_id, 'day', v_day);
  END LOOP;

  UPDATE public.send_approvals
     SET status = 'approved',
         decided_at = now(),
         decided_by = NULL,
         decided_via = 'no_approval_rule',
         no_approval_rule_id = (v_result->>'primary_rule_id')::uuid,
         no_approval_rule_name = v_result->>'primary_rule_name',
         no_approval_usage = v_usage,
         no_approval_wait_reason = NULL
   WHERE id = p_approval_id;

  -- The same marker decide.ts writes. The dispatcher takes it from here.
  INSERT INTO public.scheduled_sends (workspace_id, inbox_id, payload, payload_encrypted, send_at, status)
  VALUES (
    v_approval.workspace_id,
    v_approval.inbox_id,
    jsonb_build_object('approval_id', v_approval.id),
    false,
    now(),
    'pending'
  );

  RETURN jsonb_build_object(
    'decided', true,
    'rule_id', v_result->>'primary_rule_id',
    'rule_name', v_result->>'primary_rule_name'
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.no_approval_recheck(p_approval_id uuid, p_recipients text[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_approval public.send_approvals%ROWTYPE;
BEGIN
  SELECT * INTO v_approval FROM public.send_approvals WHERE id = p_approval_id;
  IF NOT FOUND OR v_approval.triage_rule_id IS NULL THEN
    RETURN jsonb_build_object('covered', false, 'reason', 'rule_gone');
  END IF;
  RETURN public.no_approval_evaluate(v_approval.triage_rule_id, p_recipients, NULL, NULL, false);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.no_approval_return_to_waiting(
  p_approval_id uuid,
  p_scheduled_send_id uuid,
  p_reason text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_approval public.send_approvals%ROWTYPE;
  v_entry    jsonb;
BEGIN
  SELECT * INTO v_approval FROM public.send_approvals WHERE id = p_approval_id FOR UPDATE;
  IF NOT FOUND OR v_approval.status <> 'approved' OR v_approval.decided_via IS DISTINCT FROM 'no_approval_rule' THEN
    RETURN false;
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(coalesce(v_approval.no_approval_usage, '[]'::jsonb)) LOOP
    UPDATE public.no_approval_usage
       SET used = greatest(used - 1, 0)
     WHERE no_approval_rule_id = (v_entry->>'rule_id')::uuid
       AND day = (v_entry->>'day')::date;
  END LOOP;

  UPDATE public.send_approvals
     SET status = 'pending',
         decided_at = NULL,
         decided_by = NULL,
         decided_via = NULL,
         dispatch_scheduled_send_id = NULL,
         no_approval_rule_id = NULL,
         no_approval_rule_name = NULL,
         no_approval_usage = NULL,
         no_approval_wait_reason = left(p_reason, 60)
   WHERE id = p_approval_id;

  UPDATE public.scheduled_sends
     SET status = 'cancelled',
         error_detail = 'back to waiting for approval: ' || left(p_reason, 60),
         updated_at = now()
   WHERE id = p_scheduled_send_id AND status IN ('pending', 'sending');

  RETURN true;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.no_approval_note_send_result(p_approval_id uuid, p_ok boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_approval public.send_approvals%ROWTYPE;
  v_entry    jsonb;
  v_rule_id  uuid;
  v_rule     public.no_approval_rules%ROWTYPE;
BEGIN
  SELECT * INTO v_approval FROM public.send_approvals WHERE id = p_approval_id;
  IF NOT FOUND OR v_approval.decided_via IS DISTINCT FROM 'no_approval_rule' THEN
    RETURN;
  END IF;
  FOR v_entry IN SELECT value FROM jsonb_array_elements(coalesce(v_approval.no_approval_usage, '[]'::jsonb)) LOOP
    v_rule_id := (v_entry->>'rule_id')::uuid;
    IF p_ok THEN
      UPDATE public.no_approval_rules SET consecutive_failures = 0
       WHERE id = v_rule_id AND consecutive_failures <> 0;
      CONTINUE;
    END IF;
    UPDATE public.no_approval_rules
       SET consecutive_failures = consecutive_failures + 1,
           paused_at = CASE WHEN consecutive_failures + 1 >= 3 THEN coalesce(paused_at, now()) ELSE paused_at END,
           paused_reason = CASE WHEN consecutive_failures + 1 >= 3 THEN 'send_failures' ELSE paused_reason END
     WHERE id = v_rule_id
     RETURNING * INTO v_rule;
  END LOOP;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.no_approval_workspace_coverage(p_workspace_id uuid)
RETURNS TABLE (triage_rule_id uuid, runs_without_approval boolean, reason text, rule_names text[])
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_rule   record;
  v_to     text[];
  v_result jsonb;
BEGIN
  -- Nothing configured, so nothing to work out: the usual case, and self-host.
  IF NOT EXISTS (SELECT 1 FROM public.no_approval_rules r WHERE r.workspace_id = p_workspace_id) THEN
    RETURN;
  END IF;
  FOR v_rule IN
    SELECT t.id, t.action FROM public.triage_rules t
     WHERE t.workspace_id = p_workspace_id AND t.deleted_at IS NULL AND t.action->>'type' = 'forward'
  LOOP
    IF jsonb_typeof(v_rule.action->'to') <> 'array' THEN CONTINUE; END IF;
    SELECT coalesce(array_agg(value), '{}') INTO v_to FROM jsonb_array_elements_text(v_rule.action->'to');
    v_result := public.no_approval_evaluate(v_rule.id, v_to, NULL, NULL, false);
    triage_rule_id := v_rule.id;
    runs_without_approval := coalesce((v_result->>'covered')::boolean, false);
    reason := v_result->>'reason';
    rule_names := CASE WHEN runs_without_approval THEN ARRAY(
      SELECT r.name FROM public.no_approval_rules r
       WHERE r.id IN (SELECT (value #>> '{}')::uuid FROM jsonb_array_elements(v_result->'rule_ids'))
       ORDER BY r.created_at, r.id
    ) ELSE '{}'::text[] END;
    RETURN NEXT;
  END LOOP;
END;
$fn$;

-- ── imap_connection_leases ────────────────────────────────────────────────
-- Per-mailbox IMAP connection slots shared by every edge isolate
-- (supabase/migrations/20261206120000_imap_connection_leases.sql).
CREATE TABLE IF NOT EXISTS public.imap_connection_leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mailbox_key text NOT NULL,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS imap_connection_leases_key_idx
  ON public.imap_connection_leases (mailbox_key, expires_at);

ALTER TABLE public.imap_connection_leases ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role (which bypasses RLS) touches it.
REVOKE ALL ON public.imap_connection_leases FROM anon, authenticated;

-- Take one lease for `p_key` if fewer than `p_max` live ones exist.
-- Returns the lease id, or NULL when the mailbox is at its limit.
CREATE OR REPLACE FUNCTION public.acquire_imap_connection_lease(
  p_key text,
  p_max integer,
  p_ttl_seconds integer
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_live integer;
  v_id uuid;
BEGIN
  -- Serialises acquirers of the same mailbox only; other mailboxes never wait.
  PERFORM pg_advisory_xact_lock(hashtextextended('imap_lease:' || p_key, 0));

  DELETE FROM public.imap_connection_leases
   WHERE mailbox_key = p_key AND expires_at <= now();

  SELECT count(*) INTO v_live
    FROM public.imap_connection_leases
   WHERE mailbox_key = p_key;

  IF v_live >= GREATEST(p_max, 1) THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.imap_connection_leases (mailbox_key, expires_at)
  VALUES (p_key, now() + make_interval(secs => GREATEST(p_ttl_seconds, 1)))
  RETURNING id INTO v_id;

  -- Self-trimming for keys nobody acquires again, about once in 500 calls.
  IF random() < 0.002 THEN
    DELETE FROM public.imap_connection_leases WHERE expires_at < now() - interval '1 hour';
  END IF;

  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.release_imap_connection_lease(p_id uuid)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $fn$
  DELETE FROM public.imap_connection_leases WHERE id = p_id;
$fn$;

REVOKE ALL ON FUNCTION public.acquire_imap_connection_lease(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_imap_connection_lease(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_imap_connection_lease(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_imap_connection_lease(uuid) TO service_role;
GRANT ALL ON public.imap_connection_leases TO service_role;

-- ── imap_mailbox_cap_overrides ──────────────────────────────────────────────
-- A mailbox whose host refused us inside our limit gets a lower limit for a
-- while (supabase/migrations/20261206150000_imap_connection_refusal_cap.sql).
CREATE TABLE IF NOT EXISTS public.imap_mailbox_cap_overrides (
  mailbox_key text PRIMARY KEY,
  cap integer NOT NULL CHECK (cap >= 1),
  expires_at timestamptz NOT NULL
);

ALTER TABLE public.imap_mailbox_cap_overrides ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role (which bypasses RLS) touches it.
REVOKE ALL ON public.imap_mailbox_cap_overrides FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.acquire_imap_connection_lease(
  p_key text,
  p_max integer,
  p_ttl_seconds integer
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_max integer := GREATEST(p_max, 1);
  v_override integer;
  v_live integer;
  v_id uuid;
BEGIN
  -- Serialises acquirers of the same mailbox only; other mailboxes never wait.
  PERFORM pg_advisory_xact_lock(hashtextextended('imap_lease:' || p_key, 0));

  SELECT cap INTO v_override
    FROM public.imap_mailbox_cap_overrides
   WHERE mailbox_key = p_key AND expires_at > now();
  IF v_override IS NOT NULL THEN
    v_max := LEAST(v_max, v_override);
  END IF;

  DELETE FROM public.imap_connection_leases
   WHERE mailbox_key = p_key AND expires_at <= now();

  SELECT count(*) INTO v_live
    FROM public.imap_connection_leases
   WHERE mailbox_key = p_key;

  IF v_live >= v_max THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.imap_connection_leases (mailbox_key, expires_at)
  VALUES (p_key, now() + make_interval(secs => GREATEST(p_ttl_seconds, 1)))
  RETURNING id INTO v_id;

  -- Self-trimming for keys nobody acquires again, about once in 500 calls.
  IF random() < 0.002 THEN
    DELETE FROM public.imap_connection_leases WHERE expires_at < now() - interval '1 hour';
    DELETE FROM public.imap_mailbox_cap_overrides WHERE expires_at < now() - interval '1 hour';
  END IF;

  RETURN v_id;
END;
$fn$;

-- The host refused the connection lease `p_id` was taken for. Drops the lease
-- and caps the mailbox at the leases still live (never below 1) for
-- `p_cap_seconds`. A lease that is already gone (expired, released) is a no-op.
CREATE OR REPLACE FUNCTION public.report_imap_connection_refused(
  p_id uuid,
  p_cap_seconds integer
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_key text;
  v_live integer;
BEGIN
  SELECT mailbox_key INTO v_key FROM public.imap_connection_leases WHERE id = p_id;
  IF v_key IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('imap_lease:' || v_key, 0));

  DELETE FROM public.imap_connection_leases WHERE id = p_id;

  SELECT count(*) INTO v_live
    FROM public.imap_connection_leases
   WHERE mailbox_key = v_key AND expires_at > now();

  INSERT INTO public.imap_mailbox_cap_overrides (mailbox_key, cap, expires_at)
  VALUES (v_key, GREATEST(v_live, 1), now() + make_interval(secs => GREATEST(p_cap_seconds, 1)))
  ON CONFLICT (mailbox_key) DO UPDATE
    SET cap = EXCLUDED.cap,
        expires_at = EXCLUDED.expires_at;
END;
$fn$;

REVOKE ALL ON FUNCTION public.acquire_imap_connection_lease(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.report_imap_connection_refused(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_imap_connection_lease(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.report_imap_connection_refused(uuid, integer) TO service_role;
GRANT ALL ON public.imap_mailbox_cap_overrides TO service_role;

-- Invoice collection lives in the hosted dashboard. The self-host stack
-- has no collector or invoice records and must never query a hosted workspace.
CREATE OR REPLACE FUNCTION public.invoice_status(p_workspace uuid, p_inbox uuid, p_user uuid)
RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT NULL::jsonb $$;
REVOKE ALL ON FUNCTION public.invoice_status(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_status(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.invoice_auto_allowed(p_workspace uuid, p_inbox uuid, p_user uuid, p_revision uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
REVOKE ALL ON FUNCTION public.invoice_auto_allowed(uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_auto_allowed(uuid,uuid,uuid,uuid) TO service_role;

-- PostgREST caches the schema at startup; tell it to re-read after `make migrate`.
NOTIFY pgrst, 'reload schema';

-- Personal shortcuts require hosted, per-member mailbox visibility.
CREATE OR REPLACE FUNCTION public.personal_inbox_memory(p_workspace uuid,p_user uuid,p_inbox uuid,
  p_action text,p_id uuid default null,p_payload text default null)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('error','unavailable')
$$;
REVOKE ALL ON FUNCTION public.personal_inbox_memory(uuid,uuid,uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.personal_inbox_memory(uuid,uuid,uuid,text,uuid,text) TO service_role;

-- No hosted personal state in the self-hosted stack.
CREATE OR REPLACE FUNCTION public.agent_inbox_context(p_workspace uuid,p_user uuid,p_ids uuid[],
  p_selector text,p_catalog boolean,p_reminders boolean)
RETURNS SETOF jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT '{}'::jsonb WHERE false
$$;
REVOKE ALL ON FUNCTION public.agent_inbox_context(uuid,uuid,uuid[],text,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.agent_inbox_context(uuid,uuid,uuid[],text,boolean,boolean) TO service_role;

ALTER TABLE public.activity_log ADD COLUMN IF NOT EXISTS inbox_context_state text;
ALTER TABLE public.activity_log ADD COLUMN IF NOT EXISTS inbox_context_ms integer;
-- A grant belongs to a single credential. Revoking the grant drops all outstanding approvals.
create table if not exists public.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  api_key_id uuid not null references public.api_keys(id) on delete cascade,
  provider text not null check (provider in ('graph','caldav')),
  account text not null,
  can_write boolean not null default false,
  secret text not null,
  unique(api_key_id, provider, account)
);
create table if not exists public.calendar_reviews (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  payload text not null,
  approved boolean not null default false,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index if not exists calendar_reviews_connection on public.calendar_reviews(connection_id,expires_at);
alter table public.calendar_connections enable row level security;
alter table public.calendar_reviews enable row level security;
revoke all on public.calendar_connections, public.calendar_reviews from public, anon, authenticated;
grant select,insert,update,delete on public.calendar_connections, public.calendar_reviews to service_role;

-- Calendar permissions belong to one key and one provider account. Unselected
-- calendars, including those added later at the provider, have no MCP access.
alter table public.calendar_connections
  add column if not exists calendar_grants jsonb not null default '{}'::jsonb
    check (jsonb_typeof(calendar_grants) = 'object' and not jsonb_path_exists(
      calendar_grants,
      'strict $.* ? (@.type() != "string" || (@ != "availability" && @ != "read" && @ != "write"))'
    )),
  add column if not exists grant_revision uuid not null default gen_random_uuid();

-- Reviews cannot survive losing and regaining authority. Keep credentials and
-- calendar selections intact. Routine OAuth token rotation does not change
-- grant_revision and must not interrupt another user's review.
create or replace function public.calendar_permissions_changed()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.calendar_grants is distinct from new.calendar_grants
      or old.can_write is distinct from new.can_write
      or old.grant_revision is distinct from new.grant_revision
      or old.api_key_id is distinct from new.api_key_id
      or old.workspace_id is distinct from new.workspace_id
      or old.user_id is distinct from new.user_id
      or old.provider is distinct from new.provider
      or old.account is distinct from new.account then
    new.grant_revision := gen_random_uuid();
    delete from public.calendar_reviews where connection_id = old.id;
  end if;
  return new;
end
$$;
revoke all on function public.calendar_permissions_changed() from public, anon, authenticated;
grant execute on function public.calendar_permissions_changed() to service_role;
create or replace trigger calendar_permissions_changed
  before update of calendar_grants, can_write, grant_revision, api_key_id,
    workspace_id, user_id, provider, account on public.calendar_connections
  for each row execute function public.calendar_permissions_changed();

alter table public.calendar_connections
  drop constraint if exists calendar_connections_provider_check,
  add constraint calendar_connections_provider_check check (provider in ('graph','caldav','google'));

-- Per-key address book credentials or encrypted vCard snapshots.
create table if not exists public.address_book_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  api_key_id uuid not null references public.api_keys(id) on delete cascade,
  provider text not null check (provider in ('google','graph','carddav','vcf')),
  label text not null check (char_length(trim(label)) between 1 and 80),
  secret text not null,
  unique(api_key_id, provider, label)
);
alter table public.address_book_connections
  add column if not exists writes boolean not null default false check (provider <> 'vcf' or not writes),
  add column if not exists grant_revision uuid not null default gen_random_uuid();
alter table public.address_book_connections enable row level security;
revoke all on public.address_book_connections from public, anon, authenticated;
grant select, insert, update, delete on public.address_book_connections to service_role;
create table if not exists public.contact_reviews (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.address_book_connections(id) on delete cascade,
  payload text not null,
  approved boolean not null default false,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index if not exists contact_reviews_connection on public.contact_reviews(connection_id,expires_at);
create index if not exists contact_reviews_expiry on public.contact_reviews(expires_at);
alter table public.contact_reviews enable row level security;
revoke all on public.contact_reviews from public, anon, authenticated;
grant select,insert,update,delete on public.contact_reviews to service_role;
-- Operator-only staging controls. Service tokens may read, never modify, policy.
CREATE TABLE IF NOT EXISTS public.calendar_rollout (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  calendar_providers text[] not null default '{}' check (calendar_providers <@
    array['graph','google','fastmail','icloud','migadu','zoho','mailbox','custom']),
  contact_providers text[] not null default '{}' check (contact_providers <@
    array['graph','google','carddav']),
  writes boolean not null default false,
  workspace_ids uuid[]
);
alter table public.calendar_rollout
  add column if not exists contact_imports boolean not null default false,
  add column if not exists contact_writes boolean not null default false,
  add column if not exists google_open boolean not null default false,
  add column if not exists google_workspace_ids uuid[] not null default '{}';
alter table public.calendar_rollout enable row level security;
revoke all on public.calendar_rollout from public, anon, authenticated, service_role;
grant select on public.calendar_rollout to service_role;

-- Token rotation leaves grants intact. Changes of authority invalidate all reviews.
create or replace function public.contact_grant_changed() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.grant_revision := gen_random_uuid();
  delete from public.contact_reviews where connection_id = old.id;
  return new;
end
$$;
revoke all on function public.contact_grant_changed() from public, anon, authenticated, service_role;
create or replace trigger contact_grant_changed before update of
  writes, grant_revision, user_id, workspace_id, api_key_id, provider, label
on public.address_book_connections for each row execute function public.contact_grant_changed();

create or replace function public.contact_rollout_changed() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
  update public.address_book_connections set grant_revision = gen_random_uuid() where writes;
  return null;
end
$$;
revoke all on function public.contact_rollout_changed() from public, anon, authenticated, service_role;
create or replace trigger contact_rollout_changed after update of
  enabled, contact_providers, contact_writes, workspace_ids, google_open, google_workspace_ids or delete
on public.calendar_rollout for each row execute function public.contact_rollout_changed();

-- A pause and resume must never reactivate a previously approved change.
-- Rotate the revisions for in-flight confirmations, and remove pending reviews.
create or replace function public.calendar_rollout_changed()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='UPDATE' and new is not distinct from old then return null; end if;
  update public.calendar_connections set grant_revision = gen_random_uuid() where id is not null;
  delete from public.calendar_reviews where id is not null;
  return null;
end
$$;
revoke all on function public.calendar_rollout_changed() from public, anon, authenticated, service_role;
drop trigger if exists calendar_rollout_changed on public.calendar_rollout;
create trigger calendar_rollout_changed
after update of enabled, calendar_providers, writes, workspace_ids, google_open, google_workspace_ids or delete
on public.calendar_rollout for each row execute function public.calendar_rollout_changed();

-- Membership and key transitions also invalidate any confirmation that has
-- already consumed a review but is still checking the provider snapshot.
create or replace function public.invalidate_member_reviews()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.calendar_connections set grant_revision = gen_random_uuid()
    where workspace_id = old.workspace_id and user_id = old.user_id;
  update public.address_book_connections set grant_revision = gen_random_uuid()
    where workspace_id = old.workspace_id and user_id = old.user_id;
  return null;
end
$$;
revoke all on function public.invalidate_member_reviews() from public, anon, authenticated, service_role;
create or replace trigger member_left_invalidate_reviews
  after delete on public.workspace_members
  for each row execute function public.invalidate_member_reviews();
create or replace trigger member_changed_invalidate_reviews
  after update of role, user_id, workspace_id on public.workspace_members
  for each row when (
    old.user_id is distinct from new.user_id or old.workspace_id is distinct from new.workspace_id
    or (old.role in ('owner','admin','member') and new.role not in ('owner','admin','member'))
  ) execute function public.invalidate_member_reviews();

create or replace function public.invalidate_key_reviews()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is distinct from new.deleted_at
      or old.created_by is distinct from new.created_by
      or old.workspace_id is distinct from new.workspace_id
      or old.directory_grant is distinct from new.directory_grant then
    update public.calendar_connections set grant_revision = gen_random_uuid()
      where api_key_id = old.id;
  end if;
  update public.address_book_connections set grant_revision = gen_random_uuid()
    where api_key_id = old.id;
  return null;
end
$$;
revoke all on function public.invalidate_key_reviews() from public, anon, authenticated, service_role;
create or replace trigger key_changed_invalidate_reviews
  after update of deleted_at, created_by, workspace_id, directory_grant, scopes on public.api_keys
  for each row when (
    old.deleted_at is distinct from new.deleted_at
    or old.created_by is distinct from new.created_by
    or old.workspace_id is distinct from new.workspace_id
    or old.directory_grant is distinct from new.directory_grant
    or (old.scopes @> array['manage:contacts'] and not new.scopes @> array['manage:contacts'])
  ) execute function public.invalidate_key_reviews();

-- Workspace audit events for confirmed calendar changes. No browser reads
-- or writes on self-host installations. Service role inserts only.
CREATE TABLE IF NOT EXISTS public.workspace_audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_user_id uuid references public.users(id) on delete set null,
  kind text not null check (kind in (
    'invite_sent',
    'invite_cancelled',
    'invite_accepted',
    'member_removed',
    'member_left',
    'role_changed',
    'inbox_visibility_changed',
    'recipient_rule_changed',
    'approval_window_changed',
    'ownership_transferred',
    'inbox_access_changed',
    'inbox_made_personal',
    'fanout_limit_changed',
    'approval_decided',
    'slack_approvals_changed',
    'mail_settings_changed',
    'calendar_connected',
    'calendar_reconnected',
    'calendar_permissions_changed',
    'calendar_disconnected',
    'calendar_approved',
    'calendar_rejected',
    'address_book_connected',
    'contact_approved',
    'contact_rejected',
    'contact_created',
    'contact_updated',
    'contact_deleted',
    'address_book_disconnected',
    'calendar_event_created',
    'calendar_event_updated',
    'calendar_event_rescheduled',
    'calendar_event_cancelled',
    'calendar_rsvp_saved'
  )),
  target text check (target is null or length(target) <= 320),
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 16384),
  created_at timestamptz not null default now()
);
alter table public.workspace_audit_events enable row level security;
revoke all on public.workspace_audit_events from public, anon, authenticated, service_role;
grant insert on public.workspace_audit_events to service_role;
-- The schedule and its review share an id. Inserting the encrypted approval
-- and retiring the claimed, unsent original must commit or roll back together.
ALTER TABLE public.send_approvals DROP CONSTRAINT IF EXISTS send_approvals_hold_reason_check;
ALTER TABLE public.send_approvals ADD CONSTRAINT send_approvals_hold_reason_check
  CHECK (hold_reason IS NULL OR hold_reason IN ('recipient_rule','schedule_review'));

CREATE OR REPLACE FUNCTION public.retire_reviewed_schedule() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.scheduled_sends SET status='cancelled', retry_after=NULL, updated_at=now(),
    error_detail='Moved to Approvals for human review. Nothing was sent.'
  WHERE id=NEW.id AND workspace_id=NEW.workspace_id AND inbox_id=NEW.inbox_id
    AND created_by IS NOT DISTINCT FROM NEW.requested_by
    AND status='sending' AND handed_off_at IS NULL AND sent_at IS NULL
    AND NEW.operation='schedule_create' AND NEW.status='pending' AND NEW.api_key_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Schedule no longer available for review';
  END IF;
  UPDATE public.activity_log SET approval_id=NEW.id, scheduled_send_id=NULL
  WHERE scheduled_send_id=NEW.id AND workspace_id=NEW.workspace_id AND inbox_id=NEW.inbox_id
    AND tool_name='schedule_create' AND approval_id IS NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.retire_reviewed_schedule() FROM PUBLIC;
DROP TRIGGER IF EXISTS retire_reviewed_schedule ON public.send_approvals;
CREATE TRIGGER retire_reviewed_schedule AFTER INSERT ON public.send_approvals
  FOR EACH ROW WHEN (NEW.hold_reason='schedule_review')
  EXECUTE FUNCTION public.retire_reviewed_schedule();

-- Hosted internal rollout only. Self-hosted installations have no staff directory.
CREATE OR REPLACE FUNCTION public.cleanup_internal_owner(p_workspace_id uuid, p_owner_id uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

-- ------------------------------------------------------------
-- Newsletters (20261227100000). Off on self-hosted installs: the switch row is
-- created disabled and there is no dispatcher. The server still reads these, so
-- they have to exist.
-- ------------------------------------------------------------
-- ------------------------------------------------------------
-- 1. The switch
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.newsletter_rollout (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  -- NULL: every workspace. A list: only these. Empty: none.
  workspace_ids uuid[] default '{}',
  -- Wins over everything above.
  blocked_workspace_ids uuid[] not null default '{}',
  platforms text[] not null default '{}' check (platforms <@
    array['mailchimp','brevo','mailerlite','mailjet','practice']),
  -- false: every account is drafts only, whatever the customer picked.
  scheduling boolean not null default false,
  -- newsletter_unsubscribe. Needs the privacy policy to name it first.
  removals boolean not null default false,
  -- ChatGPT lists new tools only once OpenAI has reviewed them.
  chatgpt boolean not null default false
);
comment on table public.newsletter_rollout is
  'One row that decides who has newsletters. Changed by an operator in SQL; the service role can only read it.';
alter table public.newsletter_rollout enable row level security;
revoke all on public.newsletter_rollout from public, anon, authenticated, service_role;
grant select on public.newsletter_rollout to service_role;

-- A fresh database starts with newsletters off.
insert into public.newsletter_rollout (id) values (true) on conflict (id) do nothing;

-- ------------------------------------------------------------
-- 2. A connected platform account
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.newsletter_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  connected_by uuid references public.users(id) on delete set null,
  platform text not null check (platform in ('mailchimp','brevo','mailerlite','mailjet','practice')),
  -- The platform's own account id and name.
  account_id text not null check (char_length(account_id) between 1 and 200),
  account_name text not null check (char_length(account_name) between 1 and 200),
  -- The sign-in or key, AES-256-GCM like every other stored token.
  secret text not null,
  status text not null default 'active' check (status in ('active','expired')),
  -- What the customer allows: false saves drafts only.
  can_schedule boolean not null default true,
  -- What the platform's plan allows. NULL: it does not say.
  platform_can_schedule boolean,
  platform_plan text,
  -- AI apps the workspace connects later get access too.
  new_apps boolean not null default true,
  time_zone text not null default 'UTC' check (char_length(time_zone) between 1 and 64),
  -- The look and the footer, used in every newsletter.
  business_name text check (char_length(business_name) <= 120),
  postal_address text check (char_length(postal_address) <= 300),
  reason text check (char_length(reason) <= 300),
  logo_url text check (logo_url is null or (logo_url ~ '^https://' and char_length(logo_url) <= 1000)),
  brand_color text check (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$'),
  -- Names and sizes of lists, tags and segments, and the sender addresses.
  -- A copy with an age, because some platforms allow 100 questions an hour.
  overview jsonb,
  overview_at timestamptz,
  -- Changes when the grant changes, so a stale form cannot overwrite a new one.
  revision uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, platform, account_id)
);
comment on table public.newsletter_connections is
  'A newsletter platform account a workspace connected. Service role only; secret is encrypted by the app.';

-- Which AI app may use it. No row: new_apps decides.
CREATE TABLE IF NOT EXISTS public.newsletter_access (
  connection_id uuid not null references public.newsletter_connections(id) on delete cascade,
  api_key_id uuid not null references public.api_keys(id) on delete cascade,
  allowed boolean not null,
  changed_by uuid references public.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  primary key (connection_id, api_key_id)
);
create index if not exists newsletter_access_key_idx on public.newsletter_access (api_key_id);

-- "Everyone on this list agreed to get our newsletter." Asked once per list.
CREATE TABLE IF NOT EXISTS public.newsletter_list_consents (
  connection_id uuid not null references public.newsletter_connections(id) on delete cascade,
  list_id text not null,
  confirmed_by uuid references public.users(id) on delete set null,
  confirmed_at timestamptz not null default now(),
  primary key (connection_id, list_id)
);

-- ------------------------------------------------------------
-- 3. A newsletter made here
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.newsletters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  -- Disconnecting removes the newsletters made here from our side. They stay
  -- on the platform.
  connection_id uuid not null references public.newsletter_connections(id) on delete cascade,
  platform_id text not null check (char_length(platform_id) between 1 and 200),
  edit_url text,
  -- 'scheduling': an approval is being carried out at this moment. It is also
  -- the lock that lets only one approval in.
  status text not null default 'draft'
    check (status in ('draft','waiting','scheduling','scheduled','sending','sent','unknown','gone')),
  subject text not null,
  preview_text text not null default '',
  -- What the AI app wrote, so a small change does not need the whole text again.
  body text not null,
  -- The AI app brought its own HTML. body is then the plain text of it.
  own_html boolean not null default false,
  -- Statements the AI app itself said nobody had told it. Shown, marked, to the
  -- person who approves.
  unconfirmed text[] not null default '{}' check (cardinality(unconfirmed) <= 20),
  language text not null default 'en' check (char_length(language) between 2 and 35),
  list_id text not null,
  list_name text not null,
  part_id text,
  part_name text,
  people integer check (people is null or people >= 0),
  from_name text not null,
  from_email text not null,
  reply_to text not null,
  -- One of three things:
  --   * a 64-character fingerprint of the draft as we last saw it at the
  --     platform. A different one there now means somebody edited it there;
  --   * 'writing:<random>:<fingerprint before>' while somebody is writing to the
  --     draft (since updated_at). The random part makes it a lock;
  --   * 'written:<random>:<fingerprint before>' when our last write has not been
  --     read back yet. The next look adopts what is there, and tells by the old
  --     fingerprint whether the write arrived.
  platform_hash text not null,
  -- Fingerprint of the logo, colour and footer it was last saved with, so a new
  -- postal address reaches drafts that are already there.
  look_hash text,
  send_at timestamptz,
  sent_at timestamptz,
  totals jsonb,
  totals_at timestamptz,
  -- The last test, and the version it was a test of.
  test_to text,
  test_at timestamptz,
  test_hash text,
  -- When the dispatcher looks at it again. NULL: never.
  next_check_at timestamptz,
  created_by uuid references public.users(id) on delete set null,
  created_by_key uuid references public.api_keys(id) on delete set null,
  app_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (connection_id, platform_id)
);
comment on table public.newsletters is
  'Newsletters made through MCPEmails: the draft lives on the platform, this is what we need to show, compare and follow it.';
create index if not exists newsletters_workspace_idx on public.newsletters (workspace_id, updated_at desc);
create index if not exists newsletters_check_idx on public.newsletters (next_check_at) where next_check_at is not null;

-- ------------------------------------------------------------
-- 4. A request for approval
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.newsletter_requests (
  -- Also the id in https://mcpemails.com/approvals/<id>.
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  connection_id uuid not null references public.newsletter_connections(id) on delete cascade,
  kind text not null default 'send' check (kind in ('send','unsubscribe')),
  newsletter_id uuid references public.newsletters(id) on delete cascade,
  status text not null default 'waiting' check (status in (
    'waiting','scheduling','scheduled','done','rejected','expired','withdrawn','cancelled','failed','unknown')),
  -- What was asked for. The approval page compares all of it with the platform.
  asked_hash text,
  -- Subject, sender and a fingerprint of the text at the time of asking, so the
  -- page can say what changed since.
  asked jsonb not null default '{}'::jsonb,
  -- Fingerprint of what the person approved. "Approved by" is only said while
  -- the platform still holds exactly this.
  approved_hash text,
  list_id text not null,
  list_name text not null,
  part_id text,
  part_name text,
  people integer check (people is null or people >= 0),
  send_at timestamptz,
  expires_at timestamptz not null,
  -- kind 'unsubscribe' only: how far the removal has got, saved after each
  -- person, so a second press and a killed function never report wrong numbers.
  removed integer not null default 0 check (removed >= 0),
  not_found integer not null default 0 check (not_found >= 0),
  -- kind 'unsubscribe' only: who asked to leave, encrypted. Emptied when decided.
  payload text,
  asked_by uuid references public.users(id) on delete set null,
  asked_by_key uuid references public.api_keys(id) on delete set null,
  app_name text,
  decided_by uuid references public.users(id) on delete set null,
  decided_at timestamptz,
  -- The words of whoever rejected it, for the AI app to act on.
  note text check (char_length(note) <= 500),
  -- One word for why the platform said no.
  failure text,
  -- Notices: claimed once each, so nobody gets the same one twice.
  asked_notice_at timestamptz,
  reminder_notice_at timestamptz,
  ended_notice_at timestamptz,
  -- When we noticed that something a person approved is not going out, or was
  -- stopped on the way. Set by the server, never for a cancel made in MCPEmails.
  dropped_at timestamptz,
  -- When the people were told.
  dropped_notice_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint newsletter_requests_send_has_newsletter check (
    (kind = 'send' and newsletter_id is not null and send_at is not null and asked_hash is not null)
    or (kind = 'unsubscribe' and newsletter_id is null and send_at is null))
);
comment on table public.newsletter_requests is
  'One request that a person approves or rejects, signed in, in the browser. Service role only.';
-- Two open requests for one newsletter could schedule it twice.
create unique index if not exists newsletter_requests_one_open
  on public.newsletter_requests (newsletter_id)
  where status in ('waiting','scheduling','unknown');
create index if not exists newsletter_requests_workspace_idx
  on public.newsletter_requests (workspace_id, status, created_at desc);
create index if not exists newsletter_requests_newsletter_idx
  on public.newsletter_requests (newsletter_id, created_at desc);
create index if not exists newsletter_requests_expiry_idx
  on public.newsletter_requests (expires_at) where status = 'waiting';

-- ------------------------------------------------------------
-- 5. The practice platform's memory. Staging and tests only: production never
--    lists 'practice' and the code refuses it there.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.newsletter_practice (
  account_id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['newsletter_connections','newsletter_access','newsletter_list_consents',
                           'newsletters','newsletter_requests','newsletter_practice'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end
$$;

-- ------------------------------------------------------------
-- 7. Requests nobody answered
-- ------------------------------------------------------------
-- A late approval must send nothing, so every decision checks expires_at
-- itself. This only tidies the state up, and is safe to run at any time.
CREATE OR REPLACE FUNCTION public.expire_newsletter_requests()
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_count integer;
begin
  -- A removal still being carried out after ten minutes lost its function. It
  -- goes back to waiting with the people who are left (payload), so it can be
  -- approved again. This must come first: one that is also past its time then
  -- expires below, and no encrypted address is kept forever.
  update public.newsletter_requests r
     set status = 'waiting', decided_by = null, decided_at = null, updated_at = now()
   where r.kind = 'unsubscribe' and r.status = 'scheduling'
     and r.updated_at < now() - interval '10 minutes';

  with ended as (
    update public.newsletter_requests r
       set status = 'expired', payload = null, updated_at = now()
     where r.status = 'waiting' and r.expires_at <= now()
    returning r.newsletter_id
  ), back as (
    update public.newsletters n
       set status = 'draft', send_at = null, updated_at = now()
      from ended e
     where n.id = e.newsletter_id and n.status = 'waiting'
    returning n.id
  )
  select count(*) into v_count from ended;
  return v_count;
end;
$fn$;
revoke all on function public.expire_newsletter_requests() from public, anon, authenticated;
grant execute on function public.expire_newsletter_requests() to service_role;

-- ------------------------------------------------------------
-- 8. Notices: each is claimed by one dispatcher, once
-- ------------------------------------------------------------
-- 'asked'    a request waits for you
-- 'reminder' it still waits, and closes within two hours (a day, when it was
--            asked for more than two days ahead)
-- 'ended'    nobody answered in time, or it was scheduled
-- 'dropped'  it was approved and is not going out, or was stopped on the way;
--            then only this is said, never a late 'scheduled'
CREATE OR REPLACE FUNCTION public.claim_newsletter_notices(p_limit integer default 25)
returns table (request_id uuid, workspace_id uuid, notice text)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 25), 100));
begin
  perform public.expire_newsletter_requests();

  return query
  update public.newsletter_requests r set asked_notice_at = now()
   where r.id in (
     select q.id from public.newsletter_requests q
      where q.status = 'waiting' and q.asked_notice_at is null
        and q.expires_at > now() and q.created_at > now() - interval '1 day'
      order by q.created_at limit v_limit for update skip locked)
  returning r.id, r.workspace_id, 'asked'::text;

  return query
  update public.newsletter_requests r set reminder_notice_at = now()
   where r.id in (
     select q.id from public.newsletter_requests q
      where q.status = 'waiting' and q.reminder_notice_at is null and q.asked_notice_at is not null
        and q.expires_at > now()
        and q.expires_at - now() <= case
              when q.expires_at - q.created_at > interval '2 days' then interval '1 day'
              else interval '2 hours' end
        -- Asked and closing within the same few hours: the first notice is enough.
        and now() - q.created_at > interval '2 hours'
      order by q.expires_at limit v_limit for update skip locked)
  returning r.id, r.workspace_id, 'reminder'::text;

  return query
  update public.newsletter_requests r set ended_notice_at = now()
   where r.id in (
     select q.id from public.newsletter_requests q
      where q.status in ('expired','scheduled') and q.kind = 'send' and q.ended_notice_at is null
        and q.dropped_at is null
        and q.updated_at > now() - interval '1 day'
      order by q.updated_at limit v_limit for update skip locked)
  returning r.id, r.workspace_id, r.status;

  return query
  update public.newsletter_requests r set dropped_notice_at = now()
   where r.id in (
     select q.id from public.newsletter_requests q
      where q.kind = 'send' and q.dropped_at is not null and q.dropped_notice_at is null
        and q.dropped_at > now() - interval '1 day'
      order by q.dropped_at limit v_limit for update skip locked)
  returning r.id, r.workspace_id, 'dropped'::text;
end;
$fn$;
revoke all on function public.claim_newsletter_notices(integer) from public, anon, authenticated;
grant execute on function public.claim_newsletter_notices(integer) to service_role;

-- Newsletters whose state at the platform is due for another look. Claiming
-- moves next_check_at ahead, so two dispatchers never ask about the same one
-- and a crash is retried ten minutes later. Due is next_check_at alone, whatever
-- the status, so a killed approval does not stay in 'scheduling'.
CREATE OR REPLACE FUNCTION public.claim_newsletter_checks(p_limit integer default 20)
returns table (newsletter_id uuid)
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  return query
  update public.newsletters n set next_check_at = now() + interval '10 minutes'
   where n.id in (
     select q.id from public.newsletters q
      where q.next_check_at is not null and q.next_check_at <= now()
      order by q.next_check_at
      limit greatest(1, least(coalesce(p_limit, 20), 50)) for update skip locked)
  returning n.id;
end;
$fn$;
revoke all on function public.claim_newsletter_checks(integer) from public, anon, authenticated;
grant execute on function public.claim_newsletter_checks(integer) to service_role;
-- Staging email watch pilot. Only the worker and the authenticated tool
-- handler use these tables. Persist the filter and mailbox references, never
-- a copy of a matched email, attachment or provider response.
CREATE TABLE IF NOT EXISTS public.email_watches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  api_key_id uuid NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
  inbox_id uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  enabled boolean NOT NULL DEFAULT true,
  filters jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(filters) = 'object' AND octet_length(filters::text) <= 1800),
  cursor jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(cursor) = 'object' AND octet_length(cursor::text) <= 4096),
  last_checked_at timestamptz,
  next_check_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  leased_until timestamptz,
  last_error text CHECK (last_error ~ '^[a-z0-9_]{1,64}$'),
  failures integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  CHECK ((lease_token IS NULL) = (leased_until IS NULL)),
  UNIQUE (api_key_id, inbox_id, filters)
);
CREATE INDEX IF NOT EXISTS email_watches_due ON public.email_watches (next_check_at, id) WHERE enabled;
CREATE INDEX IF NOT EXISTS email_watches_inbox ON public.email_watches (inbox_id);
CREATE INDEX IF NOT EXISTS email_watches_workspace ON public.email_watches (workspace_id);

CREATE TABLE IF NOT EXISTS public.email_watch_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  watch_id uuid NOT NULL REFERENCES public.email_watches(id) ON DELETE CASCADE,
  message_id text NOT NULL CHECK (octet_length(message_id) BETWEEN 1 AND 2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  UNIQUE (watch_id, message_id)
);
CREATE INDEX IF NOT EXISTS email_watch_items_pending
  ON public.email_watch_items (watch_id, created_at, id) WHERE acknowledged_at IS NULL;
CREATE INDEX IF NOT EXISTS email_watch_items_retention
  ON public.email_watch_items (acknowledged_at) WHERE acknowledged_at IS NOT NULL;

ALTER TABLE public.email_watches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_watch_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_watches, public.email_watch_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.email_watches TO service_role;
GRANT UPDATE (enabled, cursor, last_checked_at, next_check_at, lease_token, leased_until, last_error, failures)
  ON public.email_watches TO service_role;
GRANT SELECT, INSERT ON public.email_watch_items TO service_role;
GRANT UPDATE (acknowledged_at) ON public.email_watch_items TO service_role;

-- MCP Events pilot schema parity only. No hosted dispatch cron.
ALTER TABLE public.email_watches
  ADD COLUMN IF NOT EXISTS mcp_subscription_id text UNIQUE CHECK (octet_length(mcp_subscription_id) BETWEEN 1 AND 200),
  DROP CONSTRAINT IF EXISTS email_watches_api_key_id_inbox_id_filters_key;
CREATE UNIQUE INDEX IF NOT EXISTS email_watches_manual ON public.email_watches(api_key_id,inbox_id,filters)
  WHERE mcp_subscription_id IS NULL;

-- callback is the encrypted (destination, signing secret) pair. Never return
-- these fields to the scan worker or the user's manual watch tooling.
CREATE TABLE IF NOT EXISTS public.mcp_event_callbacks (
  watch_id uuid PRIMARY KEY REFERENCES public.email_watches(id) ON DELETE CASCADE,
  callback text NOT NULL CHECK (octet_length(callback) BETWEEN 1 AND 16384),
  previous_callback text,
  rotated_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS mcp_event_expiration ON public.mcp_event_callbacks(expires_at);
ALTER TABLE public.mcp_event_callbacks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_event_callbacks FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.mcp_event_callbacks TO service_role;

ALTER TABLE public.email_watch_items
  ADD COLUMN IF NOT EXISTS event_lease_token uuid,
  ADD COLUMN IF NOT EXISTS event_due_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS event_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS event_status integer;
GRANT UPDATE(event_lease_token,event_due_at,event_attempts,event_status) ON public.email_watch_items TO service_role;
CREATE INDEX IF NOT EXISTS email_watch_event_due ON public.email_watch_items(watch_id,event_due_at,id)
  WHERE acknowledged_at IS NULL;

ALTER TABLE public.mcp_event_callbacks ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;
ALTER TABLE public.email_watch_items
  ADD COLUMN IF NOT EXISTS event_revision bigint,
  ADD COLUMN IF NOT EXISTS event_failed_at timestamptz,
  DROP CONSTRAINT IF EXISTS email_watch_delivery_terminal,
  ADD CONSTRAINT email_watch_delivery_terminal CHECK (
    event_failed_at IS NULL OR
    (acknowledged_at IS NULL AND event_due_at = 'infinity' AND event_lease_token IS NULL)
  );
GRANT UPDATE(event_failed_at,event_revision) ON public.email_watch_items TO service_role;
CREATE INDEX IF NOT EXISTS email_watch_failed_retention ON public.email_watch_items(event_failed_at)
  WHERE event_failed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS email_watch_event_pending ON public.email_watch_items(watch_id)
  WHERE acknowledged_at IS NULL AND event_failed_at IS NULL;

-- An IMAP UID belongs to a particular UIDVALIDITY. Purge references, even
-- acknowledged IDs, atomically with an event watch's new baseline. This
-- trigger grants neither a general DELETE capability nor direct RPC access.
CREATE OR REPLACE FUNCTION public.reset_event_uids()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.email_watch_items WHERE watch_id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.reset_event_uids() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS reset_event_uids ON public.email_watches;
CREATE TRIGGER reset_event_uids AFTER UPDATE OF cursor ON public.email_watches
  FOR EACH ROW WHEN (
    NEW.mcp_subscription_id IS NOT NULL AND
    OLD.cursor->>'uidValidity' <> NEW.cursor->>'uidValidity'
  ) EXECUTE FUNCTION public.reset_event_uids();

-- Serialize all watch creates for a credential. Only actual duplicates may
-- bypass the cap so a new destination cannot reuse a manual watch's slot.
CREATE OR REPLACE FUNCTION public.guard_email_watch()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.enabled <> NEW.enabled THEN
      NEW.lease_token := NULL;
      NEW.leased_until := NULL;
      NEW.next_check_at := now();
    END IF;
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.api_keys k
    WHERE k.id = NEW.api_key_id AND k.workspace_id = NEW.workspace_id
      AND k.deleted_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now())
    FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.inboxes i
      WHERE i.id = NEW.inbox_id AND i.workspace_id = NEW.workspace_id AND i.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'email_watch_invalid_owner' USING ERRCODE = '23503';
  END IF;
  IF (SELECT count(*) FROM public.email_watches w WHERE w.api_key_id = NEW.api_key_id) >= 10
    AND NOT EXISTS (SELECT 1 FROM public.email_watches w
                    WHERE w.api_key_id = NEW.api_key_id AND w.inbox_id = NEW.inbox_id AND w.filters = NEW.filters
                    AND w.mcp_subscription_id IS NOT DISTINCT FROM NEW.mcp_subscription_id)
  THEN
    RAISE EXCEPTION 'email_watch_limit' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_email_watch() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER guard_email_watch BEFORE INSERT OR UPDATE OF enabled ON public.email_watches
  FOR EACH ROW EXECUTE FUNCTION public.guard_email_watch();

CREATE OR REPLACE FUNCTION public.lease_email_watches(p_limit integer DEFAULT 5)
RETURNS SETOF public.email_watches LANGUAGE sql SET search_path = '' AS $$
  UPDATE public.email_watches w
     SET lease_token = gen_random_uuid(), leased_until = now() + interval '120 seconds'
   WHERE w.id IN (
     SELECT q.id FROM public.email_watches q
      WHERE q.enabled AND q.next_check_at <= now() AND (q.leased_until IS NULL OR q.leased_until <= now())
        AND (q.mcp_subscription_id IS NULL OR EXISTS (
          SELECT 1 FROM public.mcp_event_callbacks c WHERE c.watch_id = q.id AND c.expires_at > now()
        ))
      ORDER BY q.next_check_at, q.id
      LIMIT greatest(0, least(coalesce(p_limit, 5), 10)) FOR UPDATE SKIP LOCKED
   )
   RETURNING w.*;
$$;
REVOKE ALL ON FUNCTION public.lease_email_watches(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lease_email_watches(integer) TO service_role;

-- Insert and advance as a single commit. An old worker cannot overwrite a
-- newer lease. A full queue keeps its checkpoint and retries the entire page.
-- Returns number inserted, -1 for a lost lease, -2 for a full queue.
-- Worker size is in credential/mailbox pairs, not filters. Oldest eligible
-- group per inbox wins. Saturated hosts do not block unrelated providers.
CREATE INDEX IF NOT EXISTS email_watch_live_claims ON public.email_watches(leased_until,inbox_id)
  WHERE leased_until IS NOT NULL;
CREATE INDEX IF NOT EXISTS email_watch_event_ready ON public.email_watch_items(event_due_at,id)
  WHERE acknowledged_at IS NULL;
CREATE INDEX IF NOT EXISTS mcp_event_rotation ON public.mcp_event_callbacks(rotated_at)
  WHERE rotated_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS mcp_event_flying ON public.email_watch_items(event_due_at)
  WHERE event_lease_token IS NOT NULL;

CREATE OR REPLACE FUNCTION public.email_watch_candidates()
RETURNS TABLE(mailbox uuid, credential uuid, due timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH busy AS MATERIALIZED (
    SELECT DISTINCT w.inbox_id,
      CASE WHEN i.provider IN ('gmail','outlook') THEN i.provider::text ELSE lower(coalesce(i.imap_host,'imap')) END AS host
    FROM public.email_watches w JOIN public.inboxes i ON i.id=w.inbox_id
    WHERE w.leased_until > now()
  ), oldest AS (
    SELECT DISTINCT ON (w.inbox_id) w.inbox_id,w.api_key_id,w.next_check_at
    FROM public.email_watches w
    WHERE w.enabled AND w.next_check_at <= now() AND (w.leased_until IS NULL OR w.leased_until <= now())
      AND NOT EXISTS (SELECT FROM busy b WHERE b.inbox_id=w.inbox_id)
      AND (w.mcp_subscription_id IS NULL OR EXISTS (
        SELECT FROM public.mcp_event_callbacks c WHERE c.watch_id=w.id AND c.expires_at>now()))
    ORDER BY w.inbox_id,w.next_check_at,w.id
  ), hosts AS (
    SELECT o.*, CASE WHEN i.provider IN ('gmail','outlook') THEN i.provider::text ELSE lower(coalesce(i.imap_host,'imap')) END AS host,
      CASE WHEN i.provider IN ('gmail','outlook') THEN 16 ELSE 8 END AS capacity
    FROM oldest o JOIN public.inboxes i ON i.id=o.inbox_id
  ), ranked AS (
    SELECT h.*, row_number() OVER (PARTITION BY h.host ORDER BY h.next_check_at,h.inbox_id) AS pos
    FROM hosts h
  )
  SELECT r.inbox_id,r.api_key_id,r.next_check_at FROM ranked r
    LEFT JOIN (SELECT host,count(*) n FROM busy GROUP BY host) b ON b.host=r.host
    WHERE r.pos+coalesce(b.n,0)<=r.capacity
    ORDER BY r.next_check_at,r.inbox_id
    LIMIT greatest(0,48-(SELECT count(*) FROM busy));
$$;
REVOKE ALL ON FUNCTION public.email_watch_candidates() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_watch_candidates() TO service_role;

CREATE OR REPLACE FUNCTION public.lease_email_watch_groups(p_limit integer DEFAULT 3)
RETURNS SETOF public.email_watches LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Serialize the short capacity decision, never the mailbox I/O.
  PERFORM pg_advisory_xact_lock(708214,1);
  RETURN QUERY
  WITH picked AS MATERIALIZED (
    SELECT * FROM public.email_watch_candidates() ORDER BY due,mailbox LIMIT greatest(0,least(p_limit,3))
  ), claims AS (
    SELECT w.id FROM public.email_watches w JOIN picked p ON p.mailbox=w.inbox_id AND p.credential=w.api_key_id
      WHERE w.enabled AND w.next_check_at<=now() AND (w.leased_until IS NULL OR w.leased_until<=now())
        AND (w.mcp_subscription_id IS NULL OR EXISTS (
          SELECT FROM public.mcp_event_callbacks c WHERE c.watch_id=w.id AND c.expires_at>now()))
      FOR UPDATE OF w SKIP LOCKED
  )
  UPDATE public.email_watches w SET lease_token=gen_random_uuid(),leased_until=now()+interval '120 seconds'
    FROM claims WHERE claims.id=w.id RETURNING w.*;
END;
$$;
REVOKE ALL ON FUNCTION public.lease_email_watch_groups(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lease_email_watch_groups(integer) TO service_role;
CREATE OR REPLACE FUNCTION public.finish_email_watch(
  p_watch_id uuid, p_lease_token uuid, p_cursor jsonb, p_message_ids text[],
  p_error text DEFAULT NULL, p_more boolean DEFAULT false
)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_added integer := 0;
  v_new text[];
  is_event boolean;
  rebase boolean;
BEGIN
  SELECT mcp_subscription_id IS NOT NULL,
         mcp_subscription_id IS NOT NULL AND cursor->>'uidValidity' <> p_cursor->>'uidValidity'
    INTO is_event, rebase FROM public.email_watches
    WHERE id = p_watch_id AND enabled AND lease_token = p_lease_token AND leased_until > clock_timestamp()
    FOR UPDATE;
  IF NOT FOUND THEN RETURN -1; END IF;

  IF p_error IS NULL THEN
    IF (rebase AND cardinality(p_message_ids) <> 0) OR p_message_ids IS NULL OR cardinality(p_message_ids) > 100 OR array_position(p_message_ids, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'email_watch_invalid_batch' USING ERRCODE = '22023';
    END IF;
    SELECT array_agg(DISTINCT m) INTO v_new FROM unnest(p_message_ids) m
      WHERE NOT EXISTS (SELECT 1 FROM public.email_watch_items i WHERE i.watch_id = p_watch_id AND i.message_id = m);
    IF coalesce(cardinality(v_new),0) + (SELECT count(*) FROM public.email_watch_items
                                         WHERE watch_id = p_watch_id AND acknowledged_at IS NULL AND event_failed_at IS NULL) > 1000 THEN
      p_error := 'queue_full';
      v_added := -2;
    ELSE
      INSERT INTO public.email_watch_items(watch_id, message_id, event_due_at)
        SELECT p_watch_id, m, CASE WHEN is_event THEN now() ELSE 'infinity'::timestamptz END FROM unnest(v_new) m ON CONFLICT (watch_id, message_id) DO NOTHING;
      GET DIAGNOSTICS v_added = ROW_COUNT;
    END IF;
  END IF;

  UPDATE public.email_watches
     SET lease_token = NULL, leased_until = NULL, last_checked_at = now(), last_error = CASE
           WHEN p_error IS NULL AND rebase THEN 'watch_uidvalidity_rebased'
           ELSE p_error END,
         failures = CASE WHEN p_error IS NULL THEN 0 ELSE failures + 1 END,
         cursor = CASE WHEN p_error IS NULL THEN p_cursor ELSE cursor END,
         next_check_at = CASE
           WHEN is_event AND p_error = 'queue_full' THEN now() + interval '1 minute'
           WHEN is_event AND p_error IS NOT NULL THEN now() + interval '1 minute' * least(15,1 << least(failures,4))
           WHEN p_error IS NOT NULL THEN now() + interval '5 minutes' * (1 << least(failures, 6))
           WHEN p_more THEN now()
           -- Schedule from lease start. Five seconds of slack absorbs dispatch jitter.
           WHEN is_event THEN greatest(now(), leased_until - interval '65 seconds')
           ELSE now() + interval '5 minutes'
         END
   WHERE id = p_watch_id;
  RETURN v_added;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_email_watch(uuid,uuid,jsonb,text[],text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_email_watch(uuid,uuid,jsonb,text[],text,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.subscribe_mcp_event(
  p_subscription_id text, p_api_key_id uuid, p_workspace_id uuid, p_inbox_id uuid,
  p_filters jsonb, p_cursor jsonb, p_callback text, p_expires_at timestamptz
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_subscription_id IS NULL OR p_expires_at IS NULL OR p_expires_at <= clock_timestamp()
     OR NOT isfinite(p_expires_at) THEN
    RAISE EXCEPTION 'invalid_subscription' USING ERRCODE = '22023';
  END IF;
  -- Serialize retries, unsubscribe and refresh even before a watch exists.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subscription_id, 0));
  SELECT id INTO v_id FROM public.email_watches
    WHERE mcp_subscription_id = p_subscription_id AND api_key_id = p_api_key_id
      AND workspace_id = p_workspace_id AND inbox_id = p_inbox_id AND filters = p_filters
    FOR UPDATE;
  IF v_id IS NOT NULL THEN
    UPDATE public.mcp_event_callbacks
       SET revision = revision + 1, previous_callback = callback, rotated_at = now(), callback = p_callback, expires_at = p_expires_at
     WHERE watch_id = v_id AND expires_at > clock_timestamp();
    IF FOUND THEN RETURN; END IF;
    -- No replay after expiration: create a fresh checkpoint and queue.
    DELETE FROM public.email_watches WHERE id = v_id;
  END IF;
  INSERT INTO public.email_watches(mcp_subscription_id,api_key_id,workspace_id,inbox_id,filters,cursor)
    VALUES(p_subscription_id,p_api_key_id,p_workspace_id,p_inbox_id,p_filters,p_cursor)
    RETURNING id INTO v_id;
  INSERT INTO public.mcp_event_callbacks(watch_id,callback,expires_at) VALUES(v_id,p_callback,p_expires_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.unsubscribe_mcp_event(p_subscription_id text, p_api_key_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subscription_id, 0));
  DELETE FROM public.email_watches WHERE mcp_subscription_id = p_subscription_id AND api_key_id = p_api_key_id;
END;
$$;

-- event_due_at doubles as the lease deadline. An abandoned claim becomes
-- visible again after 120s. The item UUID is stable across all attempts.
CREATE OR REPLACE FUNCTION public.lease_mcp_events(p_limit integer DEFAULT 5)
RETURNS TABLE(subscription_id text,api_key_id uuid,workspace_id uuid,inbox_id uuid,
  item_id uuid,message_id text,created_at timestamptz,lease_token uuid,
  callback text,previous_callback text,expires_at timestamptz)
LANGUAGE sql SET search_path = '' AS $$
  WITH due AS (
    SELECT i.id FROM public.email_watch_items i
      JOIN public.email_watches w ON w.id = i.watch_id
      JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
     WHERE i.acknowledged_at IS NULL AND i.event_due_at <= now() AND w.enabled AND c.expires_at > now()
     ORDER BY i.event_due_at,i.id
     LIMIT greatest(0,least(coalesce(p_limit,5),30)) FOR UPDATE OF i SKIP LOCKED
  )
  UPDATE public.email_watch_items i
     SET event_revision = c.revision, event_lease_token = gen_random_uuid(), event_due_at = now() + interval '120 seconds'
    FROM due, public.email_watches w JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
   WHERE i.id = due.id AND i.watch_id = w.id
   RETURNING w.mcp_subscription_id,w.api_key_id,w.workspace_id,w.inbox_id,
     i.id,i.message_id,i.created_at,i.event_lease_token,c.callback,
     CASE WHEN c.rotated_at > now() - interval '5 minutes' THEN c.previous_callback END,c.expires_at;
$$;

-- The edge worker also rechecks mailbox permissions and OAuth grant validity
-- before sending. An unsubscribe or expiry while queued invalidates the lease.
CREATE OR REPLACE FUNCTION public.mcp_event_active(p_item_id uuid,p_lease_token uuid)
RETURNS boolean LANGUAGE sql SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.email_watch_items i
      JOIN public.email_watches w ON w.id = i.watch_id
      JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
     WHERE i.id = p_item_id AND i.event_lease_token = p_lease_token
       AND i.event_revision = c.revision AND i.acknowledged_at IS NULL AND i.event_due_at > clock_timestamp()
       AND w.enabled AND c.expires_at > clock_timestamp()
  );
$$;

CREATE OR REPLACE FUNCTION public.finish_mcp_event(p_item_id uuid,p_lease_token uuid,p_status integer)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_watch_id uuid;
  v_revision bigint;
  v_attempt integer;
  v_full boolean;
  v_success boolean := coalesce(p_status BETWEEN 200 AND 299,false);
  v_retry boolean;
BEGIN
  -- Same lock order as a renewal, reset or unsubscribe. Read the current
  -- callback generation after acquiring the watch lock.
  SELECT w.id, w.last_error = 'queue_full' INTO v_watch_id, v_full
    FROM public.email_watches w JOIN public.email_watch_items i ON i.watch_id = w.id
    WHERE i.id = p_item_id AND w.mcp_subscription_id IS NOT NULL AND w.enabled
    FOR UPDATE OF w;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT i.event_revision, i.event_attempts + 1 INTO v_revision, v_attempt
    FROM public.email_watch_items i
    WHERE i.id = p_item_id AND i.event_lease_token = p_lease_token
      AND i.event_due_at > clock_timestamp() AND i.acknowledged_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  -- A failure (including HTTP 410) from the old callback must never stop
  -- the renewed subscription. Retry with the same event ID and new secret.
  IF NOT v_success AND NOT EXISTS (
    SELECT FROM public.mcp_event_callbacks c WHERE c.watch_id = v_watch_id
      AND c.revision = v_revision AND c.expires_at > clock_timestamp()
  ) THEN
    UPDATE public.email_watch_items SET event_lease_token = NULL, event_due_at = now()
      WHERE id = p_item_id;
    RETURN false;
  END IF;
  IF p_status = 410 THEN
    DELETE FROM public.email_watches WHERE id = v_watch_id;
    RETURN FOUND;
  END IF;

  -- 32 attempts over about seven hours. Preserve the final status for
  -- inspection, with the same bounded retention as accepted deliveries.
  v_retry := v_attempt < 32 AND (coalesce(p_status,0) IN (0,408,425,429) OR p_status BETWEEN 500 AND 599);
  UPDATE public.email_watch_items
    SET event_lease_token = NULL, event_attempts = v_attempt, event_status = coalesce(p_status,0),
        event_due_at = CASE WHEN v_retry THEN now() + interval '1 minute' * least(15,1 << least(v_attempt-1,4))
                            ELSE 'infinity'::timestamptz END,
        acknowledged_at = CASE WHEN v_success THEN now() END,
        event_failed_at = CASE WHEN NOT (v_success OR v_retry) THEN now() END
    WHERE id = p_item_id;

  -- Resume a blocked scan immediately when deliveries free space. The
  -- one-minute fallback covers a raced scan or an abandoned worker.
  IF v_full AND NOT v_retry THEN
    UPDATE public.email_watches SET next_check_at = now()
      WHERE id = v_watch_id AND lease_token IS NULL AND next_check_at > now();
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION
  public.subscribe_mcp_event(text,uuid,uuid,uuid,jsonb,jsonb,text,timestamptz),
  public.unsubscribe_mcp_event(text,uuid),public.lease_mcp_events(integer),
  public.mcp_event_active(uuid,uuid),public.finish_mcp_event(uuid,uuid,integer)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
  public.subscribe_mcp_event(text,uuid,uuid,uuid,jsonb,jsonb,text,timestamptz),
  public.unsubscribe_mcp_event(text,uuid),public.lease_mcp_events(integer),
  public.mcp_event_active(uuid,uuid),public.finish_mcp_event(uuid,uuid,integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_mcp_event(
  p_subscription_id text, p_api_key_id uuid, p_workspace_id uuid, p_inbox_id uuid,
  p_filters jsonb, p_callback text, p_expires_at timestamptz
) RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_expires_at IS NULL OR NOT isfinite(p_expires_at) OR p_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'invalid_subscription' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subscription_id, 0));
  SELECT id INTO v_id FROM public.email_watches
    WHERE mcp_subscription_id = p_subscription_id AND api_key_id = p_api_key_id
      AND workspace_id = p_workspace_id AND inbox_id = p_inbox_id AND filters = p_filters AND enabled
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.mcp_event_callbacks
    SET previous_callback = callback, rotated_at = now(), callback = p_callback,
        expires_at = p_expires_at, revision = revision + 1
    WHERE watch_id = v_id AND expires_at > clock_timestamp();
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.refresh_mcp_event(text,uuid,uuid,uuid,jsonb,text,timestamptz)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_mcp_event(text,uuid,uuid,uuid,jsonb,text,timestamptz)
  TO service_role;
