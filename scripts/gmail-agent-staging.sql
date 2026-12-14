-- Manual staging bootstrap ONLY. Never add to migrations or run on production.
-- Verify the target connector/project first. Submit the whole file in one
-- transaction with SET LOCAL gmail_stage.target_ref = 'wwsstwvvkjfqmuuasecu';
-- This is an explicit operator confirmation, not project discovery.
do $guard$
begin
  if current_setting('gmail_stage.target_ref', true) is distinct from 'wwsstwvvkjfqmuuasecu' then
    raise exception 'Gmail staging project confirmation missing';
  end if;
end
$guard$;

create schema if not exists gmail_stage_private;
revoke all on schema gmail_stage_private from public, anon, authenticated, service_role;
grant usage on schema gmail_stage_private to service_role;

create table if not exists gmail_stage_private.requests (
  id uuid primary key default gen_random_uuid(),
  key_id uuid not null references public.api_keys(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members(workspace_id, user_id) on delete cascade,
  task text not null check (task in ('threads','labels','search')),
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','shared','denied')),
  approved_count integer,
  check ((status = 'shared') = (approved_count is not null)),
  check (approved_count between 0 and (case when task = 'labels' then 10000 else 50 end))
);
alter table gmail_stage_private.requests enable row level security;
create index if not exists gmail_stage_by_key on gmail_stage_private.requests(key_id);
create index if not exists gmail_stage_by_owner on gmail_stage_private.requests(user_id,workspace_id);
create index if not exists gmail_stage_by_expiry on gmail_stage_private.requests(expires_at);

-- No access to key hashes, Google credentials, emails or mailbox contents.
-- A key with NULL inbox_ids permits ALL inboxes and is never eligible.
create or replace view gmail_stage_private.eligible_keys with (security_invoker = true) as
select k.id as key_id, k.created_by as user_id, k.workspace_id, k.expires_at as key_expiry
from public.api_keys k
join public.workspaces w on w.id = k.workspace_id and w.owner_id = k.created_by
join public.workspace_members m on m.workspace_id = w.id and m.user_id = w.owner_id and m.role = 'owner'
join auth.users u on u.id = k.created_by
where k.kind is null and k.deleted_at is null and w.deleted_at is null
  and k.scopes = array['review:gmail-staging']::text[] and k.inbox_ids = '{}'::uuid[]
  and (k.expires_at is null or k.expires_at > clock_timestamp())
  and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null
  and u.deleted_at is null and u.is_anonymous is false
  and (u.banned_until is null or u.banned_until <= clock_timestamp());

create or replace view gmail_stage_private.live_requests with (security_invoker = true) as
select r.* from gmail_stage_private.requests r
join gmail_stage_private.eligible_keys k using (key_id,user_id,workspace_id)
where r.expires_at > clock_timestamp();

-- service_role bypasses RLS, so deny direct table and view privileges too.
revoke all on all tables in schema gmail_stage_private from public, anon, authenticated, service_role;

create or replace function gmail_stage_private.start_request(p_key uuid, p_task text)
returns uuid language plpgsql security definer set search_path = '' as $fn$
declare
  owner_id uuid;
  request_id uuid;
begin
  if p_task is null or p_task not in ('threads','labels','search') then return null; end if;
  select k.user_id into owner_id from gmail_stage_private.eligible_keys k where k.key_id = p_key;
  if not found then return null; end if;
  -- Serialize starts across all keys for this owner. Uncollected decisions
  -- consume capacity too. Revalidate after waiting for the lock.
  perform pg_advisory_xact_lock(hashtextextended('gmail_stage:' || owner_id::text, 0));
  if (select count(*) from gmail_stage_private.requests r
      where r.user_id = owner_id and r.expires_at > clock_timestamp()) >= 3 then return null; end if;
  insert into gmail_stage_private.requests(key_id, user_id, workspace_id, task, expires_at)
    select k.key_id, k.user_id, k.workspace_id, p_task, least(k.key_expiry, clock_timestamp() + interval '10 minutes')
    from gmail_stage_private.eligible_keys k where k.key_id = p_key and k.user_id = owner_id
    returning id into request_id;
  return request_id;
end
$fn$;

create or replace function gmail_stage_private.poll_request(p_key uuid, p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  item gmail_stage_private.requests%rowtype;
begin
  -- Lock before eligibility lookup so a waiter sees a committed decision or
  -- a missing row, never a previously consumed count.
  perform 1 from gmail_stage_private.requests where id = p_request and key_id = p_key for update;
  if not found then return null; end if;
  select r.* into item from gmail_stage_private.live_requests r
    where r.id = p_request and r.key_id = p_key;
  if not found then return null; end if;
  if item.status <> 'pending' then
    delete from gmail_stage_private.requests where id = item.id;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('status', item.status, 'task', item.task, 'count', item.approved_count));
end
$fn$;

create or replace function gmail_stage_private.check_request(p_user uuid, p_request uuid, p_task text)
returns boolean language sql security definer set search_path = '' as $fn$
  select exists(select 1 from gmail_stage_private.live_requests
    where id = p_request and user_id = p_user and task = p_task and status = 'pending');
$fn$;

create or replace function gmail_stage_private.decide_request(p_user uuid, p_request uuid, p_count integer)
returns boolean language plpgsql security definer set search_path = '' as $fn$
begin
  perform 1 from gmail_stage_private.requests
    where id = p_request and user_id = p_user and status = 'pending' for update;
  if not found then return false; end if;
  update gmail_stage_private.requests r
    set status = case when p_count is null then 'denied' else 'shared' end,
        approved_count = p_count
    from gmail_stage_private.live_requests x
    where r.id = p_request and r.id = x.id and x.user_id = p_user and x.status = 'pending'
      and (p_count is null or p_count between 0 and (case when x.task = 'labels' then 10000 else 50 end));
  return found;
end
$fn$;

revoke all on all functions in schema gmail_stage_private from public, anon, authenticated, service_role;
grant execute on function gmail_stage_private.start_request(uuid,text),
  gmail_stage_private.poll_request(uuid,uuid), gmail_stage_private.check_request(uuid,uuid,text),
  gmail_stage_private.decide_request(uuid,uuid,integer) to service_role;

create or replace function public.gmail_stage_start(p_key uuid, p_task text)
returns uuid language sql security invoker set search_path = '' as $fn$
  select gmail_stage_private.start_request(p_key,p_task);
$fn$;
create or replace function public.gmail_stage_poll(p_key uuid, p_request uuid)
returns jsonb language sql security invoker set search_path = '' as $fn$
  select gmail_stage_private.poll_request(p_key,p_request);
$fn$;
create or replace function public.gmail_stage_check(p_user uuid, p_request uuid, p_task text)
returns boolean language sql security invoker set search_path = '' as $fn$
  select gmail_stage_private.check_request(p_user,p_request,p_task);
$fn$;
create or replace function public.gmail_stage_decide(p_user uuid, p_request uuid, p_count integer)
returns boolean language sql security invoker set search_path = '' as $fn$
  select gmail_stage_private.decide_request(p_user,p_request,p_count);
$fn$;

revoke all on function public.gmail_stage_start(uuid,text), public.gmail_stage_poll(uuid,uuid),
  public.gmail_stage_check(uuid,uuid,text), public.gmail_stage_decide(uuid,uuid,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.gmail_stage_start(uuid,text), public.gmail_stage_poll(uuid,uuid),
  public.gmail_stage_check(uuid,uuid,text), public.gmail_stage_decide(uuid,uuid,integer) to service_role;

-- Expired or revoked requests are inaccessible immediately. A single named
-- job also purges them physically, including after shortened key lifetimes.
do $cleanup$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('gmail-stage-expire-requests', '* * * * *',
      $job$delete from gmail_stage_private.requests r
        where r.expires_at <= clock_timestamp() or not exists (
          select 1 from gmail_stage_private.eligible_keys k
          where k.key_id = r.key_id and k.user_id = r.user_id and k.workspace_id = r.workspace_id
        )$job$);
  end if;
end
$cleanup$;
