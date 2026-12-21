-- Owner-only, 28 complete UTC days. Counts of accepted events, never unique
-- users. Keep small cells out of the report. Never add the two histograms.
with period as (
  select (now() at time zone 'UTC')::date as today
), cells as (
  select platform, event, dimension, bucket, sum(n) as events
  from mobile_metrics_private.counts cross join period
  where day >= today - 28 and day < today
  group by platform,event,dimension,bucket
)
select platform, event, dimension, bucket, events from cells where events >= 10
union all
select platform, event, 'total', 'all', sum(events)
from cells where dimension='elapsed'
group by platform,event having sum(events) >= 10
order by 1,2,3,4;
