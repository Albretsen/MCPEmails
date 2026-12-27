BEGIN;
SELECT plan(10);

SELECT ok(NOT has_function_privilege('service_role',
  'private.growth_usage_cap_states(text[],text[],boolean)', 'execute'),
  'partial state rows stay private');
SELECT ok(NOT has_function_privilege('authenticated',
  'public.growth_usage_cap_states(text[],text[])', 'execute'),
  'workspace details remain restricted');

SELECT results_eq(
  $$SELECT public.growth_is_internal_email(addr, '{Base@example.invalid,tag+1@example.invalid,NULL}', '{@STAFF.invalid}')
    FROM (VALUES (1,'BASE+extra@example.invalid'), (2,'tag+1@example.invalid'),
                 (3,'tag+2@example.invalid'), (4,'a@staff.invalid'), (5,NULL), (6,''),
                 (7,'other@example.invalid')) a(i,addr) ORDER BY i$$,
  $$VALUES (true),(true),(false),(true),(false),(false),(false)$$,
  'match the exact address, untagged address or domain, including mixed case');

INSERT INTO auth.users (id,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
SELECT md5('growth-cost-'||i)::uuid, 'growth-cost-'||i||'@example.invalid',
       '{"provider":"email"}','{}',now(),now()
FROM generate_series(1,3) i;
CREATE TEMP TABLE fixtures AS
SELECT i, w.id AS ws, w.owner_id
FROM generate_series(1,3) i JOIN public.workspaces w ON w.owner_id = md5('growth-cost-'||i)::uuid;

UPDATE public.workspaces w
SET created_at = now() - interval '60 days', free_action_cap_exempt = f.i = 2,
    plan = CASE WHEN f.i = 3 THEN 'pro' ELSE 'free' END
FROM fixtures f WHERE w.id = f.ws;
INSERT INTO public.action_usage(workspace_id, tool_name, billable, quantity, meter_version)
SELECT ws, 'email_read', true, 1, 1 FROM fixtures CROSS JOIN generate_series(1,120);
INSERT INTO public.action_usage(workspace_id, tool_name, billable, quantity, meter_version)
SELECT ws, 'email_read', true, 1, 2 FROM fixtures;

SELECT results_eq(
  $$SELECT i,state,used FROM public.growth_usage_cap_states() s
    JOIN fixtures ON ws=s.workspace_id ORDER BY i$$,
  $$VALUES (1,'warn',120), (2,'exempt_early',120), (3,'paid',120)$$,
  'the full RPC still counts monthly usage for every row and respects meter version');
SELECT results_eq(
  $$SELECT i,state,used FROM private.growth_usage_cap_states('{}','{}',false) s
    JOIN fixtures ON ws=s.workspace_id ORDER BY i$$,
  $$VALUES (1,'warn',120), (2,'exempt_early',NULL::int), (3,'paid',NULL::int)$$,
  'reports skip only unused counts and retain all states');
SELECT results_eq(
  $$SELECT i,state,used FROM public.growth_usage_cap_workspaces() s JOIN fixtures ON ws=s.workspace_id$$,
  $$VALUES (1,'warn',120)$$,
  'the roster returns only the metered workspace');
SELECT results_eq(
  $$SELECT a.warn-b.warn, a.exempt_early-b.exempt_early, a.metered-b.metered
    FROM public.growth_usage_cap_overview() a
    CROSS JOIN public.growth_usage_cap_overview(28,'{growth-cost-1@example.invalid,growth-cost-2@example.invalid}') b$$,
  $$VALUES (1,1,1)$$,
  'overview preserves exemptions and excludes internal accounts');

INSERT INTO public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
SELECT md5('growth-cost-key')::uuid, ws, owner_id, 'test', 'mcpe_test', 'growth-cost-key', '{manage:drafts}'
FROM fixtures WHERE i=1;
INSERT INTO public.mcp_client_capabilities(workspace_id,api_key_id,client_name,first_seen,last_seen)
SELECT ws, md5('growth-cost-key')::uuid, client, now()-interval '3 days', seen
FROM fixtures CROSS JOIN (VALUES ('Claude',now()-interval '2 days'),('openai-mcp',now())) c(client,seen)
WHERE i=1;
CREATE TEMP TABLE prior AS SELECT * FROM public.growth_draft_card_stats(28,now()-interval '1 day');
INSERT INTO public.draft_events(workspace_id,api_key_id,event,occurred_at)
SELECT ws, md5('growth-cost-key')::uuid, 'drafted', now()-age
FROM fixtures CROSS JOIN (VALUES (interval '2 days'),(interval '1 hour')) v(age)
WHERE i=1;
SELECT results_eq(
  $$SELECT a.period,a.family,a.drafted-coalesce(b.drafted,0)
    FROM public.growth_draft_card_stats(28,now()-interval '1 day') a
    LEFT JOIN prior b USING(period,family)
    WHERE a.drafted<>coalesce(b.drafted,0) ORDER BY 1$$,
  $$VALUES ('after','chatgpt',1::bigint),('before','chatgpt',1::bigint)$$,
  'both periods classify the latest handshake once per key');

-- Include consecutive successes, a failed call, a quiet gap and successes
-- exactly 7 and 28 days apart. Compare every output day with the old definition.
INSERT INTO public.growth_activity_daily
  (day,workspace_id,calls,successes,errors,rate_limited,value_successes,session_starts,last_call_at)
SELECT (now() AT TIME ZONE 'utc')::date - ago, ws, 1, success, 1-success, 0, 0, 0, now()
FROM fixtures JOIN (VALUES (1,35,1),(1,28,1),(1,27,1),(1,20,1),(1,1,0),
                           (2,28,1),(2,0,1),(3,7,1)) v(n,ago,success) ON i=n;
SELECT results_eq(
  $$SELECT day,active_7d,active_28d FROM public.growth_daily_metrics(14) ORDER BY day$$,
  $$SELECT d, count(DISTINCT workspace_id) FILTER (WHERE a.day>=d-6)::int,
             count(DISTINCT workspace_id)::int
    FROM (SELECT (now() AT TIME ZONE 'utc')::date-i AS d FROM generate_series(0,13) i) days
    LEFT JOIN public.growth_activity_daily a ON a.day BETWEEN d-27 AND d AND a.successes>0
    GROUP BY d ORDER BY d$$,
  'rolling counts match distinct workspaces, including lookback and expiration days');
SELECT is((SELECT active_7d FROM public.growth_daily_metrics(1)),
          (SELECT active_7d FROM public.growth_daily_metrics(14) ORDER BY day DESC LIMIT 1),
          'a short window preserves the same final day');

SELECT * FROM finish();
ROLLBACK;
