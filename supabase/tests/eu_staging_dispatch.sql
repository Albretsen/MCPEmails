-- pg_net sends on commit. Everything below is rolled back.
BEGIN;
SELECT plan(5);

SELECT is(
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosrc LIKE '%"x-region":"eu-central-1"%'),
  9::bigint, 'all nine Edge Function dispatchers include the region policy');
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

SELECT * FROM finish();
ROLLBACK;
