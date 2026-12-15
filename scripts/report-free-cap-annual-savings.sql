-- Read only. Compare paid annual starts per assigned workspace at seven
-- days, with overall paid conversion as a guardrail. Confirm at 30 days.
-- Exposure is assignment at refusal. A host may paraphrase the offer.
-- Count only the first successful subscription checkout and require a
-- payment success event within the same window. Check amounts, refunds
-- and settlement in Stripe before deciding a winner.
with cohort as (
  select a.variant_id, w.id, b.stripe_customer_id, a.first_assigned_at as exposure
  from public.experiment_assignments a
  join public.workspaces w on w.id = a.subject_id::uuid
  join public.users u on u.id = w.owner_id
  left join public.user_billing b on b.user_id = u.id
  where a.experiment_key = 'free_cap_annual_savings'
    and not public.growth_is_internal_email(u.email)
    and not exists (
      select 1 from public.product_funnel_events e
      where e.workspace_id = w.id and e.stage = 'checkout_completed'
        and e.outcome = 'success' and e.occurred_at < a.first_assigned_at
    )
), mature as (
  select c.*, days, exposure + days * interval '24 hours' as cutoff
  from cohort c cross join (values (7), (30)) d(days)
  where exposure + days * interval '24 hours' <= now()
), outcomes as (
  select m.*, e.category, e.occurred_at is not null and exists (
    select 1 from public.stripe_webhook_events s
    where s.stripe_customer_id = m.stripe_customer_id
      and s.event_type = 'invoice.payment_succeeded'
      and s.event_created >= m.exposure and s.event_created < m.cutoff
  ) as paid
  from mature m
  left join lateral (
    select category, occurred_at from public.product_funnel_events f
    where f.workspace_id = m.id and f.stage = 'checkout_completed' and f.outcome = 'success'
      and f.occurred_at >= m.exposure and f.occurred_at < m.cutoff
    order by f.occurred_at, f.id limit 1
  ) e on true
)
select days, variant_id, count(*) as eligible,
       count(*) filter (where paid) as paid_starts,
       round(100 * avg(paid::int), 2) as paid_pct,
       count(*) filter (where paid and right(category, 5) = '_year') as annual_starts,
       round(100.0 * count(*) filter (where paid and right(category, 5) = '_year') / count(*), 2) as annual_pct
from outcomes group by days, variant_id order by days, variant_id;
