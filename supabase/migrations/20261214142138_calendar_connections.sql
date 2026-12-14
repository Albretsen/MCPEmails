-- A grant belongs to a single credential. Revoking the grant drops all outstanding approvals.
create table public.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  api_key_id uuid not null references public.api_keys(id) on delete cascade,
  provider text not null check (provider in ('graph','caldav')),
  account text not null,
  can_write boolean not null default false,
  secret text not null,
  unique(api_key_id, provider, account)
);
create table public.calendar_reviews (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  payload text not null,
  approved boolean not null default false,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index calendar_reviews_connection on public.calendar_reviews(connection_id,expires_at);
alter table public.calendar_connections enable row level security;
alter table public.calendar_reviews enable row level security;
revoke all on public.calendar_connections, public.calendar_reviews from public, anon, authenticated;
grant select,insert,update,delete on public.calendar_connections, public.calendar_reviews to service_role;
