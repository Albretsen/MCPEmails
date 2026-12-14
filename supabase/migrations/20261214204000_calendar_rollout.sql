-- Operator-only staging controls. Service tokens may read, never modify, policy.
create table if not exists public.calendar_rollout (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  calendar_providers text[] not null default '{}' check (calendar_providers <@
    array['graph','google','fastmail','icloud','migadu','zoho','mailbox','custom']),
  contact_providers text[] not null default '{}' check (contact_providers <@
    array['graph','google','carddav']),
  writes boolean not null default false,
  workspace_ids uuid[]
);
alter table public.calendar_rollout enable row level security;
revoke all on public.calendar_rollout from public, anon, authenticated, service_role;
grant select on public.calendar_rollout to service_role;

-- Preserve the existing staging cohort on first install only. Replaying
-- migrations must never override an operator's pause or narrower allowlist.
insert into public.calendar_rollout (id, enabled, writes, calendar_providers, contact_providers)
values (true, true, true,
  array['graph','google','fastmail','icloud','migadu','zoho','mailbox','custom'],
  array['graph','google','carddav'])
on conflict (id) do nothing;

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
after update of enabled, calendar_providers, writes, workspace_ids or delete
on public.calendar_rollout for each row execute function public.calendar_rollout_changed();

-- Expiration is enforced on every decision, including while the job is down.
-- This job bounds retention even for inactive accounts.
create index if not exists calendar_reviews_expiry on public.calendar_reviews(expires_at);
select cron.schedule('calendar-expire-reviews', '*/5 * * * *', $$
  delete from public.calendar_reviews where expires_at <= now()
$$);
