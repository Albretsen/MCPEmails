-- pg_net sends on commit. Everything below is rolled back.
BEGIN;
SELECT plan(9);

SELECT is(
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosrc LIKE '%"x-region":"eu-central-1"%'),
  11::bigint, 'all eleven Edge Function dispatchers include the region policy');
SELECT is(
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosrc LIKE '%public._functions_base_url()%'
      AND p.prosrc NOT LIKE '%"x-region":"eu-central-1"%'),
  0::bigint, 'no unpinned functions_base_url caller');

DELETE FROM vault.secrets WHERE name IN ('app_base_url', 'functions_base_url', 'dispatch_secret');
SELECT vault.create_secret('https://stage-test.invalid/functions/v1', 'functions_base_url');
SELECT vault.create_secret('stage-test', 'dispatch_secret');
SELECT vault.create_secret('https://staging.mcpemails.com/', 'app_base_url');
SELECT public.invoke_outlook_token_refresh();
SELECT is((SELECT headers->>'x-region' FROM net.http_request_queue
  WHERE url = 'https://stage-test.invalid/functions/v1/outlook-token-refresh'),
  'eu-central-1', 'staging explicitly pins Frankfurt');
SELECT is((SELECT headers->>'X-Dispatch-Secret' FROM net.http_request_queue
  WHERE url = 'https://stage-test.invalid/functions/v1/outlook-token-refresh'),
  'stage-test', 'dispatch auth survives');
DELETE FROM vault.secrets WHERE name = 'app_base_url';
SELECT vault.create_secret('https://other.invalid', 'app_base_url');
SELECT public.invoke_outlook_token_refresh();
SELECT is((SELECT count(*) FROM net.http_request_queue
  WHERE url = 'https://stage-test.invalid/functions/v1/outlook-token-refresh' AND NOT headers ? 'x-region'),
  1::bigint, 'outside staging uses the original invocation policy');

DELETE FROM vault.secrets WHERE name IN ('app_base_url', 'mailbox_execution_region');
SELECT vault.create_secret('https://mcpemails.com', 'app_base_url');
SELECT public.invoke_outlook_token_refresh();
SELECT is((SELECT count(*) FROM net.http_request_queue
  WHERE url = 'https://stage-test.invalid/functions/v1/outlook-token-refresh' AND NOT headers ? 'x-region'),
  2::bigint, 'production is unchanged before opt-in');
SELECT vault.create_secret('eu-central-1', 'mailbox_execution_region');
SELECT public.invoke_outlook_token_refresh();
SELECT is((SELECT count(*) FROM net.http_request_queue
  WHERE url = 'https://stage-test.invalid/functions/v1/outlook-token-refresh' AND headers->>'x-region' = 'eu-central-1'),
  2::bigint, 'opted-in production pins Frankfurt');
SELECT is((SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace
  AND prosrc LIKE '%mailbox_execution_region%' AND prosecdef), 10::bigint, 'all ten jobs honor opt-in');
DELETE FROM vault.secrets WHERE name = 'mailbox_execution_region';
SELECT public.invoke_outlook_token_refresh();
SELECT is((SELECT count(*) FROM net.http_request_queue
  WHERE url = 'https://stage-test.invalid/functions/v1/outlook-token-refresh' AND NOT headers ? 'x-region'),
  3::bigint, 'rollback restores the original policy');

SELECT * FROM finish();
ROLLBACK;
