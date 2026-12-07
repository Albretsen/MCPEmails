-- ============================================================
-- MCPEmails: cloud storage connections (Google Drive, OneDrive)
-- 20261206213000_cloud_storage_connections
-- ============================================================
--
-- MCPE-33. The `email_save_to_cloud` tool copies an attachment (or the whole
-- .eml) from a mailbox straight into the caller's Google Drive or OneDrive,
-- server side, so the bytes never pass through the AI host. It needs a grant
-- on the storage account that is separate from any mailbox: an IMAP or Yahoo
-- user has no Google or Microsoft mail grant to extend, and widening a Gmail
-- inbox's grant would change that inbox's consent flow.
--
-- One row per (workspace, person, provider). A connection belongs to the
-- person who made it, like a private inbox: the MCP server resolves it from
-- the calling key's creator (`api_keys.created_by`, else the workspace owner),
-- so a teammate's key never writes into somebody else's Drive.
--
-- Scopes: Google `drive.file` (non-sensitive: only files this app creates),
-- plus `openid email` to show which account is connected. Microsoft
-- `Files.ReadWrite offline_access User.Read`.
--
-- Tokens are AES-256-GCM ciphertext, the same format as inboxes.oauth_* (web:
-- src/lib/crypto.ts, mcp-server: storage-crypto.ts).
--
-- RLS on, no policies, no grants to anon/authenticated: only the service role
-- reads or writes. The dashboard routes authenticate the person first and then
-- use the service role, scoped to that person's own rows.
--
-- oauth_states gains the two providers, so the connect flow can store its
-- CSRF nonce exactly as the mailbox flows do.
--
-- Idempotent.
-- ============================================================

create table if not exists public.cloud_storage_connections (
  id                     uuid primary key default gen_random_uuid(),
  workspace_id           uuid not null references public.workspaces(id) on delete cascade,
  user_id                uuid not null references auth.users(id) on delete cascade,
  provider               text not null check (provider in ('google_drive', 'onedrive')),
  account_email          text,
  oauth_access_token     text not null,
  oauth_refresh_token    text not null,
  oauth_token_expires_at timestamptz,
  oauth_scope            text,
  status                 text not null default 'active' check (status in ('active', 'error')),
  last_error             text,
  last_used_at           timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (workspace_id, user_id, provider)
);

create index if not exists cloud_storage_connections_user_idx
  on public.cloud_storage_connections (user_id);

alter table public.cloud_storage_connections enable row level security;
revoke all on public.cloud_storage_connections from anon, authenticated;
grant select, insert, update, delete on public.cloud_storage_connections to service_role;

comment on table public.cloud_storage_connections is
  'MCPE-33: per-person Google Drive / OneDrive grants for email_save_to_cloud. Service role only; tokens are AES-256-GCM ciphertext.';

alter table public.oauth_states
  drop constraint if exists oauth_states_provider_check;

alter table public.oauth_states
  add constraint oauth_states_provider_check
    check (provider in ('gmail', 'outlook', 'fastmail', 'zoho', 'google_drive', 'onedrive'));
