-- Read-only address-book access is an explicit per-key grant. No contacts,
-- mail headers or calendar credentials are copied into this table.
create table if not exists public.address_book_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  api_key_id uuid not null references public.api_keys(id) on delete cascade,
  provider text not null check (provider in ('google','graph','carddav')),
  label text not null check (char_length(trim(label)) between 1 and 80),
  secret text not null,
  unique(api_key_id, provider, label)
);
alter table public.address_book_connections enable row level security;
revoke all on public.address_book_connections from public, anon, authenticated;
grant select, insert, update, delete on public.address_book_connections to service_role;
