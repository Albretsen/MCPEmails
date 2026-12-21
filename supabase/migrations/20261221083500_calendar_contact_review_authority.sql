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
