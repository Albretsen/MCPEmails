-- Read-only activation report. Run on the target database using db query --linked.
-- Only mature 24h cohorts. Deduplicate signup returns and key rotations, and
-- exclude dashboard reads, failed reads, inbox_list and setup proof calls.
-- Group by entry client, even if the user later switches OAuth clients.
with arrivals as (
  select distinct on (workspace_id) workspace_id, category, occurred_at as started
  from public.product_funnel_events
  where stage = 'authorize_signup_redirect'
    and occurred_at >= now() - interval '31 days'
  order by workspace_id, occurred_at
), reads as (
  select a.*, (
    select min(l.created_at)
    from public.activity_log l
    where l.workspace_id = a.workspace_id
      and l.created_at >= a.started and l.created_at < a.started + interval '24 hours'
      and l.status = 'success' and l.inbox_id is not null
      and l.tool_name in ('email_read', 'email_read_batch')
      and exists (
        select 1 from public.oauth_refresh_tokens r
        where r.workspace_id = a.workspace_id and r.api_key_id = l.api_key_id
      )
  ) as first_read
  from arrivals a where started <= now() - interval '24 hours'
)
select coalesce(category, 'unknown') as entry_client,
  count(*) as returned, count(first_read) as read_within_24h,
  round(100.0 * count(first_read) / count(*), 1) as read_rate_pct,
  round(avg(extract(epoch from first_read - started)) / 60, 1) as mean_minutes_to_read
from reads group by 1 order by 2 desc;
