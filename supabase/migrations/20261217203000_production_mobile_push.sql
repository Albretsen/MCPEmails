-- Owner-controlled production installation. Skipped installs require an explicit
-- replay after approval. Removing the Vault switch blocks enqueue, wake and RPCs.
do $production$
begin
if public._app_base_url() is distinct from 'https://mcpemails.com'
  or public._functions_base_url() is distinct from 'https://swvaxorwumispmjaaszb.supabase.co/functions/v1'
  or not exists(select from vault.decrypted_secrets where name='mobile_production_push' and decrypted_secret='enabled')
  or not exists(select from vault.decrypted_secrets where name='mobile_push_wake_secret' and decrypted_secret ~ '^[a-f0-9]{64}$') then return; end if;
if to_regnamespace('mobile_push_private') is not null and
    to_regprocedure('mobile_push_private.production_ready()') is null then
  raise exception 'Refusing to adopt a non-production push queue';
end if;
set local lock_timeout = '3s';
create schema if not exists mobile_push_private;
revoke all on schema mobile_push_private from public, anon, authenticated, service_role;
create table if not exists mobile_push_private.device (
  installation uuid primary key,
  owner_id uuid not null,
  workspace uuid not null,
  session_id uuid not null,
  platform text not null check(platform in ('ios','android')),
  fingerprint text not null unique,
  ciphertext text not null,
  expires timestamptz not null default (now()+interval '30 days')
);
create table if not exists mobile_push_private.outbox (
  job uuid primary key default gen_random_uuid(),
  installation uuid not null references mobile_push_private.device on delete cascade,
  approval uuid not null references public.send_approvals on delete cascade,
  revision int not null,
  created_at timestamptz not null,
  queued_at timestamptz not null default now(),
  due timestamptz not null default now(),
  attempts int not null default 0,
  lease uuid,
  unique(installation, approval, revision, created_at)
);
create index if not exists mobile_push_due on mobile_push_private.outbox(due);
alter table mobile_push_private.device enable row level security;
alter table mobile_push_private.outbox enable row level security;
revoke all on all tables in schema mobile_push_private from public, anon, authenticated, service_role;

create or replace function mobile_push_private.production_ready() returns boolean
language sql stable set search_path=pg_catalog as $$
  select not (public._app_base_url() is distinct from 'https://mcpemails.com'
  or public._functions_base_url() is distinct from 'https://swvaxorwumispmjaaszb.supabase.co/functions/v1'
  or not exists(select from vault.decrypted_secrets where name='mobile_production_push' and decrypted_secret='enabled')
  or not exists(select from vault.decrypted_secrets where name='mobile_push_wake_secret' and decrypted_secret ~ '^[a-f0-9]{64}$'));
$$;
revoke all on function mobile_push_private.production_ready() from public, anon, authenticated, service_role;

-- Wake the worker after commit via pg_net. Only a short-lived HMAC crosses
-- the queue, never the signing secret, bearer, token, or review reference.
create or replace function mobile_push_private.wake() returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare
  secret text;
  stamp text := floor(extract(epoch from clock_timestamp()))::bigint::text;
begin
  if not mobile_push_private.production_ready()
    or not exists(select from mobile_push_private.outbox where due<=now()) then return; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='mobile_push_wake_secret';
  if secret is null or secret !~ '^[a-f0-9]{64}$' then return; end if;
  perform net.http_post(
    url := public._app_base_url() || '/api/internal/mobile-push',
    headers := jsonb_build_object('Content-Type','application/json','x-mobile-time',stamp,
      'x-mobile-signature',encode(extensions.hmac('mobile-push:' || stamp,secret,'sha256'),'hex')),
    body := '{}'::jsonb, timeout_milliseconds := 55000);
exception when others then
  raise warning 'Mobile push wake failed; pending work will be retried';
end $$;
revoke all on function mobile_push_private.wake() from public, anon, authenticated, service_role;

-- Do not add an FK to the managed Auth schema. Session revocation is checked
-- before every dispatch. Clean up expired and revoked installations even
-- when the queue is idle. A lease timeout needs no long-lived Vercel process.
create or replace function mobile_push_private.maintain() returns void
language plpgsql security definer set search_path=pg_catalog as $$
begin
  delete from mobile_push_private.device d where d.expires<=now() or not exists (
    select from auth.sessions s join public.workspace_members m on m.user_id=s.user_id
    where s.id=d.session_id and s.user_id=d.owner_id and m.workspace_id=d.workspace
      and (s.not_after is null or s.not_after>now()));
  delete from mobile_push_private.outbox where queued_at<now()-interval '5 minutes'
    or (attempts>=4 and due<=now());
  perform mobile_push_private.wake();
end $$;
revoke all on function mobile_push_private.maintain() from public, anon, authenticated, service_role;

create or replace function mobile_push_private.enqueue() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  -- Never alert on historical approvals.
  if not mobile_push_private.production_ready() or new.created_at < now()-interval '5 minutes' then return new; end if;
  insert into mobile_push_private.outbox(installation,approval,revision,created_at)
    select d.installation,new.id,new.revision,new.created_at
    from mobile_push_private.device d
    where d.workspace=new.workspace_id and d.expires>now() on conflict do nothing;
  if found then perform mobile_push_private.wake(); end if;
  return new;
exception when others then
  raise warning 'Mobile push enqueue failed';
  return new;
end $$;
revoke all on function mobile_push_private.enqueue() from public, anon, authenticated, service_role;
drop trigger if exists mobile_enqueue_approval on public.send_approvals;
create trigger mobile_enqueue_approval after insert on public.send_approvals
  for each row when (new.status='pending' and new.inbox_id is not null)
  execute function mobile_push_private.enqueue();

-- Service-only operations. Token plaintext is never persisted here.
create or replace function public.mobile_push(p_operation text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog set timezone='UTC' as $$
declare
  inst uuid := (p_data->>'installation')::uuid;
  uid uuid := (p_data->>'user')::uuid;
  sid uuid := (p_data->>'session')::uuid;
  ws uuid := (p_data->>'workspace')::uuid;
  jid uuid := (p_data->>'job')::uuid;
  claim_id uuid := (p_data->>'lease')::uuid;
  assigned uuid;
begin
  if not mobile_push_private.production_ready()
    then raise insufficient_privilege; end if;
  if p_operation='register' then
    if not exists(select from auth.sessions s join public.workspace_members m on m.user_id=s.user_id
      where s.id=sid and s.user_id=uid and m.workspace_id=ws and (s.not_after is null or s.not_after>now()))
      then raise insufficient_privilege; end if;
    delete from mobile_push_private.device where
      ((installation=inst and owner_id=uid) or fingerprint=p_data->>'fingerprint') and
      (installation<>inst or session_id<>sid or workspace<>ws or owner_id<>uid or fingerprint<>p_data->>'fingerprint');
    insert into mobile_push_private.device(installation,owner_id,workspace,session_id,platform,fingerprint,ciphertext)
      values(inst,uid,ws,sid,p_data->>'platform',p_data->>'fingerprint',p_data->>'ciphertext')
      on conflict (installation) do update set expires=excluded.expires
      where device.owner_id=excluded.owner_id and device.session_id=excluded.session_id
        and device.workspace=excluded.workspace and device.fingerprint=excluded.fingerprint;
    if not found then raise serialization_failure; end if;
  elsif p_operation='remove' then
    delete from mobile_push_private.device where installation=inst and owner_id=uid and session_id=sid;
  elsif p_operation='claim' then
    delete from mobile_push_private.device where expires<=now();
    delete from mobile_push_private.outbox where queued_at<now()-interval '5 minutes'
      or (attempts>=4 and due<=now());
    select q.job into assigned from mobile_push_private.outbox q
      join mobile_push_private.device d using(installation)
      where q.due<=now() and p_data->'platforms' ? d.platform
      order by q.due limit 1 for update of q skip locked;
    if not found then return null; end if;
    update mobile_push_private.outbox set attempts=attempts+1, lease=gen_random_uuid(),
      due=now()+interval '30 seconds' where job=assigned returning lease into claim_id;
    return (select jsonb_build_object('job',q.job,'lease',claim_id,'platform',d.platform,
      'userId',d.owner_id,'workspaceId',d.workspace,'id',q.approval,'createdAt',q.created_at,
      'revision',q.revision,'mailbox',a.inbox_id)
      from mobile_push_private.outbox q join mobile_push_private.device d using(installation)
      join public.send_approvals a on a.id=q.approval where q.job=assigned);
  elsif p_operation='verify' then
    return (select to_jsonb(d.ciphertext)
      from mobile_push_private.outbox q join mobile_push_private.device d using(installation)
      join public.send_approvals a on a.id=q.approval
      join auth.sessions s on s.id=d.session_id and s.user_id=d.owner_id
      join public.workspace_members m on m.user_id=d.owner_id and m.workspace_id=d.workspace
      where q.job=jid and q.lease=claim_id and q.due>now() and d.expires>now()
      and q.queued_at>=now()-interval '5 minutes' and (s.not_after is null or s.not_after>now())
      and d.workspace=a.workspace_id and a.inbox_id=(p_data->>'mailbox')::uuid
      and a.revision=q.revision and a.created_at=q.created_at and a.status='pending'
      and (a.expires_at is null or a.expires_at>now()));
  elsif p_operation='finish' then
    delete from mobile_push_private.outbox where job=jid and lease=claim_id returning installation into assigned;
    if found and p_data->>'invalid'='true' then
      delete from mobile_push_private.device where installation=assigned;
    end if;
  else raise invalid_parameter_value;
  end if;
  return to_jsonb(true);
end $$;
revoke all on function public.mobile_push(text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_push(text,jsonb) to service_role;
perform cron.schedule('production-mobile-push-retry', '* * * * *', 'select mobile_push_private.maintain()');
notify pgrst,'reload schema';
end
$production$;
