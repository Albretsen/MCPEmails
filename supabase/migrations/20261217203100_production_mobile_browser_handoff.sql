-- A paired browser has one minute to redeem an encrypted access-only grant.
-- No refresh token, URL or browser cookie is stored in this table.
do $managed$
begin
  if public._app_base_url() is distinct from 'https://mcpemails.com'
    or public._functions_base_url() is distinct from 'https://swvaxorwumispmjaaszb.supabase.co/functions/v1'
    or not exists(select from vault.decrypted_secrets where name='mobile_production_handoff' and decrypted_secret='enabled') then return; end if;
  if to_regnamespace('mobile_browser_private') is not null and
      to_regprocedure('mobile_browser_private.production_ready()') is null then
    raise exception 'Refusing to adopt non-production browser grants';
  end if;
  set local lock_timeout = '3s';
  create schema if not exists mobile_browser_private;
  revoke all on schema mobile_browser_private from public, anon, authenticated, service_role;
  create table if not exists mobile_browser_private.grants (
    key_hash text primary key check (key_hash ~ '^[a-f0-9]{64}$'),
    sealed text not null check (length(sealed) between 64 and 8192),
    deadline timestamptz not null default (clock_timestamp() + interval '60 seconds')
  );
  alter table mobile_browser_private.grants enable row level security;
  revoke all on mobile_browser_private.grants from public, anon, authenticated, service_role;
  create index if not exists mobile_browser_deadline on mobile_browser_private.grants(deadline);

  create or replace function mobile_browser_private.production_ready() returns boolean
  language sql stable set search_path=pg_catalog as $$
    select not (public._app_base_url() is distinct from 'https://mcpemails.com'
    or public._functions_base_url() is distinct from 'https://swvaxorwumispmjaaszb.supabase.co/functions/v1'
    or not exists(select from vault.decrypted_secrets where name='mobile_production_handoff' and decrypted_secret='enabled'));
  $$;
  revoke all on function mobile_browser_private.production_ready() from public, anon, authenticated, service_role;

  create or replace function public.mobile_browser_handoff(p_key text, p_sealed text)
  returns text language plpgsql security definer set search_path = pg_catalog as $$
  declare result text;
  begin
    if not mobile_browser_private.production_ready() then return null; end if;
    delete from mobile_browser_private.grants where deadline <= clock_timestamp();
    if p_sealed is not null then
      insert into mobile_browser_private.grants(key_hash, sealed) values (p_key, p_sealed);
      return 'ok';
    end if;
    delete from mobile_browser_private.grants where key_hash=p_key and deadline>clock_timestamp()
      returning sealed into result;
    return result;
  end $$;
  revoke all on function public.mobile_browser_handoff(text,text) from public, anon, authenticated;
  grant execute on function public.mobile_browser_handoff(text,text) to service_role;
  perform cron.schedule('mobile-browser-cleanup', '* * * * *',
    'delete from mobile_browser_private.grants where deadline <= clock_timestamp()');
  notify pgrst,'reload schema';
end $managed$;
