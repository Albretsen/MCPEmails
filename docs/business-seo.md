# Business search acquisition

OWED: 2027-01-27 — Compare the first 28 full days of Google organic signups after deployment with the preceding 28 full days. Report business-domain signups, 14-day payers, first plans and Search Console page and query traffic.

For a December 15 release, use December 16 through January 12 and November 17 through December 14, excluding release day. Let the final cohort mature through January 26. If the release date changes, shift both windows and wait 14 days after the last signup date.

## Acquisition

Run the read-only query in production. Keep results aggregated. Use the business segment as a proxy for the owner's signup domain, independent of which plan they purchase. Count workspaces, exclude deleted and internal accounts and report missing segment attribution separately. The first successful subscription checkout determines the plan. This excludes one-off passes.

```sql
with release as (
  select timestamptz '2026-12-15 00:00:00+00' as day
), cohorts as (
  select w.id, w.created_at, w.acquisition_email_segment as segment,
         w.acquisition_landing_path as landing,
         case when w.created_at < r.day then 'before' else 'after' end as period
  from workspaces w
  join auth.users u on u.id = w.owner_id
  cross join release r
  where w.deleted_at is null
    and not public.growth_is_internal_email(u.email)
    and w.acquisition_source = 'organic_google'
    and ((w.created_at >= r.day - interval '28 days' and w.created_at < r.day)
      or (w.created_at >= r.day + interval '1 day' and w.created_at < r.day + interval '29 days'))
), attributed as (
  select c.*, p.plan
  from cohorts c
  left join lateral (
    select split_part(e.category, '_', 1) as plan
    from product_funnel_events e
    where e.workspace_id = c.id and e.stage = 'checkout_completed'
      and e.outcome = 'success'
      and e.occurred_at >= c.created_at
      and e.occurred_at < c.created_at + interval '14 days'
    order by e.occurred_at, e.category
    limit 1
  ) p on true
)
select period, coalesce(segment, 'unknown') as segment,
       case when grouping(landing) = 1 then 'all' else coalesce(landing, 'unknown') end as page,
       count(*) as signups, count(plan) as payers,
       round(100.0 * count(plan) / count(*), 1) as paid_pct,
       count(*) filter (where plan = 'personal') as personal,
       count(*) filter (where plan = 'solo') as pro,
       count(*) filter (where plan = 'pro') as business
from attributed
group by period, segment, rollup(landing)
order by segment, period, signups desc;
```

## Search demand

Use the mcpemails.com domain property in Google Search Console, Web search, with both date ranges above. Compare clicks, impressions, CTR and average position by page, then inspect the queries for each page. Separate branded searches such as MCPEmails from non-brand searches. Check the homepage, /for/ pages, /connect/imap, /connect/custom-domain, /connect/google-workspace, /connect/office365 and the multiple-account, company-email, agency, shared-inbox and approval guides.

Compare business email, work email, custom domain, multiple inboxes, shared mailbox and approval terms. Record whether each new page is indexed before interpreting zero clicks. Search Console suppresses some queries and uses Pacific dates. Signup attribution combines locales and folds provider client guides into their parent provider. Compare trends at the page level without assigning individual purchases to search terms.

Prioritize growth in total organic business-domain payers. Check for traffic moving between existing and new pages, shifts in plan mix, changes in consumer conversion and missing attribution. Treat small samples and holiday effects cautiously.
