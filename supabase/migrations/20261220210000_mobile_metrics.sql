-- No raw event, subject, session or device rows. Keep separate histograms
-- so the timing of a milestone cannot be cross-tabulated with a chosen task.
create schema mobile_metrics_private;
revoke all on schema mobile_metrics_private from public, anon, authenticated, service_role;
create table mobile_metrics_private.counts (
  day date not null,
  platform text not null check (platform in ('ios','android')),
  event text not null check (event in (
    'consent_granted','sample_started','sample_completed','signup_started',
    'signup_completed','inbox_connected','assistant_connected','activated','review_completed'
  )),
  dimension text not null,
  bucket text not null,
  n bigint not null check (n > 0),
  primary key (day, platform, event, dimension, bucket),
  check (
    (dimension = 'intent' and bucket in ('none','reply','invoice','summary','followup')) or
    (dimension = 'elapsed' and bucket in ('unknown','under_15s','15_29s','30_59s','1_4m','5m_plus'))
  )
);
alter table mobile_metrics_private.counts enable row level security;
revoke all on mobile_metrics_private.counts from public, anon, authenticated, service_role;

create function public.count_mobile_metric(p_platform text, p_event text, p_intent text, p_elapsed text)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
declare today date := (now() at time zone 'UTC')::date;
begin
  -- Shared per-platform ceiling, with no IP or client identifiers. Pair with
  -- an ingress limit. A client can still forge events, even below this limit.
  if p_platform is null or p_platform not in ('ios','android') then return false; end if;
  if public.rate_limit_check('mobile-metrics-v1:' || p_platform, 600, 60000) is not true then
    return false;
  end if;
  insert into mobile_metrics_private.counts as c (day,platform,event,dimension,bucket,n)
    values (today,p_platform,p_event,'intent',p_intent,1),
           (today,p_platform,p_event,'elapsed',p_elapsed,1)
    on conflict (day,platform,event,dimension,bucket) do update set n = c.n + 1;
  return true;
end $$;
revoke all on function public.count_mobile_metric(text,text,text,text) from public, anon, authenticated;
grant execute on function public.count_mobile_metric(text,text,text,text) to service_role;

-- Keep the current UTC day and 89 preceding days. The cleanup runs even
-- when the endpoint is off or no new events are arriving.
select cron.schedule('purge-mobile-metrics','5 0 * * *',
  $job$delete from mobile_metrics_private.counts where day < (now() at time zone 'UTC')::date - 89$job$);
notify pgrst, 'reload schema';
