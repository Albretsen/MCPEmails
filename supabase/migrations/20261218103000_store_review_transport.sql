-- Store review accounts are ordinary Auth users. Only the operator can bind a
-- newly created, otherwise empty workspace. Keep the lock through mailbox
-- disconnect and workspace deletion until the user itself is erased.
create schema if not exists private;
create table private.store_review_mailboxes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  workspace_id uuid not null unique,
  inbox_id uuid not null unique,
  address text not null unique check (address in ('apple@store-review.invalid','google@store-review.invalid'))
);
alter table private.store_review_mailboxes enable row level security;
revoke all on private.store_review_mailboxes from public, anon, authenticated, service_role;

create function private.store_review_transport_ok(i public.inboxes) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(i.provider = 'imap' and i.service is null and i.imap_host is null and i.imap_port is null
    and i.imap_username is null and i.oauth_access_token is null and i.oauth_refresh_token is null
    and i.smtp_host = 'sink.store-review.invalid' and i.smtp_port = 465 and i.smtp_security = 'tls'
    and i.smtp_tls and i.visibility = 'private' and (
      (i.deleted_at is null and i.imap_password = 'store-review-no-credential-v1') or
      (i.deleted_at is not null and i.status = 'revoked' and i.imap_password is null)
    ), false)
$$;

create function private.register_store_review_mailbox(u uuid, w uuid, i uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare box public.inboxes;
begin
  -- Run before releasing credentials. Row locks serialize membership and
  -- mailbox creation via the existing user and workspace foreign keys.
  perform 1 from auth.users where id = u and email_confirmed_at is not null for update;
  if not found then raise exception 'Expected a verified reviewer'; end if;
  perform 1 from public.users where id = u and deleted_at is null for update;
  if not found then raise exception 'Expected an active reviewer'; end if;
  perform 1 from public.workspaces where id = w and owner_id = u and plan = 'free' and deleted_at is null for update;
  if not found then raise exception 'Expected a dedicated free workspace'; end if;
  select * into box from public.inboxes where id = i and workspace_id = w and owner_user_id = u
    and status = 'active' and deleted_at is null for update;
  if not found or not private.store_review_transport_ok(box)
    or exists (select from public.inboxes where workspace_id = w and id <> i)
    or exists (select from public.workspaces where owner_id = u and id <> w)
    or not exists (select from public.workspace_members where user_id = u and workspace_id = w and role = 'owner')
    or exists (select from public.workspace_members where (user_id = u) <> (workspace_id = w))
    or exists (select from public.oauth_states where workspace_id = w or user_id = u)
    then raise exception 'Expected an isolated store review mailbox'; end if;
  insert into private.store_review_mailboxes values (u,w,i,box.email_address)
    on conflict (user_id) do nothing;
  if not exists (select from private.store_review_mailboxes where user_id = u and workspace_id = w
    and inbox_id = i and address = box.email_address) then raise exception 'Review registration mismatch'; end if;
end $$;

create function private.guard_store_review_transport() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r private.store_review_mailboxes;
begin
  if tg_table_name = 'inboxes' then
    for r in select * from private.store_review_mailboxes where workspace_id = new.workspace_id
      or inbox_id = new.id or user_id = new.owner_user_id
      or (tg_op = 'UPDATE' and inbox_id = old.id)
    loop
      if tg_op = 'INSERT' or new.workspace_id is distinct from r.workspace_id or new.id is distinct from r.inbox_id
        or new.owner_user_id is distinct from r.user_id or new.email_address is distinct from r.address
        or not private.store_review_transport_ok(new)
        then raise exception 'Review mailbox transport is isolated'; end if;
    end loop;
  elsif tg_table_name = 'workspace_members' then
    if exists (select from private.store_review_mailboxes where (workspace_id = new.workspace_id or user_id = new.user_id)
      and (workspace_id <> new.workspace_id or user_id <> new.user_id or new.role <> 'owner'))
      then raise exception 'Review membership is isolated'; end if;
  elsif tg_table_name = 'workspaces' then
    if exists (select from private.store_review_mailboxes where (workspace_id = new.id or user_id = new.owner_id)
      and (workspace_id <> new.id or user_id <> new.owner_id or new.plan <> 'free'))
      then raise exception 'Review workspace is isolated'; end if;
  elsif tg_table_name = 'oauth_states' then
    if exists (select from private.store_review_mailboxes where workspace_id = new.workspace_id or user_id = new.user_id)
      then raise exception 'Review mailbox cannot authorize a provider'; end if;
  end if;
  return new;
end $$;

revoke all on function private.store_review_transport_ok(public.inboxes),
  private.register_store_review_mailbox(uuid,uuid,uuid), private.guard_store_review_transport()
  from public, anon, authenticated, service_role;

-- AFTER checks the final persisted row, including defaults and other triggers.
create trigger guard_store_review_transport after insert or update on public.inboxes
  for each row execute function private.guard_store_review_transport();
create trigger guard_store_review_transport after insert or update of user_id, workspace_id, role on public.workspace_members
  for each row execute function private.guard_store_review_transport();
create trigger guard_store_review_transport after insert or update of owner_id, id, plan on public.workspaces
  for each row execute function private.guard_store_review_transport();
create trigger guard_store_review_transport after insert or update of workspace_id, user_id on public.oauth_states
  for each row execute function private.guard_store_review_transport();
