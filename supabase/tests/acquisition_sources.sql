-- ============================================================
-- Acquisition source labels (20261226214512_acquisition_sources_china.sql)
-- ============================================================
-- Proves, through the real signup trigger and the real CHECKs:
--   1. handle_new_user() keeps each of the 21 labels added on 2026-12-26 in all
--      three source columns. The row it inserts passes the CHECKs as well, so
--      this covers both copies of the list.
--   2. A label from before is still kept, and a value nobody declared still
--      becomes NULL instead of failing the signup.
--   3. The CHECKs refuse an undeclared value in each of the three columns, on
--      the path that does not go through the trigger (Google and GitHub
--      signups, written by /auth/callback).
--   4. The redefined function is still SECURITY DEFINER with a pinned
--      search_path, and browser roles still cannot call it.
-- That the lists match the web code is pinned by
-- apps/web/src/lib/acquisition-context.test.mjs.
--
-- Run with: supabase test db
-- ============================================================

BEGIN;

SELECT plan(28);

CREATE TEMP TABLE acquisition_label_signups ON COMMIT DROP AS
SELECT
  ('a9000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid AS user_id,
  n,
  label
FROM unnest(ARRAY[
  'baidu', 'sogou', 'so360', 'shenma', 'toutiao',
  'zhihu', 'csdn', 'juejin', 'xiaohongshu', 'wechat', 'bilibili', 'v2ex',
  'doubao', 'kimi', 'deepseek', 'qwen', 'yuanbao', 'wenxin',
  'meta_ai', 'muse', 'grok',
  'reddit', 'not_a_label'
]) WITH ORDINALITY AS t(label, n);

-- One password signup per label. The real on_auth_user_created path creates
-- the workspace.
INSERT INTO auth.users (
  id, instance_id, aud, role, email,
  encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
SELECT
  user_id, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'signup-' || n || '@label-test.invalid',
  'x', now(), now(), now(), '{"provider":"email","providers":["email"]}',
  jsonb_build_object('acquisition_source', label, 'acquisition_referrer', label, 'acquisition_utm_source', label)
FROM acquisition_label_signups;

SELECT is(
  ARRAY[w.acquisition_source, w.acquisition_referrer, w.acquisition_utm_source],
  CASE WHEN s.label = 'not_a_label' THEN ARRAY[NULL, NULL, NULL]::text[] ELSE ARRAY[s.label, s.label, s.label] END,
  '[trigger] ' || s.label || CASE WHEN s.label = 'not_a_label' THEN ' becomes NULL' ELSE ' is kept' END
)
FROM acquisition_label_signups s
JOIN public.workspaces w ON w.owner_id = s.user_id
ORDER BY s.n;

SELECT throws_ok(
  $$UPDATE public.workspaces SET acquisition_source = 'not_a_label'
     WHERE owner_id = 'a9000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  '[check] acquisition_source refuses an undeclared value'
);
SELECT throws_ok(
  $$UPDATE public.workspaces SET acquisition_referrer = 'www.baidu.com'
     WHERE owner_id = 'a9000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  '[check] acquisition_referrer refuses a host name'
);
SELECT throws_ok(
  $$UPDATE public.workspaces SET acquisition_utm_source = 'Baidu'
     WHERE owner_id = 'a9000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  '[check] acquisition_utm_source is exact, including case'
);

SELECT ok(
  (SELECT prosecdef AND proconfig = ARRAY['search_path=public']
     FROM pg_proc WHERE oid = 'public.handle_new_user()'::regprocedure),
  '[trigger] still SECURITY DEFINER with its search_path pinned'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE'),
  '[trigger] still not callable by browser roles'
);

SELECT * FROM finish();
ROLLBACK;
