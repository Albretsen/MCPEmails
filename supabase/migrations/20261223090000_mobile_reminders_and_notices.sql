-- Reminders before a held email expires, app icon counts, and one shared path
-- for notices that are not approvals (first kind: a mailbox to reconnect).
--
-- Installs only where the private push queue exists, like 20261218150000.
-- Safe to replay. enqueue_mobile_notice() exists everywhere and answers false
-- without the queue, so callers need no environment check.
--
-- Devices state what they can show when they register. Builds up to 11 send no
-- capabilities, so nothing here ever reaches them.
do $migration$
begin
if to_regclass('mobile_push_private.device') is null or to_regclass('mobile_push_private.quiet') is null then return; end if;
set local lock_timeout = '3s';

alter table mobile_push_private.device add column if not exists capabilities text[] not null default '{}';

-- 'badge' carries only a silent icon count, at most one waiting per device.
create table if not exists mobile_push_private.notice (
  job uuid primary key default gen_random_uuid(),
  installation uuid not null references mobile_push_private.device on delete cascade,
  kind text not null check (kind in ('expiring','connection','badge')),
  approvals uuid[] not null default '{}',
  inbox uuid references public.inboxes on delete cascade,
  queued_at timestamptz not null default now(),
  due timestamptz not null default now(),
  expires timestamptz not null,
  attempts int not null default 0,
  lease uuid,
  check ((kind = 'expiring') = (cardinality(approvals) > 0)),
  check ((kind = 'connection') = (inbox is not null))
);
create index if not exists mobile_notice_due on mobile_push_private.notice(due);
create index if not exists mobile_notice_installation on mobile_push_private.notice(installation);
create unique index if not exists mobile_notice_badge on mobile_push_private.notice(installation) where kind = 'badge';

-- What was already announced. Outlives the queue row, the push token and the
-- device, so a second cron run or a fresh token cannot announce it again.
-- Notices use the zero installation: one entry per person, whatever the phones.
create table if not exists mobile_push_private.notice_log (
  owner_id uuid not null,
  installation uuid not null,
  kind text not null,
  dedupe text not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, kind, dedupe, installation)
);
alter table mobile_push_private.notice enable row level security;
alter table mobile_push_private.notice_log enable row level security;
revoke all on mobile_push_private.notice, mobile_push_private.notice_log from public, anon, authenticated, service_role;

create or replace function mobile_push_private.ready() returns boolean
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
  if to_regprocedure('mobile_push_private.production_ready()') is not null then
    return mobile_push_private.production_ready();
  end if;
  return public._app_base_url() is not distinct from 'https://staging.mcpemails.com'
    and public._functions_base_url() is not distinct from 'https://wwsstwvvkjfqmuuasecu.supabase.co/functions/v1';
end $$;
revoke all on function mobile_push_private.ready() from public, anon, authenticated, service_role;

-- The quiet period that covers a moment for one mailbox on one phone, or null.
-- Every phone push asks this: approvals, reminders and connection notices.
--
-- It is what the person saved for that mailbox in the app or the web client
-- (push_preferences, minutes after midnight in a named zone). That row decides
-- alone, also when it says "off". The older per-phone table, which no app has
-- ever written, counts only for someone who saved nothing. The web's own rules
-- (inQuietHours in client-api/push/notify.ts) apply: start = end is no period,
-- start > end crosses midnight, and an unreadable zone is not quiet.
create or replace function mobile_push_private.quiet_at(p_installation uuid, p_inbox uuid, p_at timestamptz)
returns tstzrange language plpgsql stable security definer set search_path=pg_catalog as $$
declare
  q record;
  clock timestamp;
  day timestamp;
  minute int;
  first timestamp;
  last timestamp;
begin
  select p.quiet_start::int as start_min, p.quiet_end::int as end_min, p.quiet_timezone as zone into q
    from mobile_push_private.device d
    join public.push_preferences p on p.user_id = d.owner_id and p.inbox_id = p_inbox
    where d.installation = p_installation;
  if not found then
    select start_min, end_min, zone into q from mobile_push_private.quiet
      where installation = p_installation and mailbox = p_inbox;
  end if;
  if not found or q.start_min is null or q.start_min = q.end_min then return null; end if;
  -- Postgres reads these four as fixed offsets, browsers as places with summer time.
  q.zone := case upper(q.zone) when 'CET' then 'Europe/Brussels' when 'MET' then 'Europe/Brussels'
    when 'EET' then 'Europe/Athens' when 'WET' then 'Europe/Lisbon' else q.zone end;
  clock := p_at at time zone q.zone;
  day := date_trunc('day', clock);
  minute := extract(hour from clock)*60 + extract(minute from clock);
  first := day + make_interval(mins => q.start_min);
  last := day + make_interval(mins => q.end_min);
  if q.start_min < q.end_min then
    if minute < q.start_min or minute >= q.end_min then return null; end if;
  elsif minute >= q.start_min then last := last + interval '1 day';
  elsif minute < q.end_min then first := first - interval '1 day';
  else return null;
  end if;
  -- On the night the clocks change, an edge can fall in the missing or the
  -- repeated hour. The period always contains the moment asked about.
  return tstzrange(least(first at time zone q.zone, p_at),
    greatest(last at time zone q.zone, p_at + interval '1 minute'));
exception when others then
  return null;
end $$;
revoke all on function mobile_push_private.quiet_at(uuid,uuid,timestamptz) from public, anon, authenticated, service_role;

-- Same operations as 20261218150000. Only 'quiet', asked before every approval
-- push, now follows quiet_at(). This is what makes it work for build 11.
create or replace function public.mobile_device_alert(p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare
 inst uuid := (p_data->>'installation')::uuid;
 box uuid := (p_data->>'mailbox')::uuid;
 op text := p_data->>'action';
 token text;
 owner_workspace uuid;
begin
 if not mobile_push_private.ready() then raise insufficient_privilege; end if;
 if op='quiet' then
   select d.workspace into owner_workspace from mobile_push_private.outbox o
     join mobile_push_private.device d using(installation)
     where o.job=(p_data->>'job')::uuid and o.lease=(p_data->>'lease')::uuid
       and mobile_push_private.quiet_at(d.installation,box,now()) is not null;
   if not found then return to_jsonb(false); end if;
   -- The alert is skipped for good. The icon count still moves, without a sound.
   perform mobile_push_private.sync_badge(owner_workspace);
   return to_jsonb(true);
 end if;
 select d.ciphertext into token from mobile_push_private.device d
 join auth.sessions s on s.id=d.session_id and s.user_id=d.owner_id
 where d.installation=inst and d.owner_id=(p_data->>'user')::uuid
 and d.workspace=(p_data->>'workspace')::uuid and d.session_id=(p_data->>'session')::uuid
 and d.platform=p_data->>'platform' and d.expires>now() and (s.not_after is null or s.not_after>now())
 for update of d;
 if not found then return null; end if;
 if op='test' then
   update mobile_push_private.device set tested_at=now() where installation=inst
    and (tested_at is null or tested_at<now()-interval '60 seconds');
   if found then return to_jsonb(token); end if;
   return null;
 elsif op='set' then
   delete from mobile_push_private.quiet where installation=inst and mailbox=box;
   if p_data->>'zone' is not null then
     insert into mobile_push_private.quiet values(inst,box,(p_data->>'start')::int,(p_data->>'end')::int,p_data->>'zone');
   end if;
 elsif op<>'get' then return null;
 end if;
 return coalesce((select jsonb_build_object('start',start_min,'end',end_min,'zone',zone)
   from mobile_push_private.quiet where installation=inst and mailbox=box),'{}'::jsonb);
end $function$;
revoke all on function public.mobile_device_alert(jsonb) from public, anon, authenticated;
grant execute on function public.mobile_device_alert(jsonb) to service_role;

-- When to remind. Windows today are 24 hours, or 3, 7 and 14 days.
--   2 days or longer: 24 hours before, the time of day the request arrived.
--   shorter: 2 hours before, or a quarter of the window when that is less.
--   under 20 minutes: never.
-- Quiet hours move it to when they end, if 15 minutes would still be left.
-- Otherwise it comes 10 minutes before they start. In no case sooner than an
-- hour (or half the window) after the request arrived.
create or replace function mobile_push_private.remind_at(
  p_installation uuid, p_inbox uuid, p_created timestamptz, p_expires timestamptz)
returns timestamptz language plpgsql stable security definer set search_path=pg_catalog as $$
declare
  span interval := p_expires - p_created;
  at timestamptz;
  hush tstzrange;
begin
  if span is null or span < interval '20 minutes' then return null; end if;
  at := p_expires - case when span >= interval '48 hours' then interval '24 hours'
    else least(interval '2 hours', span / 4) end;
  hush := mobile_push_private.quiet_at(p_installation, p_inbox, at);
  if hush is null then return at; end if;
  if upper(hush) + interval '15 minutes' <= p_expires then return upper(hush); end if;
  at := lower(hush) - interval '10 minutes';
  if at >= p_created + least(interval '1 hour', span / 2) then return at; end if;
  return null;
end $$;
revoke all on function mobile_push_private.remind_at(uuid,uuid,timestamptz,timestamptz) from public, anon, authenticated, service_role;

-- The same signed, contentless wake as before, now for either queue.
create or replace function mobile_push_private.wake() returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare
  secret text;
  stamp text := floor(extract(epoch from clock_timestamp()))::bigint::text;
begin
  if not mobile_push_private.ready()
    or not (exists(select from mobile_push_private.outbox where due<=now())
      or exists(select from mobile_push_private.notice where due<=now())) then return; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='mobile_push_wake_secret';
  if secret is null or secret !~ '^[a-zA-Z0-9_-]{32,128}$' then return; end if;
  perform net.http_post(
    url := public._app_base_url() || '/api/internal/mobile-push',
    headers := jsonb_build_object('Content-Type','application/json','x-mobile-time',stamp,
      'x-mobile-signature',encode(extensions.hmac('mobile-push:' || stamp,secret,'sha256'),'hex')),
    body := '{}'::jsonb, timeout_milliseconds := 55000);
exception when others then
  raise warning 'Mobile push wake failed; pending work will be retried';
end $$;
revoke all on function mobile_push_private.wake() from public, anon, authenticated, service_role;

-- Refresh the icon count on iPhones of one workspace. Several decisions in a
-- row share one push. A count already being sent is invalidated and sent again.
create or replace function mobile_push_private.sync_badge(p_workspace uuid) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare fresh boolean;
begin
  insert into mobile_push_private.notice(installation,kind,expires)
    select d.installation,'badge',now()+interval '1 hour' from mobile_push_private.device d
    where d.workspace=p_workspace and d.platform='ios' and d.expires>now() and 'badge'=any(d.capabilities)
    order by d.installation
    on conflict (installation) where kind='badge' do nothing;
  fresh := found;
  update mobile_push_private.notice n set lease=null, attempts=0, due=now(), expires=now()+interval '1 hour'
    from mobile_push_private.device d
    where n.kind='badge' and n.lease is not null and d.installation=n.installation and d.workspace=p_workspace;
  if fresh then perform mobile_push_private.wake(); end if;
end $$;
revoke all on function mobile_push_private.sync_badge(uuid) from public, anon, authenticated, service_role;

create or replace function mobile_push_private.approval_left() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if mobile_push_private.ready() then perform mobile_push_private.sync_badge(old.workspace_id); end if;
  return null;
exception when others then
  -- A count is never worth blocking a decision.
  raise warning 'Mobile badge sync failed';
  return null;
end $$;
revoke all on function mobile_push_private.approval_left() from public, anon, authenticated, service_role;
drop trigger if exists mobile_badge_decided on public.send_approvals;
create trigger mobile_badge_decided after update of status on public.send_approvals
  for each row when (old.status='pending' and new.status<>'pending')
  execute function mobile_push_private.approval_left();
drop trigger if exists mobile_badge_deleted on public.send_approvals;
create trigger mobile_badge_deleted after delete on public.send_approvals
  for each row when (old.status='pending')
  execute function mobile_push_private.approval_left();

-- One pass over the pending approvals that expire within two days. Everything
-- a phone should hear about within the next hour goes into a single push.
create or replace function mobile_push_private.queue_reminders() returns void
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if not mobile_push_private.ready()
    or not pg_try_advisory_xact_lock(hashtext('mobile_push_private.queue_reminders')) then return; end if;
  with candidate as materialized (
    select d.installation, d.owner_id, a.id, a.expires_at,
      a.id || '/' || extract(epoch from a.created_at) as dedupe,
      mobile_push_private.remind_at(d.installation, a.inbox_id, a.created_at, a.expires_at) as at
    from public.send_approvals a join mobile_push_private.device d on d.workspace=a.workspace_id
    where a.status='pending' and a.inbox_id is not null
      and a.expires_at > now()+interval '2 minutes' and a.expires_at < now()+interval '49 hours'
      and now() >= a.created_at + least(interval '1 hour', (a.expires_at-a.created_at)/2)
      and d.expires>now() and 'expiring'=any(d.capabilities)
      and mobile_push_private.quiet_at(d.installation, a.inbox_id, now()) is null
      -- Signing in again gives the same person a new installation. An entry
      -- from one that is gone still counts.
      and not exists(select from mobile_push_private.notice_log l
        where l.owner_id=d.owner_id and l.kind='expiring'
          and l.dedupe=a.id || '/' || extract(epoch from a.created_at)
          and (l.installation=d.installation or not exists(
            select from mobile_push_private.device other where other.installation=l.installation and other.owner_id=l.owner_id)))
  ), chosen as (
    select c.* from candidate c
    where c.at <= now()+interval '1 hour'
      and exists(select from candidate first where first.installation=c.installation and first.at<=now())
  ), logged as (
    insert into mobile_push_private.notice_log(owner_id,installation,kind,dedupe)
      select owner_id,installation,'expiring',dedupe from chosen
      on conflict do nothing returning installation,dedupe
  )
  insert into mobile_push_private.notice(installation,kind,approvals,expires)
    select c.installation,'expiring',array_agg(c.id order by c.expires_at,c.id),max(c.expires_at)
    from chosen c join logged using(installation,dedupe) group by c.installation;

  -- Nothing updates a row at the moment it expires, so refresh the counts here.
  perform mobile_push_private.sync_badge(w.workspace_id) from (
    select distinct a.workspace_id from public.send_approvals a
    where a.status='pending' and a.expires_at<=now() and a.expires_at>now()-interval '90 seconds') w;
end $$;
revoke all on function mobile_push_private.queue_reminders() from public, anon, authenticated, service_role;

-- Same job and schedule as before (once a minute), plus the notices.
create or replace function mobile_push_private.maintain() returns void
language plpgsql security definer set search_path=pg_catalog as $$
begin
  delete from mobile_push_private.device d where d.expires<=now() or not exists (
    select from auth.sessions s join public.workspace_members m on m.user_id=s.user_id
    where s.id=d.session_id and s.user_id=d.owner_id and m.workspace_id=d.workspace
      and (s.not_after is null or s.not_after>now()));
  delete from mobile_push_private.outbox where queued_at<now()-interval '5 minutes'
    or (attempts>=4 and due<=now());
  begin
    delete from mobile_push_private.notice where expires<=now() or (attempts>=4 and due<=now());
    if extract(minute from now())=7 then
      delete from mobile_push_private.notice_log where created_at<now()-interval '180 days';
    end if;
    perform mobile_push_private.queue_reminders();
  exception when others then
    -- Approval alerts must go out even if this part fails.
    raise warning 'Mobile reminders failed; retrying next minute';
  end;
  perform mobile_push_private.wake();
end $$;
revoke all on function mobile_push_private.maintain() from public, anon, authenticated, service_role;

-- Registration keeps its guards and rotation handling (20261218150000) and now
-- also stores what the app can show. A build that sends nothing gets nothing,
-- including after a downgrade. Notices waiting out quiet hours survive a new token.
create or replace function public.mobile_push(p_operation text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $register$
declare
  inst uuid;
  schedules mobile_push_private.quiet[];
  waiting mobile_push_private.notice[];
  last_test timestamptz;
  result jsonb;
begin
  if p_operation='register' then
    inst:=(p_data->>'installation')::uuid;
    select d.tested_at into last_test from mobile_push_private.device d
      where d.installation=inst and d.owner_id=(p_data->>'user')::uuid
      and d.session_id=(p_data->>'session')::uuid and d.workspace=(p_data->>'workspace')::uuid
      and d.platform=p_data->>'platform' and d.expires>now()
      and d.fingerprint<>p_data->>'fingerprint' for update;
    if found then
      select array_agg(q) into schedules from mobile_push_private.quiet q where q.installation=inst;
      select array_agg(n) into waiting from mobile_push_private.notice n where n.installation=inst;
    end if;
  end if;
  result:=mobile_push_private.mobile_push(p_operation,p_data);
  if p_operation='register' and result='true'::jsonb then
    update mobile_push_private.device set tested_at=coalesce(last_test,tested_at),
      capabilities=coalesce((select array_agg(value) from jsonb_array_elements_text(
        case when jsonb_typeof(p_data->'capabilities')='array' then p_data->'capabilities' else '[]' end)),'{}')
      where installation=inst and owner_id=(p_data->>'user')::uuid
      and session_id=(p_data->>'session')::uuid and workspace=(p_data->>'workspace')::uuid
      and platform=p_data->>'platform' and fingerprint=p_data->>'fingerprint';
    if not found then raise serialization_failure; end if;
    if schedules is not null then insert into mobile_push_private.quiet select * from unnest(schedules); end if;
    if waiting is not null then
      insert into mobile_push_private.notice select * from unnest(waiting) on conflict do nothing;
      update mobile_push_private.notice set lease=null where installation=inst;
    end if;
  elsif p_operation='claim' and result is not null then
    result:=result || jsonb_build_object('badge',exists(select from mobile_push_private.outbox q
      join mobile_push_private.device d using(installation)
      where q.job=(result->>'job')::uuid and 'badge'=any(d.capabilities)));
  end if;
  return result;
end $register$;
revoke all on function public.mobile_push(text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_push(text,jsonb) to service_role;

-- claim, verify and finish for notices, with the lease rules of mobile_push.
create or replace function public.mobile_notice(p_operation text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog set timezone='UTC' as $$
declare
  n mobile_push_private.notice;
  d mobile_push_private.device;
  items jsonb;
  hush tstzrange;
  gone uuid;
  box uuid;
  person uuid;
begin
  if not mobile_push_private.ready() then raise insufficient_privilege; end if;
  if p_operation='claim' then
    delete from mobile_push_private.notice where expires<=now() or (attempts>=4 and due<=now());
    loop
      select q.* into n from mobile_push_private.notice q join mobile_push_private.device v using(installation)
        where q.due<=now() and v.expires>now() and p_data->'platforms' ? v.platform
        order by q.due limit 1 for update of q skip locked;
      if not found then return null; end if;
      select * into d from mobile_push_private.device where installation=n.installation;
      items := null;
      if n.kind='expiring' then
        -- Quiet hours began before delivery. Forget these, so the next pass can
        -- still pick a time after they end.
        delete from mobile_push_private.notice_log l using public.send_approvals a
          where l.owner_id=d.owner_id and l.installation=d.installation and l.kind='expiring'
            and a.id=any(n.approvals) and a.status='pending'
            and l.dedupe=a.id || '/' || extract(epoch from a.created_at)
            and mobile_push_private.quiet_at(d.installation,a.inbox_id,now()) is not null;
        select jsonb_agg(jsonb_build_object('id',a.id,'createdAt',a.created_at,'revision',a.revision,
            'mailbox',a.inbox_id) order by a.expires_at,a.id) into items
          from public.send_approvals a where a.id=any(n.approvals) and a.workspace_id=d.workspace
            and a.status='pending' and a.inbox_id is not null and a.expires_at>now()
            and mobile_push_private.quiet_at(d.installation,a.inbox_id,now()) is null;
        if items is null then
          delete from mobile_push_private.notice where job=n.job;
          continue;
        end if;
      elsif n.kind='connection' then
        hush := mobile_push_private.quiet_at(d.installation,n.inbox,now());
        if hush is not null then
          if upper(hush) is null or upper(hush)>=n.expires then
            delete from mobile_push_private.notice where job=n.job;
          else
            update mobile_push_private.notice set due=upper(hush), attempts=0, lease=null where job=n.job;
          end if;
          continue;
        end if;
      end if;
      update mobile_push_private.notice set attempts=attempts+1, lease=gen_random_uuid(),
        due=now()+interval '30 seconds',
        approvals=case when items is null then approvals
          else array(select (item->>'id')::uuid from jsonb_array_elements(items) item) end
        where job=n.job returning * into n;
      return jsonb_build_object('job',n.job,'lease',n.lease,'kind',n.kind,'platform',d.platform,
        'userId',d.owner_id,'workspaceId',d.workspace,'mailbox',n.inbox,
        'approvals',coalesce(items,'[]'),
        'ttl',greatest(1,least(3600,floor(extract(epoch from n.expires-now()))))::int,'badge','badge'=any(d.capabilities));
    end loop;
  elsif p_operation='verify' then
    -- The last check before a provider call. Null means do not send.
    -- A connection notice also asks its sender's rule again (20261223110000): an
    -- email may be out by now, or the person may have joined the experiment.
    select q.inbox, v.owner_id into box, person from mobile_push_private.notice q
      join mobile_push_private.device v using(installation)
      where q.job=(p_data->>'job')::uuid and q.lease=(p_data->>'lease')::uuid and q.kind='connection';
    if found then
      if to_regprocedure('public.connection_notice_clear(uuid,uuid,interval)') is null then return null; end if;
      -- 12 hours was the limit when it was queued, and it waits 10 at most.
      if not public.connection_notice_clear(box,person,interval '22 hours') then return null; end if;
    end if;
    return (select to_jsonb(v.ciphertext)
      from mobile_push_private.notice q join mobile_push_private.device v using(installation)
      join auth.sessions s on s.id=v.session_id and s.user_id=v.owner_id
      join public.workspace_members m on m.user_id=v.owner_id and m.workspace_id=v.workspace
      where q.job=(p_data->>'job')::uuid and q.lease=(p_data->>'lease')::uuid and q.due>now()
        and q.expires>now() and v.expires>now() and (s.not_after is null or s.not_after>now())
        and q.kind=any(v.capabilities)
        and case q.kind
          when 'expiring' then exists(select from public.send_approvals a
            where a.id=(p_data->>'id')::uuid and a.id=any(q.approvals) and a.workspace_id=v.workspace
              and a.inbox_id=(p_data->>'mailbox')::uuid and a.revision=(p_data->>'revision')::int
              and a.created_at=(p_data->>'createdAt')::timestamptz and a.status='pending' and a.expires_at>now()
              and mobile_push_private.quiet_at(v.installation,a.inbox_id,now()) is null)
          when 'connection' then exists(select from public.inboxes i
            where i.id=q.inbox and i.workspace_id=v.workspace and i.deleted_at is null and i.parked_at is null
              and mobile_push_private.quiet_at(v.installation,i.id,now()) is null)
          else true end);
  elsif p_operation='finish' then
    delete from mobile_push_private.notice where job=(p_data->>'job')::uuid and lease=(p_data->>'lease')::uuid
      returning installation into gone;
    if found and p_data->>'invalid'='true' then
      delete from mobile_push_private.device where installation=gone;
    end if;
  else raise invalid_parameter_value;
  end if;
  return to_jsonb(true);
end $$;
revoke all on function public.mobile_notice(text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_notice(text,jsonb) to service_role;
end $migration$;

-- Queue one notice for one person, on each of their phones that can show it.
-- True: queued now. False: nothing queued, because of the same p_dedupe earlier
-- for this person and kind, no phone that can show it, no push on this
-- installation, or no access to that mailbox. Only a queued notice uses up
-- p_dedupe (kept for 180 days). The mailbox's health is checked again right
-- before delivery. Quiet hours postpone it, but never past 10 hours: queued at
-- most 12 hours into a break, it stays clear of the first email at 24.
-- Raises only on a bad argument.
create or replace function public.enqueue_mobile_notice(
  p_kind text, p_user uuid, p_workspace uuid, p_inbox uuid, p_dedupe text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
  if p_kind is distinct from 'connection' or p_user is null or p_workspace is null or p_inbox is null
    or p_dedupe is null or length(p_dedupe) not between 1 and 200 then raise invalid_parameter_value; end if;
  if to_regclass('mobile_push_private.notice') is null then return false; end if;
  if not mobile_push_private.ready() then return false; end if;
  if not exists(select from public.inboxes i where i.id=p_inbox and i.workspace_id=p_workspace
      and i.deleted_at is null and i.parked_at is null and public.inbox_visible_to(i.id,p_user))
    or not exists(select from mobile_push_private.device d
      join auth.sessions s on s.id=d.session_id and s.user_id=d.owner_id
      join public.workspace_members m on m.user_id=d.owner_id and m.workspace_id=d.workspace
      where d.owner_id=p_user and d.workspace=p_workspace and d.expires>now()
        and (s.not_after is null or s.not_after>now()) and p_kind=any(d.capabilities)) then return false; end if;
  insert into mobile_push_private.notice_log(owner_id,installation,kind,dedupe)
    values(p_user,'00000000-0000-0000-0000-000000000000',p_kind,p_dedupe) on conflict do nothing;
  if not found then return false; end if;
  insert into mobile_push_private.notice(installation,kind,inbox,expires)
    select d.installation,p_kind,p_inbox,now()+interval '10 hours' from mobile_push_private.device d
    where d.owner_id=p_user and d.workspace=p_workspace and d.expires>now() and p_kind=any(d.capabilities);
  perform mobile_push_private.wake();
  return true;
end $$;
revoke all on function public.enqueue_mobile_notice(text,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.enqueue_mobile_notice(text,uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
