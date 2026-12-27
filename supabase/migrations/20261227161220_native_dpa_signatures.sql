-- Immutable via the API. The encrypted envelope contains the attestation,
-- identity, agreement digest, timestamp and integrity seal. No mailbox access.
create table public.dpa_signatures (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  version text not null check (length(version) between 1 and 40),
  created_at timestamptz not null,
  encrypted_record text not null check (length(encrypted_record) between 1 and 24576),
  unique (user_id, version)
);
alter table public.dpa_signatures enable row level security;
revoke all on public.dpa_signatures from public, anon, authenticated, service_role;
grant select, insert on public.dpa_signatures to service_role;

create schema if not exists dpa_private;
revoke all on schema dpa_private from public, anon, authenticated, service_role;

-- Serialize inserts against account deletion so a concurrent submission
-- cannot recreate a signing record after an account has been closed.
create function dpa_private.guard_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform 1 from public.users where id = new.user_id and deleted_at is null for update;
    if not found then
      raise exception 'Account unavailable' using errcode = '23503';
    end if;
  else
    delete from public.dpa_signatures where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function dpa_private.guard_account() from public, anon, authenticated, service_role;
create trigger require_active_signer before insert on public.dpa_signatures
  for each row execute function dpa_private.guard_account();
create trigger erase_dpa_on_account_closure after update of deleted_at on public.users
  for each row when (new.deleted_at is not null) execute function dpa_private.guard_account();
