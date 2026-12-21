-- One request per member and product. Leaving the workspace removes access.
create table public.google_early_access (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null,
  product text not null check (product in ('calendar','contacts')),
  requested_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  foreign key (workspace_id,user_id) references public.workspace_members(workspace_id,user_id) on delete cascade,
  unique (workspace_id,user_id,product)
);
alter table public.google_early_access enable row level security;
revoke all on public.google_early_access from public, anon, authenticated, service_role;
grant select, insert (workspace_id,user_id,product), update (approved_at,approved_by)
  on public.google_early_access to service_role;
notify pgrst, 'reload schema';
