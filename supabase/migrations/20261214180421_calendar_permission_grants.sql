-- Calendar permissions belong to one key and one provider account. Unselected
-- calendars, including those added later at the provider, have no MCP access.
alter table public.calendar_connections
  add column if not exists calendar_grants jsonb not null default '{}'::jsonb
    check (jsonb_typeof(calendar_grants) = 'object' and not jsonb_path_exists(
      calendar_grants,
      'strict $.* ? (@.type() != "string" || (@ != "availability" && @ != "read" && @ != "write"))'
    )),
  add column if not exists grant_revision uuid not null default gen_random_uuid();

-- Do not resurrect an approved operation if access is revoked and restored.
-- Provider-only refresh token rotations leave the selections and approvals alone.
create or replace function public.calendar_permissions_changed()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.calendar_grants is distinct from new.calendar_grants
      or old.can_write is distinct from new.can_write then
    new.grant_revision := gen_random_uuid();
    delete from public.calendar_reviews where connection_id = old.id;
  end if;
  return new;
end
$$;
revoke all on function public.calendar_permissions_changed() from public, anon, authenticated;
grant execute on function public.calendar_permissions_changed() to service_role;
drop trigger if exists calendar_permissions_changed on public.calendar_connections;
create trigger calendar_permissions_changed
  before update of calendar_grants, can_write on public.calendar_connections
  for each row execute function public.calendar_permissions_changed();
