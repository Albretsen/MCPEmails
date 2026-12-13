-- ============================================================
-- MCPEmails: short download links for files too large to inline
-- 20261207120000_download_links
-- ============================================================
--
-- Above a host's inline ceiling (ChatGPT about 1 MB, Claude about 10 MB)
-- email_attachment / email_original answer with a one-hour link instead of
-- the bytes. The link is /functions/v1/mcp-server/download-link/<id>; this row
-- says which file the id names. Opening it re-checks the key and fetches the
-- file live from the mailbox: no file content is stored, only the reference.
-- supabase/functions/mcp-server/download-links.ts is the only user.
--
-- RLS on with no policies: only the service role reads or writes. Rows a day
-- past expiry are deleted by the server whenever it makes a new link.
--
-- Idempotent.
-- ============================================================

create table if not exists public.download_links (
  id               text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  api_key_id       uuid not null references public.api_keys(id) on delete cascade,
  inbox_id         uuid not null references public.inboxes(id) on delete cascade,
  message_id       text not null,
  attachment_index integer check (attachment_index is null or attachment_index >= 0),
  content_id       text,
  sha_prefix       text not null check (sha_prefix ~ '^[0-9a-f]{32}$'),
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null
);

create index if not exists download_links_expires_idx on public.download_links (expires_at);

alter table public.download_links enable row level security;
revoke all on public.download_links from anon, authenticated;
