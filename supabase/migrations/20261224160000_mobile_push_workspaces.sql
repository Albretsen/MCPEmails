-- One phone can follow several workspaces.
--
-- The push queue keeps one row per registration, and everything around it
-- (claims, leases, reminders, membership checks) reads the workspace of that
-- row. A phone that follows several workspaces therefore has several rows, each
-- with its own installation id and a fingerprint that includes the workspace.
-- Nothing in the queue changes.
--
-- One rule spanned the whole phone and needs help: a new account on a phone
-- replaced the previous one, through the unique fingerprint. The `phone` column
-- (a hash of the push token alone) keeps that rule.
--
-- Builds 11 and 14 name no workspace and still call mobile_push('register')
-- with the plain fingerprint. Additive. Safe to replay. Without the private
-- queue the function exists but refuses.
--
-- A claim also says whether its row was `followed`. Older builds can open and
-- turn off the default workspace only, so the web app keeps skipping the others
-- for them. It treats a claim without the field the same way.
do $migration$
begin
if to_regclass('mobile_push_private.device') is null then return; end if;
set local lock_timeout = '3s';
alter table mobile_push_private.device add column if not exists phone text;
create index if not exists mobile_push_phone on mobile_push_private.device(phone) where phone is not null;

-- The body of 20261223090000 with two additions: a plain registration ends
-- another sign-in's followed rows on the same phone, and `followed` in a claim.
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
    -- An older build knows one row per phone. Another person, or a new sign-in,
    -- ends what a newer build followed here. Never matches a followed row's own
    -- fingerprint, which includes its workspace.
    delete from mobile_push_private.device where phone=p_data->>'fingerprint' and installation<>inst
      and (owner_id<>(p_data->>'user')::uuid or session_id<>(p_data->>'session')::uuid);
  elsif p_operation='claim' and result is not null then
    result:=result || coalesce((select jsonb_build_object('badge','badge'=any(d.capabilities),'followed',d.phone is not null)
      from mobile_push_private.outbox q join mobile_push_private.device d using(installation)
      where q.job=(result->>'job')::uuid),'{}');
  end if;
  return result;
end $register$;
revoke all on function public.mobile_push(text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_push(text,jsonb) to service_role;

-- The same field on a claimed notice, around the function as it is.
if to_regprocedure('mobile_push_private.mobile_notice(text,jsonb)') is null then
  alter function public.mobile_notice(text,jsonb) set schema mobile_push_private;
  revoke all on function mobile_push_private.mobile_notice(text,jsonb) from public, anon, authenticated, service_role;
end if;
create or replace function public.mobile_notice(p_operation text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $notice$
declare
  result jsonb := mobile_push_private.mobile_notice(p_operation,p_data);
begin
  if p_operation='claim' and result is not null then
    result:=result || coalesce((select jsonb_build_object('followed',d.phone is not null)
      from mobile_push_private.notice n join mobile_push_private.device d using(installation)
      where n.job=(result->>'job')::uuid),'{}');
  end if;
  return result;
end $notice$;
revoke all on function public.mobile_notice(text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_notice(text,jsonb) to service_role;
end $migration$;

create or replace function public.mobile_push_follow(p_data jsonb) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
declare
  inst uuid := (p_data->>'installation')::uuid;
  uid uuid := (p_data->>'user')::uuid;
  sid uuid := (p_data->>'session')::uuid;
  token_hash text := p_data->>'phone';
begin
  if to_regclass('mobile_push_private.device') is null then raise insufficient_privilege; end if;
  if token_hash is null or token_hash !~ '^[a-f0-9]{64}$' or token_hash is not distinct from p_data->>'fingerprint'
    then raise invalid_parameter_value; end if;
  -- Keeps every guard of a registration: a live session and live membership.
  perform public.mobile_push('register', p_data - 'phone');
  update mobile_push_private.device set phone=token_hash where installation=inst and owner_id=uid and session_id=sid;
  if not found then raise serialization_failure; end if;
  -- The plain fingerprint is a row from an older build on this phone.
  delete from mobile_push_private.device where installation<>inst and (fingerprint=token_hash
    or (phone=token_hash and (owner_id<>uid or session_id<>sid)));
  return true;
end $$;
revoke all on function public.mobile_push_follow(jsonb) from public, anon, authenticated;
grant execute on function public.mobile_push_follow(jsonb) to service_role;
notify pgrst, 'reload schema';
