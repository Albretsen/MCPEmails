-- One row per arm and device plus totals. Use only the new revision of the
-- signup page. Server requests and visible exposures are separate measures.
-- Client milestones are hints, never evidence of authentication. A visitor
-- can try more than one method. Compare mature cohorts at equal follow-up.
with steps as (
  select subject_id, arm, min(seen_at) filter (where step='signup_request') as requested_at,
    array_agg(step) as milestones
  from public.air_chatgpt_steps
  where revision=1 and seen_at >= (select started_at from public.experiments where key='homepage_air_night_v1')
  group by subject_id, arm
), visits as (
  select s.*, v.device, v.seen_at, w.id as workspace_id, w.created_at as signup,
    exists(select 1 from public.api_keys k where k.workspace_id=w.id
      and k.name ilike '%chatgpt%' and k.created_at>=v.seen_at) as issued,
    exists(select 1 from public.api_keys k join public.activity_log l on l.api_key_id=k.id
      and l.workspace_id=k.workspace_id where k.workspace_id=w.id and k.name ilike '%chatgpt%'
      and k.created_at>=v.seen_at and l.created_at>=v.seen_at and l.status='success'
      and l.inbox_id is not null) as used
  from steps s
  left join public.air_site_exposures v on v.subject_id=s.subject_id
    and v.window_start=(select started_at from public.experiments where key='homepage_air_night_v1')
    and v.source='connector_chatgpt' and v.landing='/signup'
  left join public.experiment_subjects es on es.subject_id=s.subject_id
  left join public.workspaces w on w.id=es.workspace_id and w.owner_id=es.user_id and w.created_at>=v.seen_at
  where requested_at is not null
)
select arm, case when grouping(device)=1 then 'all' else coalesce(device,'no_matching_exposure') end as segment,
 count(*) as requests, count(seen_at) as visible,
 count(*) filter(where milestones && array['google','microsoft','github','password']) as started,
 count(*) filter(where 'password_invalid'=any(milestones)) as invalid,
 count(*) filter(where 'password_error'=any(milestones)) as password_errors,
 count(*) filter(where 'cancelled'=any(milestones)) as cancelled,
 count(*) filter(where 'callback_error'=any(milestones)) as callback_errors,
 count(*) filter(where 'login_request'=any(milestones)) as login_requests,
 count(*) filter(where 'app_handoff'=any(milestones)) as app_handoffs,
 count(*) filter(where 'return_existing'=any(milestones)) as older_account_returns,
 count(*) filter(where 'return_recent'=any(milestones)) as recent_account_returns,
 count(signup) as linked_signups, count(*) filter(where issued) as keys_issued,
 count(*) filter(where used) as inbox_success,
 count(*) filter(where seen_at<=now()-interval '24 hours') as eligible_24h,
 count(*) filter(where seen_at<=now()-interval '24 hours' and signup<seen_at+interval '24 hours') as signed_up_24h
from visits group by arm,rollup(device) order by arm, segment;
