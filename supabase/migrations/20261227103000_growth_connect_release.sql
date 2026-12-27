-- OWED: 2027-01-10 compare selection to success, retries and first-screen paths.
-- Use the first production open as the rollout marker, independent of deploy queues.
create or replace function public.growth_connect_release(p_internal_emails text[], p_internal_domains text[])
returns table(period text, rollout timestamptz, since_at timestamptz, until_at timestamptz,
  selected bigint, connected bigint, attempted bigint, attempts bigint, failures bigint,
  opened bigint, progressed bigint, paths jsonb)
language sql stable security invoker set search_path = public, pg_temp as $$
with cut as (
  select min(occurred_at) as t from public.product_funnel_events where stage='connect_dialog_opened'
), bounds as (
  select t, coalesce(t,now()) as pivot,
    least(interval '14 days', coalesce(now()-t, interval '14 days')) as span from cut
), windows as (
  select 'Before' as label,t,pivot-span as lo,pivot as hi from bounds
  union all select 'After',t,pivot,pivot+span from bounds where t is not null
), events as materialized (
  select w.label,e.workspace_id,e.stage,e.outcome,e.occurred_at,e.entry_point
  from windows w join public.product_funnel_events e on e.occurred_at>=w.lo and e.occurred_at<w.hi
  join public.workspaces a on a.id=e.workspace_id join public.users u on u.id=a.owner_id
  where e.stage in ('provider_selected','inbox_connection','connect_dialog_opened','connect_dialog_started')
    and not public.growth_is_internal_email(u.email,p_internal_emails,p_internal_domains)
), per_workspace as (
  select label,workspace_id,
    min(occurred_at) filter(where stage='provider_selected') as pick,
    max(occurred_at) filter(where stage='inbox_connection' and outcome='success') as success,
    count(*) filter(where stage='inbox_connection' and outcome in ('success','failure')) as tries,
    count(*) filter(where stage='inbox_connection' and outcome='failure') as failed,
    min(occurred_at) filter(where stage='connect_dialog_opened') as first_open,
    max(occurred_at) filter(where stage='connect_dialog_started') as last_start
  from events group by 1,2
), ways as (
  select entry_point,count(distinct workspace_id) as n from events
  where stage='connect_dialog_started' and entry_point is not null group by 1
)
select w.label,w.t,w.lo,w.hi,count(p.pick),count(*) filter(where p.success>=p.pick),
  count(*) filter(where p.tries>0),coalesce(sum(p.tries),0)::bigint,coalesce(sum(p.failed),0)::bigint,
  count(p.first_open),count(*) filter(where p.last_start>=p.first_open),
  case when w.label='After' then (select jsonb_object_agg(entry_point,n) from ways) end
from windows w left join per_workspace p on p.label=w.label
group by w.label,w.t,w.lo,w.hi order by w.lo
$$;
revoke all on function public.growth_connect_release(text[],text[]) from public,anon,authenticated;
grant execute on function public.growth_connect_release(text[],text[]) to service_role;
