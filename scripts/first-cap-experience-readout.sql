-- Aggregate by assigned workspace, including those that never try again.
-- A successful checkout is a webhook-confirmed subscription, not a pass or
-- an in-place upgrade. Keep the same ten days for both arms even across reset.
-- The default signup experiment report has a different subject and denominator.
with assigned as materialized (
  select w.id, a.variant_id as arm, a.first_assigned_at as t,
         a.first_assigned_at + interval '10 days' as cutoff,
         s.variant_id as annual_arm
  from public.experiment_assignments a
  join public.workspaces w on replace(w.id::text, '-', '') = a.subject_id
  join public.users u on u.id = w.owner_id
  left join public.experiment_assignments s
    on s.subject_id = a.subject_id and s.experiment_key = 'free_cap_annual_savings'
  where a.experiment_key = 'first_cap_experience'
    and not public.growth_is_internal_email(u.email)
    and not exists (
      select 1 from public.user_usage_entitlements e
      where e.user_id = w.owner_id and e.kind = 'comped_scale'
        and e.created_at <= a.first_assigned_at
        and (e.expires_at is null or e.expires_at > a.first_assigned_at)
    )
), outcomes as (
  select a.*, b.started, b.paid, r.exposed, r.refusals
  from assigned a
  cross join lateral (
    select min(occurred_at) filter (where stage = 'checkout_started') as started,
           min(occurred_at) filter (where stage = 'checkout_completed') as paid
    from public.product_funnel_events
    where workspace_id = a.id and occurred_at >= a.t and occurred_at < a.cutoff
      and stage in ('checkout_started', 'checkout_completed') and outcome = 'success'
  ) b
  cross join lateral (
    select bool_or(error_details->>'first_cap_arm' = a.arm) as exposed, count(*) as refusals
    from public.activity_log
    where workspace_id = a.id and created_at >= a.t and created_at < a.t + interval '10 minutes'
      and error_code = 'usage_limit_reached'
  ) r
)
select arm, count(*) as assigned,
       count(*) filter (where annual_arm = 'savings') as annual_savings,
       count(*) filter (where exposed) as verified_exposures,
       count(*) filter (where t <= now() - interval '10 minutes') as mature_10m,
       count(*) filter (where t <= now() - interval '10 minutes' and refusals > 1) as retried_10m,
       count(*) filter (where cutoff <= now()) as mature_10d,
       count(started) filter (where cutoff <= now()) as checkout_starts_10d,
       count(paid) filter (where cutoff <= now()) as subscriptions_10d,
       round(100.0 * count(paid) filter (where cutoff <= now())
         / nullif(count(*) filter (where cutoff <= now()), 0), 2) as conversion_pct
from outcomes group by arm order by arm;
