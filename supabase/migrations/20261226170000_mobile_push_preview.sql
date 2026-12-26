-- The subject in a notification for a phone that asks for it, the waiting count
-- for a Home Screen widget, and the name of the assistant behind a request.
--
-- Apple and Google carry every push, so the web app seals the subject with a key
-- only that phone has. The key comes with the registration and is stored like the
-- push token: sealed, in the same row. Signing out, a new push token and lost
-- membership delete that row, and a registration without a key clears it.
--
-- Only the worker that holds a job's lease can read the key, from the `verify`
-- that also releases the token, and only when it asks with `withPreview`. Not for
-- a mailbox whose "Show message details" this person turned off: that setting is
-- about every notification. Server code from before this sends a whole claim back
-- to `verify` and expects the plain token, so what a claim says about the phone
-- has another name (`preview`).
--
-- Additive. Safe to replay, and safe under the old server code. Builds on
-- 20261224160000. Without the private queue only the last function is made.
do $migration$
begin
if to_regclass('mobile_push_private.device') is null then return; end if;
if to_regprocedure('mobile_push_private.mobile_notice(text,jsonb)') is null then
  raise exception 'Apply 20261224160000 first';
end if;
set local lock_timeout = '3s';
alter table mobile_push_private.device add column if not exists preview_key text;

-- The body of 20261224160000 with the key in a registration and in verify, and
-- two more fields in a claim.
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
        case when jsonb_typeof(p_data->'capabilities')='array' then p_data->'capabilities' else '[]' end)),'{}'),
      preview_key=p_data->>'previewKey'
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
    result:=result || coalesce((select jsonb_build_object('badge','badge'=any(d.capabilities),'followed',d.phone is not null,
        'preview',d.preview_key is not null,'widget',d.platform='ios' and d.capabilities @> '{badge,widget}')
      from mobile_push_private.outbox q join mobile_push_private.device d using(installation)
      where q.job=(result->>'job')::uuid),'{}');
  elsif p_operation='verify' and result is not null and p_data->'withPreview'='true'::jsonb then
    result:=coalesce((select jsonb_build_object('token',result,'previewKey',d.preview_key)
      from mobile_push_private.outbox q join mobile_push_private.device d using(installation)
      where q.job=(p_data->>'job')::uuid and q.lease=(p_data->>'lease')::uuid and d.preview_key is not null
        and not exists(select from public.push_preferences p where p.user_id=d.owner_id
          and p.inbox_id=(p_data->>'mailbox')::uuid and p.payload_mode='private')),result);
  end if;
  return result;
end $register$;
revoke all on function public.mobile_push(text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_push(text,jsonb) to service_role;

-- The same around a notice. Only a reminder is about one email's subject.
create or replace function public.mobile_notice(p_operation text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $notice$
declare
  result jsonb := mobile_push_private.mobile_notice(p_operation,p_data);
begin
  if p_operation='claim' and result is not null then
    result:=result || coalesce((select jsonb_build_object('followed',d.phone is not null,
        'preview',d.preview_key is not null,'widget',d.platform='ios' and d.capabilities @> '{badge,widget}')
      from mobile_push_private.notice n join mobile_push_private.device d using(installation)
      where n.job=(result->>'job')::uuid),'{}');
  elsif p_operation='verify' and result is not null and p_data->'withPreview'='true'::jsonb then
    result:=coalesce((select jsonb_build_object('token',result,'previewKey',d.preview_key)
      from mobile_push_private.notice n join mobile_push_private.device d using(installation)
      where n.job=(p_data->>'job')::uuid and n.lease=(p_data->>'lease')::uuid and n.kind='expiring'
        and d.preview_key is not null
        and not exists(select from public.push_preferences p where p.user_id=d.owner_id
          and p.inbox_id=(p_data->>'mailbox')::uuid and p.payload_mode='private')),result);
  end if;
  return result;
end $notice$;
revoke all on function public.mobile_notice(text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_notice(text,jsonb) to service_role;
end $migration$;

-- Who is behind a key: the name somebody gave it, or the app of its OAuth
-- connection and the addresses that prove which app that is. What to call it is
-- decided in apps/web/src/lib/mobile/assistants.ts. A revoked key still answers,
-- because its requests keep their name. The hidden key behind the web mail client
-- does not: a person sent those.
create or replace function public.mobile_assistants(p_workspace uuid,p_keys uuid[])
returns table (id uuid, name text, client_id text, client_name text, redirect_uris text[])
language sql stable security invoker set search_path='' as $$
  select k.id, k.name, g.client_id, coalesce(c.client_name,g.client_name), c.redirect_uris
  from public.api_keys k
  left join lateral (select t.client_id, t.client_name from public.oauth_refresh_tokens t
    where t.api_key_id=k.id order by t.created_at desc limit 1) g on true
  left join public.oauth_clients c on c.client_id=g.client_id
  where k.workspace_id=p_workspace and k.id=any(p_keys) and k.kind is null
$$;
revoke all on function public.mobile_assistants(uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.mobile_assistants(uuid,uuid[]) to service_role;
notify pgrst, 'reload schema';
