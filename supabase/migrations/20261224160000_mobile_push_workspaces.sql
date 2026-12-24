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
do $migration$
begin
if to_regclass('mobile_push_private.device') is null then return; end if;
set local lock_timeout = '3s';
alter table mobile_push_private.device add column if not exists phone text;
create index if not exists mobile_push_phone on mobile_push_private.device(phone) where phone is not null;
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
