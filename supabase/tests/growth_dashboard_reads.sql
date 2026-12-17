BEGIN;
SELECT plan(6);

SELECT ok(NOT has_function_privilege('anon', 'public.growth_call_window(timestamptz,boolean)', 'execute'),
          'anonymous callers cannot read traffic');
SELECT ok(NOT has_function_privilege('authenticated', 'public.growth_billing_metrics(integer,text[],text[])', 'execute'),
          'ordinary accounts cannot read the billing funnel');

CREATE TEMP TABLE baseline AS
  SELECT * FROM public.growth_billing_metrics(28, '{testgrowth3@example.invalid}', '{}');

INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT md5('testgrowth'||i)::uuid, 'testgrowth'||i||'@example.invalid',
       '{"provider":"email"}', '{}', now(), now()
FROM generate_series(1,4) i;

INSERT INTO public.product_funnel_events(workspace_id, stage, outcome, category)
SELECT w.id, v.stage, v.outcome, 'personal'
FROM (VALUES
  (1,'checkout_started','success'), (1,'checkout_completed','success'),
  (1,'checkout_completed','success'), (1,'plan_upgraded','started'),
  (2,'checkout_started','failure'), (2,'checkout_started','success'),
  (3,'checkout_completed','success')
) v(i,stage,outcome)
JOIN public.workspaces w ON w.owner_id = md5('testgrowth'||i)::uuid;

SELECT results_eq(
  $$SELECT m.checkout_started-b.checkout_started, m.checkout_completed-b.checkout_completed,
      m.abandoned-b.abandoned, m.checkout_failed-b.checkout_failed,
      m.plan_upgraded-b.plan_upgraded, m.internal_excluded-b.internal_excluded,
      m.recent-b.recent, m.recent_paid-b.recent_paid
    FROM public.growth_billing_metrics(28,'{testgrowth3@example.invalid}','{}') m CROSS JOIN baseline b$$,
  $$VALUES (2::bigint,1::bigint,1::bigint,1::bigint,0::bigint,1::bigint,3::bigint,1::bigint)$$,
  'deduplicate completed checkouts, exclude internal and pending changes, retain signups without events'
);

-- Isolate the fixture from any existing traffic in the test database.
INSERT INTO public.activity_log(workspace_id, tool_name, status, created_at)
SELECT w.id, 'draft_read', v.status, now()+interval '1 day'
FROM (VALUES (1,'error'),(1,'error'),(1,'success'),(2,'success'),(2,'rate_limited')) v(i,status)
JOIN public.workspaces w ON w.owner_id = md5('testgrowth'||i)::uuid;

SELECT results_eq(
  $$SELECT * FROM public.growth_call_window(now()+interval '1 hour',true)$$,
  $$VALUES (5::bigint,2::bigint,2::bigint,1::bigint,2::bigint,2::bigint,1::bigint,0::bigint)$$,
  'exclude all traffic belonging to the worst workspace when computing the remaining success rate'
);
SELECT results_eq(
  $$SELECT calls, successes, errors, affected FROM public.growth_call_window(now()+interval '1 hour',false)$$,
  $$VALUES (5::bigint,2::bigint,2::bigint,0::bigint)$$,
  'the day window skips attribution but retains all calls'
);
SELECT is((SELECT calls FROM public.growth_call_window(now()+interval '2 days',true)), 0::bigint,
          'an empty window returns zero calls');
SELECT * FROM finish();
ROLLBACK;
