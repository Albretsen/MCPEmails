-- Only installations with the private mobile push queue support these operations.
do $migration$
begin
if to_regclass('mobile_push_private.device') is null then return; end if;
set local lock_timeout = '3s';
alter table mobile_push_private.device add column if not exists tested_at timestamptz;
create table if not exists mobile_push_private.quiet (
 installation uuid references mobile_push_private.device on delete cascade,
 mailbox uuid references public.inboxes on delete cascade,
 start_min int not null check(start_min between 0 and 1439),
 end_min int not null check(end_min between 0 and 1439 and end_min<>start_min),
 zone text not null,
 primary key(installation,mailbox)
);
alter table mobile_push_private.quiet enable row level security;
revoke all on mobile_push_private.quiet from public, anon, authenticated, service_role;

create or replace function public.mobile_device_alert(p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare
 inst uuid := (p_data->>'installation')::uuid;
 box uuid := (p_data->>'mailbox')::uuid;
 op text := p_data->>'action';
 token text;
begin
 if to_regprocedure('mobile_push_private.production_ready()') is not null then
   if not mobile_push_private.production_ready() then raise insufficient_privilege; end if;
 elsif public._app_base_url() is distinct from 'https://staging.mcpemails.com' then
   raise insufficient_privilege;
 end if;
 if op='quiet' then
   return (select to_jsonb(exists(
     select 1 from mobile_push_private.outbox o
     join mobile_push_private.quiet h using(installation)
     cross join lateral (select now() at time zone h.zone as t) local_clock
     cross join lateral (select extract(hour from t)*60 + extract(minute from t) as m) minutes
     where o.job=(p_data->>'job')::uuid and o.lease=(p_data->>'lease')::uuid and h.mailbox=box
     and case when h.start_min<h.end_min then m>=h.start_min and m<h.end_min
       else m>=h.start_min or m<h.end_min end)));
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

-- Keep the deployment-specific guards, registration and lease invalidation
-- together. A token rotation deletes the old device and cascades its outbox.
-- Restore only preferences from the same live, authenticated installation.
if to_regprocedure('public.mobile_push(text,jsonb)') is not null then
 if to_regprocedure('mobile_push_private.mobile_push(text,jsonb)') is null then
   alter function public.mobile_push(text,jsonb) set schema mobile_push_private;
   revoke all on function mobile_push_private.mobile_push(text,jsonb) from public, anon, authenticated, service_role;
 end if;
 create or replace function public.mobile_push(p_operation text,p_data jsonb) returns jsonb
 language plpgsql security definer set search_path=pg_catalog as $register$
 declare
   inst uuid;
   schedules mobile_push_private.quiet[];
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
     end if;
   end if;
   result:=mobile_push_private.mobile_push(p_operation,p_data);
   if result='true'::jsonb and (last_test is not null or schedules is not null) then
     update mobile_push_private.device set tested_at=last_test
       where installation=inst and owner_id=(p_data->>'user')::uuid
       and session_id=(p_data->>'session')::uuid and workspace=(p_data->>'workspace')::uuid
       and platform=p_data->>'platform' and fingerprint=p_data->>'fingerprint';
     if not found then raise serialization_failure; end if;
     insert into mobile_push_private.quiet select * from unnest(schedules);
   end if;
   return result;
 end $register$;
 revoke all on function public.mobile_push(text,jsonb) from public, anon, authenticated;
 grant execute on function public.mobile_push(text,jsonb) to service_role;
end if;
notify pgrst,'reload schema';
end $migration$;
