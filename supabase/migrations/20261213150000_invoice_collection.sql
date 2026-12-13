-- The web worker owns all writes. No attachment bytes, subjects or mail bodies.
create table public.invoice_collectors (
  workspace_id uuid primary key references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  config text not null, -- authenticated ciphertext, including confirmed destinations
  enabled boolean not null default false,
  config_version uuid not null default gen_random_uuid(),
  revision uuid not null default gen_random_uuid(),
  checkpoint timestamptz,
  last_scan timestamptz,
  next_run timestamptz,
  job text, -- encrypted bounded scan and provider cursor
  lease_until timestamptz not null default '-infinity',
  error_code text,
  summary_month date
);
create index invoice_due on public.invoice_collectors(next_run) where next_run is not null;
create table public.invoice_documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.invoice_collectors on delete cascade,
  inbox_id uuid not null references public.inboxes on delete cascade,
  source_key text not null,
  fingerprint text not null,
  business_key text,
  payload text not null,
  status text not null check(status in ('ready','review','sent','skipped','duplicate','failed','sending')),
  reason text not null,
  auto_revision uuid,
  deliver_after timestamptz,
  counted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id, source_key)
);
create unique index invoice_one_copy on public.invoice_documents(workspace_id, fingerprint) where status <> 'duplicate';
create index invoice_number on public.invoice_documents(workspace_id,business_key);
create index invoice_queue on public.invoice_documents(workspace_id,auto_revision,deliver_after) where status='ready';
create index invoice_recent on public.invoice_documents(workspace_id,created_at desc,id desc);
create table public.invoice_events (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces on delete cascade,
  event text not null check(event in ('invoice_landing_view','invoice_landing_cta','preview','free_preview','enabled','paused','zip','limit','scan_error','delivery_error','automatic','manual','email','google_drive','onedrive')),
  region text check(region ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now()
);
create index invoice_events_recent on public.invoice_events(created_at,event);
alter table public.invoice_collectors enable row level security;
alter table public.invoice_documents enable row level security;
alter table public.invoice_events enable row level security;
revoke all on public.invoice_collectors, public.invoice_documents, public.invoice_events from public,anon,authenticated;
grant all on public.invoice_collectors, public.invoice_documents, public.invoice_events to service_role;
grant usage,select on sequence public.invoice_events_id_seq to service_role;

-- An inbox may be soft-deleted for weeks before the normal purge.
create function public.forget_invoice_sources() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.invoice_documents where inbox_id=new.id;
  return new;
end $$;
revoke all on function public.forget_invoice_sources() from public,anon,authenticated;
create trigger invoice_disconnect after update of deleted_at on public.inboxes
 for each row when (new.deleted_at is not null) execute function public.forget_invoice_sources();

-- Same entitlement rules as effective_workspace_plan, without relying on auth.uid() in cron.
create function public.invoice_plan(p_workspace uuid) returns text language sql stable set search_path='' as $$
  select case when e.kind='comped_scale' and (e.expires_at is null or e.expires_at>now()) then 'business'
    when w.plan='pro' then 'business' when w.plan='solo' then 'pro'
    when w.plan='personal' or (w.plan='free' and e.kind is distinct from 'comped_scale' and e.referral_personal_until>now()) then 'personal'
    else 'free' end
  from public.workspaces w left join public.user_usage_entitlements e on e.user_id=w.owner_id
  where w.id=p_workspace and w.deleted_at is null
$$;
create function public.invoice_growth(p_days int) returns jsonb language sql stable set search_path='' as $$
  with period as (select now()-make_interval(days=>least(365,greatest(1,p_days))) since),
  events as (select * from public.invoice_events where created_at >= (select since from period)),
  previews as (select workspace_id,min(created_at) first_at from events where event='preview' group by workspace_id),
  docs as (select * from public.invoice_documents where created_at >= (select since from period))
  select jsonb_build_object(
    'events', (select jsonb_object_agg(event,n) from (select event,count(*) n from events group by event) s),
    'regions', (select jsonb_object_agg(region,n) from (select region,count(*) n from events where region is not null and event='invoice_landing_cta' group by region order by n desc limit 5) s),
    'previews', (select count(*) from previews),
    'activated', (select count(*) from previews p where exists(select from events e where e.workspace_id=p.workspace_id and e.event='enabled' and e.created_at>=p.first_at)),
    'paying_after_preview', (select count(*) from previews p join public.workspaces w on w.id=p.workspace_id
      where w.plan in ('personal','solo','pro') and w.deleted_at is null and exists (
        select from events e where e.workspace_id=p.workspace_id and e.event='free_preview' and e.created_at>=p.first_at)),
    'enabled', (select count(*) from public.invoice_collectors where enabled),
    'exporters', (select count(distinct workspace_id) from events where event in ('automatic','manual','zip')),
    'documents', (select count(*) from docs where counted),
    'duplicates', (select count(*) from docs where status='duplicate'),
    'review', (select count(*) from docs where status='review'),
    'stalled', (select count(*) from public.invoice_collectors where enabled and (error_code is not null or next_run<now()-interval '30 minutes'))
  )
$$;
revoke all on function public.invoice_plan(uuid),public.invoice_growth(int) from public,anon,authenticated;
grant execute on function public.invoice_plan(uuid),public.invoice_growth(int) to service_role;

create function public.dispatch_invoice_collection() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text;
begin
  if not exists(select from public.invoice_collectors where next_run<=now() and lease_until<=now()) then return; end if;
  endpoint := public._app_base_url() || '/api/internal/invoices/dispatch';
  select decrypted_secret into secret from vault.decrypted_secrets where name='dispatch_secret' limit 1;
  if nullif(secret,'') is null or endpoint is null then return; end if;
  perform net.http_post(url=>endpoint,headers=>jsonb_build_object('Content-Type','application/json','X-Dispatch-Secret',secret),
    body=>'{}'::jsonb,timeout_milliseconds=>285000);
end $$;
revoke all on function public.dispatch_invoice_collection() from public,anon,authenticated;
select cron.schedule('invoice-collection','* * * * *','select public.dispatch_invoice_collection()');
select cron.schedule('invoice-retention','23 3 * * *',$$
  delete from public.invoice_events where created_at<now()-interval '365 days';
  delete from public.invoice_documents where created_at<now()-interval '365 days';
  delete from public.invoice_collectors c where not exists (
    select from public.workspace_members m where m.workspace_id=c.workspace_id and m.user_id=c.user_id and m.role in ('owner','admin')
  ) or exists(select from public.workspaces w where w.id=c.workspace_id and w.deleted_at is not null);
$$);
-- Changing a destination or pausing must never redirect an existing weekly
-- batch. Surface the old queue for explicit review instead.
create function public.invoice_hold_pending() returns trigger language plpgsql set search_path='' as $$
begin
  update public.invoice_documents set status='review',reason='approval_required',
    auto_revision=null,deliver_after=null,updated_at=now()
  where workspace_id=new.workspace_id and auto_revision=old.revision and status='ready';
  return new;
end $$;
revoke all on function public.invoice_hold_pending() from public,anon,authenticated;
create trigger invoice_settings_changed after update of revision,enabled on public.invoice_collectors
 for each row when (new.revision<>old.revision or (old.enabled and not new.enabled))
 execute function public.invoice_hold_pending();
alter table public.invoice_documents add column free_preview boolean not null default false;
create index invoice_unconfirmed on public.invoice_documents(updated_at) where status='sending';
-- Recovery must also run for collect-only and paused workspaces. Never repeat
-- the send on a timeout, because the destination might already have a copy.
select cron.schedule('invoice-recover-unconfirmed','*/5 * * * *',$$
  update public.invoice_documents set status='failed',reason='delivery_failed',updated_at=now()
   where status='sending' and updated_at < now()-interval '10 minutes';
$$);
