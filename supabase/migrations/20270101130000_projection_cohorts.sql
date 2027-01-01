-- Extend the existing service-only RPC without changing its grants or legacy fields.
create or replace function public.growth_projection_people(p_from timestamptz, p_ages integer[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  with people as materialized (
    select coalesce(first_workspace.source, 'unknown') as source, u.created_at as joined, u.deleted_at, paid.at as paid_at,
      least(now(), paid.at, u.deleted_at) as until
    from public.users u
    left join lateral (
      select nullif(w.acquisition_source, '') as source from public.workspaces w
      where w.owner_id = u.id order by w.created_at, w.id limit 1
    ) first_workspace on true
    left join (
      select w.owner_id, min(e.occurred_at) as at
      from public.product_funnel_events e
      join public.workspaces w on w.id = e.workspace_id
      where e.stage = 'checkout_completed' and e.outcome = 'success'
      group by w.owner_id
    ) paid on paid.owner_id = u.id
    where not public.growth_is_internal_email(u.email)
  ), population as materialized (
    select source, joined, paid_at, (paid_at is null and deleted_at is null)::int as open from people
    union all
    select 'unknown', signed_up_at, null, 0 from public.deleted_account_tally where not was_internal
  ), clock as (
    select date_trunc('day', now() at time zone 'Europe/Oslo') at time zone 'Europe/Oslo' as today
  ), days as (
    select (joined at time zone 'Europe/Oslo')::date as day, count(*) as joined, sum(open) as open
    from population
    group by 1
  ), ranges as (
    select make_interval(days => age) as low, make_interval(days => lead(age) over (order by age)) as high
    from unnest(p_ages) as age
  ), mix as (
    select source, count(*) as n from population cross join clock
    where joined >= today - interval '28 days' and joined < today group by source
  ), completed as (
    -- Use only finished intervals. Each band gets its own rolling 12 weeks of
    -- evidence, including people who closed their account without paying.
    select source, r.low, count(*) as exposed,
      count(*) filter (where paid_at < joined + r.high) as paid
    from population cross join ranges r cross join clock
    where r.high is not null and joined + r.high <= today
      and joined + r.high > today - interval '84 days'
      and (paid_at is null or paid_at >= joined + r.low)
      -- Don't infer ordinary early conversion from the year-end holiday.
      and (r.high - r.low > interval '28 days' or (
        to_char((joined + r.low) at time zone 'Europe/Oslo', 'MMDD') between '0102' and '1223'
        and to_char((joined + r.high - interval '1 microsecond') at time zone 'Europe/Oslo', 'MMDD') between '0102' and '1223'
        and extract(year from (joined + r.low) at time zone 'Europe/Oslo') =
            extract(year from (joined + r.high - interval '1 microsecond') at time zone 'Europe/Oslo')
      ))
    group by source, r.low
  ), ages as (
    select r.low,
      sum(greatest(0, extract(epoch from least(p.until, p.joined + r.high) - greatest(p_from, p.joined + r.low)))) / 86400 as days,
      count(*) filter (where p.paid_at > p_from and p.paid_at >= p.joined + r.low and p.paid_at < p.joined + r.high) as paid
    from ranges r cross join people p
    where r.high is not null
    group by r.low
  )
  select jsonb_build_object(
    'mix', (select coalesce(jsonb_object_agg(source, n), '{}') from mix),
    'bands', (select jsonb_agg(coalesce((
      select jsonb_object_agg(c.source, jsonb_build_object('exposed', c.exposed, 'paid', c.paid))
      from completed c where c.low = r.low
    ), '{}') order by r.low) from ranges r where r.high is not null),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'joined', joined, 'open', open) order by day), '[]') from days),
    'ages', (select coalesce(jsonb_agg(jsonb_build_object('days', days, 'paid', paid) order by low), '[]') from ages)
  )
$$;
