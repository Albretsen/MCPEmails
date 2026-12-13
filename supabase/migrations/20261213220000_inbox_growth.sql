-- Piggyback on the existing audit write. No payloads or per-user analytics table.
alter table public.activity_log
  add column inbox_context_ms integer,
  add column inbox_context_state text check (inbox_context_state in ('empty','found','failed','unreadable'));

create function public.inbox_growth() returns jsonb
language sql stable set search_path='' set statement_timeout='5s' as $$
with calls as materialized (
  select created_at >= now()-interval '24 hours' as recent,
    case when tool_name in ('email_list','email_search','inbox_list','automation_list','reminder_list')
      then tool_name
      when tool_name in ('inbox_memory','inbox_review_start','inbox_review_finish','inbox_review_discard',
                         'inbox_shortcut_save','inbox_shortcut_use','inbox_shortcut_remove') then 'memory'
      else 'other' end as family,
    tool_name, status, duration_ms, inbox_context_ms as ms, inbox_context_state as state
  from public.activity_log
  where created_at >= now()-interval '48 hours' and created_at < now() and api_key_id is not null
), quality as (
  select family, recent, count(*) as calls,
    count(*) filter(where status='error') as errors,
    count(*) filter(where status='rate_limited') as limited,
    percentile_disc(0.95) within group(order by duration_ms) as p95
  from calls group by family,recent
), lookups as (
  select count(state) as attempts, count(*) filter(where state='found') as found,
    count(*) filter(where state in ('failed','unreadable')) as failed,
    count(*) filter(where state='unreadable') as unreadable,
    percentile_disc(0.95) within group(order by ms) as p95,
    count(*) filter(where tool_name='inbox_shortcut_use' and status='success') as uses,
    count(*) filter(where tool_name='inbox_review_finish' and status='success') as finishes
  from calls where recent
), adoption as (
  select count(distinct user_id) filter(where finished_at is not null or started_at is not null
      or jsonb_array_length(shortcuts)>0) as members,
    count(*) filter(where started_at is not null) as open_reviews,
    count(*) filter(where started_at<now()-interval '7 days') as stale,
    count(*) filter(where finished_at>=now()-interval '7 days') as completed,
    coalesce(sum(jsonb_array_length(shortcuts)),0) as saved
  from public.inbox_memory
)
select jsonb_build_object('quality',coalesce((select jsonb_agg(to_jsonb(q)) from quality q),'[]'::jsonb),
  'context',(select to_jsonb(l) from lookups l),'adoption',(select to_jsonb(a) from adoption a))
$$;
revoke all on function public.inbox_growth() from public, anon, authenticated;
grant execute on function public.inbox_growth() to service_role;
