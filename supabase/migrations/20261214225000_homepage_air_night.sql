-- Dormant until the release gate AND experiment status are enabled.
insert into public.experiments (key,name,description,status,variants,retention_goal,retention_window_days)
values ('homepage_air_night_v1','Homepage · Air','English homepage. Visible daily visitors, first value within 7 days and new MRR per 1,000. Fixed 50/50 split.',
'draft','[{"id":"control","label":"Original","weight":50},{"id":"air","label":"Air","weight":50}]'::jsonb,'value_activation',7)
on conflict (key) do nothing;

-- Only the operator board sees the subscription keys used to join cached
-- Stripe figures. Never send account or anonymous visitor IDs to the browser.
create or replace function public.homepage_air_growth(p_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with visits as (
    select a.subject_id, a.variant_id, a.first_assigned_at as seen
    from public.experiment_assignments a
    where a.experiment_key = 'homepage_air_night_v1'
      and a.first_assigned_at >= now() - make_interval(days => least(90,greatest(1,p_days)))
  ), acquired as (
    select distinct on (w.owner_id) v.subject_id, w.owner_id, w.created_at,
      w.onboarding_value_activated_at between w.created_at and w.created_at + interval '7 days' as activated
    from visits v
    join public.experiment_subjects s on s.subject_id = v.subject_id
    join public.workspaces w on w.id = s.workspace_id and w.owner_id = s.user_id
    where w.created_at >= v.seen and w.created_at < date_trunc('day',v.seen,'UTC') + interval '1 day'
    order by w.owner_id, v.seen, v.subject_id
  ), totals as (
    select v.variant_id as arm, count(*) as visitors, count(a.owner_id) as signups,
      count(*) filter (where a.activated) as activated,
      count(*) filter (where v.seen > now() - interval '7 days') as recent,
      coalesce(jsonb_object_agg(b.stripe_subscription_id, a.created_at)
        filter (where b.stripe_subscription_id is not null), '{}'::jsonb) as subscriptions
    from visits v left join acquired a using (subject_id)
    left join public.user_billing b on b.user_id = a.owner_id
    group by v.variant_id
  )
  select coalesce(jsonb_agg(to_jsonb(totals) order by arm),'[]'::jsonb) from totals;
$$;
revoke all on function public.homepage_air_growth(integer) from public, anon, authenticated;
grant execute on function public.homepage_air_growth(integer) to service_role;
