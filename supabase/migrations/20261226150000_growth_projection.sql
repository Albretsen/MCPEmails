-- /admin/growth/projection: the projection as it was made, what has happened
-- since, and the counts the live projection learns from. Server only. The
-- numbers themselves are never in this repository, which is public.

create table public.growth_projections (
  made_at timestamptz primary key,
  payload jsonb not null
);
comment on table public.growth_projections is
  'A two year projection exactly as it was made. The app can only read it.';

-- One row per Oslo day, rewritten through the day, so the last one is how it ended.
create table public.growth_projection_days (
  day date primary key,
  taken_at timestamptz not null default now(),
  mrr_usd numeric not null,
  paying integer not null,
  cash_usd numeric not null,
  live jsonb
);
comment on table public.growth_projection_days is
  'Real MRR, paying customers and total cash at the end of each day, and what the live projection said then.';

alter table public.growth_projections enable row level security;
alter table public.growth_projection_days enable row level security;
revoke all on public.growth_projections, public.growth_projection_days from public, anon, authenticated, service_role;
grant select on public.growth_projections to service_role;
grant select, insert, update on public.growth_projection_days to service_role;

-- Signups per Oslo day with how many still have not paid, and per range of
-- p_ages (days since signup) how long people spent in it unpaid since p_from
-- and how many started paying. Counted as signup_scoreboard() counts.
create function public.growth_projection_people(p_from timestamptz, p_ages integer[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  with people as materialized (
    select u.created_at as joined, u.deleted_at, paid.at as paid_at,
      least(now(), paid.at, u.deleted_at) as until
    from public.users u
    left join (
      select w.owner_id, min(e.occurred_at) as at
      from public.product_funnel_events e
      join public.workspaces w on w.id = e.workspace_id
      where e.stage = 'checkout_completed' and e.outcome = 'success'
      group by w.owner_id
    ) paid on paid.owner_id = u.id
    where not public.growth_is_internal_email(u.email)
  ), days as (
    select (joined at time zone 'Europe/Oslo')::date as day, count(*) as joined, sum(open) as open
    from (
      select joined, (paid_at is null and deleted_at is null)::int as open from people
      union all
      select signed_up_at, 0 from public.deleted_account_tally where not was_internal
    ) everyone
    group by 1
  ), ranges as (
    select make_interval(days => age) as low, make_interval(days => lead(age) over (order by age)) as high
    from unnest(p_ages) as age
  ), ages as (
    select r.low,
      sum(greatest(0, extract(epoch from least(p.until, p.joined + r.high) - greatest(p_from, p.joined + r.low)))) / 86400 as days,
      count(*) filter (where p.paid_at > p_from and p.paid_at >= p.joined + r.low and p.paid_at < p.joined + r.high) as paid
    from ranges r cross join people p
    where r.high is not null
    group by r.low
  )
  select jsonb_build_object(
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'joined', joined, 'open', open) order by day), '[]') from days),
    'ages', (select coalesce(jsonb_agg(jsonb_build_object('days', days, 'paid', paid) order by low), '[]') from ages)
  )
$$;
revoke execute on function public.growth_projection_people(timestamptz, integer[]) from public, anon, authenticated;
grant execute on function public.growth_projection_people(timestamptz, integer[]) to service_role;
