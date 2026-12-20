-- Aggregate snapshots only. All access is through the server after authorization.
create table public.business_watch (
  day date primary key,
  signals jsonb not null,
  message text,
  delivered_at timestamptz,
  checked_at timestamptz not null default now()
);
alter table public.business_watch enable row level security;
revoke all on public.business_watch from public, anon, authenticated;
grant select, insert, update on public.business_watch to service_role;

create function public.business_watch_inputs(cutoff date)
returns jsonb language sql stable security invoker set search_path = '' as $$
with bounds as (
 select cutoff::timestamp at time zone 'UTC' as stop
), cohorts as (
 select w.id,w.acquisition_source src,
   floor(extract(epoch from (stop-w.created_at)-interval '1 microsecond')/86400)::int age,
   w.onboarding_value_activated_at < w.created_at + interval '24 hours' as activated,
   exists(select 1 from public.product_funnel_events e where e.workspace_id=w.id
     and e.stage='checkout_completed' and e.outcome='success'
     and e.occurred_at>=w.created_at and e.occurred_at<w.created_at+interval '168 hours') as paid
 from public.workspaces w cross join bounds where w.created_at>=stop-interval '42 days' and w.created_at<stop
), weeks as (
 select i, count(*) filter(where age between i*7 and i*7+6) signups,
 count(*) filter(where age between i*7+1 and i*7+7) activation_base,
 count(*) filter(where age between i*7+1 and i*7+7 and activated) activated,
 count(*) filter(where age between i*7+7 and i*7+13) conversion_base,
 count(*) filter(where age between i*7+7 and i*7+13 and paid) paid,
 (select count(distinct g.workspace_id) from public.growth_activity_daily g join public.workspaces w on w.id=g.workspace_id
 where g.day between cutoff-7*i-7 and cutoff-7*i-1 and g.value_successes>0
 and w.created_at < (cutoff-35)::timestamp at time zone 'UTC') established,
 (select count(distinct day) from public.growth_activity_daily where day between cutoff-7*i-7 and cutoff-7*i-1) coverage
 from generate_series(0,4) i left join cohorts on true group by i
), channels as (
 select src, count(*) filter(where age<7) recent,count(*) filter(where age>=7)/4.0 baseline
 from cohorts where age<35 and src is not null group by src
)
select jsonb_build_object('weeks',(select jsonb_agg(weeks order by i) from weeks),
 'channels',coalesce((select jsonb_agg(channels order by baseline desc) from channels where baseline>=20),'[]'::jsonb),
 'feedback',(select count(*) from public.cancellation_feedback,bounds where created_at>=stop-interval '7 days' and created_at<stop),
 'switches',(select coalesce(jsonb_agg(distinct subscription_id),'[]'::jsonb) from public.cancellation_feedback,bounds where created_at>=stop-interval '7 days' and created_at<stop and reason='switched_tool'))
$$;
revoke execute on function public.business_watch_inputs(date) from public, anon, authenticated;
grant execute on function public.business_watch_inputs(date) to service_role;
