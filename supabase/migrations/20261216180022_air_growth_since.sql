-- Optional release cutoff uses first assignments only. NULL retains the board window.
create function public.air_growth_since(p_days integer, p_since timestamptz)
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
    where p_since is null or a.first_assigned_at >= p_since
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
      count(*) filter (where early) as active_so_far,
      count(*) filter (where seen <= now() - interval '24 hours') as eligible_day,
      count(*) filter (where seen <= now() - interval '24 hours' and early) as active_day,
      count(*) filter (where seen <= now() - interval '7 days') as eligible_week,
      count(*) filter (where seen <= now() - interval '7 days' and later) as active_week
    from usage group by arm
  )
  select jsonb_object_agg(t.key, to_jsonb(t) || jsonb_build_object(
    'breakdown', case when t.journey then coalesce((select jsonb_agg(breakdown order by dimension,bucket,arm) from breakdown),'[]'::jsonb) end,
    'window_start', greatest(t.started_at,p_since,now() - make_interval(days => least(90,greatest(1,p_days)))),
    'as_of', now(),
    'latest', (select max(seen) from eligible where experiment_key = t.key),
    'rows', coalesce(case when t.key = 'homepage_air_night_v1'
      then (select jsonb_agg(site) from site)
      else (select jsonb_agg(dashboard) from dashboard)
    end, '[]'::jsonb)
  )) from tests t;
$$;
-- Subscription IDs are for the server-only Stripe join.
revoke all on function public.air_growth_since(integer,timestamptz) from public, anon, authenticated;
grant execute on function public.air_growth_since(integer,timestamptz) to service_role;
