-- Public Air only. Keep assignment history and give each reporting window
-- an immutable first visible exposure. No raw URLs, IPs, or user agents.
create table public.air_site_exposures (
  window_start timestamptz not null,
  subject_id text not null check (subject_id ~ '^[a-f0-9]{32}$'),
  seen_at timestamptz not null default clock_timestamp(),
  device text not null check (device in ('desktop','mobile','tablet','unknown')),
  landing text not null check (landing ~ '^/[a-z0-9/-]{0,180}$'),
  source text not null check (source ~ '^[a-z0-9_]{1,64}$'),
  primary key (window_start,subject_id)
);
alter table public.air_site_exposures enable row level security;
revoke all on public.air_site_exposures from public, anon, authenticated;
grant select,insert on public.air_site_exposures to service_role;

create function public.air_record_visit(p_subject text, p_arm text, p_device text, p_landing text, p_source text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  epoch timestamptz;
  stored text;
begin
  select started_at into epoch from public.experiments
    where key='homepage_air_night_v1' and status='running' and name='Air · Site journey'
    for share;
  if epoch is null then return null; end if;
  stored := public.experiment_assign('homepage_air_night_v1',p_subject,p_arm);
  if stored <> p_arm then raise exception 'Stored Air assignment differs'; end if;
  insert into public.air_site_exposures(window_start,subject_id,device,landing,source)
    values(epoch,p_subject,p_device,p_landing,p_source)
    on conflict (window_start,subject_id) do nothing;
  return stored;
end $$;
revoke all on function public.air_record_visit(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.air_record_visit(text,text,text,text,text) to service_role;

-- Separate assignment clocks. The site reuses the pilot key, so its launch
-- timestamp, not the date of this migration, bounds the new cohort.
create or replace function public.air_growth(p_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with tests as (
    select e.key, e.name = 'Air · Site journey' as journey, e.status, e.started_at, e.concluded_at,
      e.variants -> 0 @> '{"id":"control","weight":50}'::jsonb
        and e.variants -> 1 @> '{"id":"air","weight":50}'::jsonb
        and jsonb_array_length(e.variants) = 2 as fixed_split
    from public.experiments e
    where e.key in ('homepage_air_night_v1', 'air_dashboard_v1')
  ), exposures as (
    select a.experiment_key, a.subject_id, a.variant_id as arm, case when a.first_assigned_at >= t.started_at then a.first_assigned_at
        else v.seen_at end as seen, v.device, v.landing, v.source
    from tests t join public.experiment_assignments a on a.experiment_key = t.key
    left join public.air_site_exposures v on t.journey and v.window_start=t.started_at
      and v.subject_id=a.subject_id
  ), eligible as (
    select a.* from exposures a join tests t on a.experiment_key=t.key
    where a.seen >= t.started_at
      and a.seen >= now() - make_interval(days => least(90,greatest(1,p_days)))
      and a.seen <= least(t.concluded_at, now())
  ), visits as (
    select x.*, t.journey from eligible x join tests t on t.key = x.experiment_key where experiment_key = 'homepage_air_night_v1'
  ), acquired as (
    select distinct on (w.owner_id) v.subject_id, w.owner_id, w.created_at,
      w.onboarding_value_activated_at between w.created_at and w.created_at + interval '7 days' as activated
    from visits v
    join public.experiment_subjects s on s.subject_id = v.subject_id
    join public.workspaces w on w.id = s.workspace_id and w.owner_id = s.user_id
    where w.created_at >= v.seen and w.created_at < case
      -- The reset renames the pilot and stamps started_at in the same transaction.
      when v.journey then v.seen + interval '30 days'
      else date_trunc('day', v.seen, 'UTC') + interval '1 day' end
    order by w.owner_id, v.seen, v.subject_id
  ), site as (
    select v.arm, count(*) as visitors, count(a.owner_id) as signups,
      count(*) filter (where a.activated) as activated,
      count(*) filter (where a.created_at > now() - interval '7 days') as recent,
      coalesce(jsonb_object_agg(b.stripe_subscription_id, a.created_at)
        filter (where b.stripe_subscription_id is not null), '{}'::jsonb) as subscriptions
    from visits v left join acquired a using (subject_id)
    left join public.user_billing b on b.user_id = a.owner_id
    group by v.arm
  ), breakdown as (
    select d.dimension,coalesce(d.bucket,'unknown') as bucket,v.arm,
      count(*) as visitors,count(a.owner_id) as signups,count(*) filter(where a.activated) as activated
    from visits v left join acquired a using(subject_id)
    cross join lateral (values ('device',v.device),('landing',v.landing),('source',v.source)) d(dimension,bucket)
    group by 1,2,3
  ), usage as (
    -- onboardingSubject is the workspace UUID without dashes. Measure from
    -- dashboard exposure even if the workspace was created years earlier.
    select x.arm, x.seen,
      exists (
        select from public.activity_log l where l.workspace_id = x.subject_id::uuid
          and l.created_at >= x.seen and l.created_at < x.seen + interval '24 hours'
          and l.status = 'success' and l.inbox_id is not null and l.tool_name <> 'inbox_list'
      ) as early,
      exists (
        select from public.activity_log l where l.workspace_id = x.subject_id::uuid
          and l.created_at >= x.seen + interval '24 hours' and l.created_at < x.seen + interval '7 days'
          and l.status = 'success' and l.inbox_id is not null and l.tool_name <> 'inbox_list'
      ) as later
    from eligible x where x.experiment_key = 'air_dashboard_v1'
  ), dashboard as (
    select arm, count(*) as assigned,
      count(*) filter (where seen <= now() - interval '24 hours') as eligible_day,
      count(*) filter (where seen <= now() - interval '24 hours' and early) as active_day,
      count(*) filter (where seen <= now() - interval '7 days') as eligible_week,
      count(*) filter (where seen <= now() - interval '7 days' and later) as active_week
    from usage group by arm
  )
  select jsonb_object_agg(t.key, to_jsonb(t) || jsonb_build_object(
    'breakdown', case when t.journey then coalesce((select jsonb_agg(breakdown order by dimension,bucket,arm) from breakdown),'[]'::jsonb) end,
    'latest', (select max(seen) from eligible where experiment_key = t.key),
    'rows', coalesce(case when t.key = 'homepage_air_night_v1'
      then (select jsonb_agg(site) from site)
      else (select jsonb_agg(dashboard) from dashboard)
    end, '[]'::jsonb)
  )) from tests t;
$$;
-- Subscription IDs are for the server-only Stripe join.
revoke all on function public.air_growth(integer) from public, anon, authenticated;
grant execute on function public.air_growth(integer) to service_role;
