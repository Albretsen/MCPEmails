BEGIN;
SELECT plan(30);

SELECT ok((SELECT bool_and(relrowsecurity) FROM pg_class
           WHERE oid IN ('public.email_watches'::regclass,'public.email_watch_items'::regclass)), 'RLS enabled');
SELECT ok(NOT has_table_privilege('authenticated','public.email_watch_items','SELECT')
      AND NOT has_table_privilege('anon','public.email_watches','INSERT')
      AND NOT has_function_privilege('authenticated','public.lease_email_watches(integer)','EXECUTE')
      AND NOT has_function_privilege('anon','public.finish_email_watch(uuid,uuid,jsonb,text[],text,boolean)','EXECUTE'),
      'client roles cannot bypass the MCP handler');

INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
VALUES ('d8000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000000',
        'authenticated','authenticated','watch@pilot.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');
INSERT INTO public.workspaces (id,slug,display_name,owner_id,plan) VALUES
 ('d8000000-0000-0000-0000-000000000002','pilot-watch','Pilot','d8000000-0000-0000-0000-000000000001','solo'),
 ('d8000000-0000-0000-0000-000000000003','other-watch','Other','d8000000-0000-0000-0000-000000000001','solo');
INSERT INTO public.inboxes(id, workspace_id, provider, email_address, status, imap_host, smtp_host)
VALUES ('d8000000-0000-0000-0000-000000000004','d8000000-0000-0000-0000-000000000002',
        'imap','one@pilot.invalid','active','imap.pilot.invalid','smtp.pilot.invalid');
INSERT INTO public.api_keys(id,workspace_id,created_by,name,key_hash,key_prefix,scopes)
VALUES ('d8000000-0000-0000-0000-000000000005','d8000000-0000-0000-0000-000000000002',
        'd8000000-0000-0000-0000-000000000001','pilot','watch-pilot-hash','mcpe_wp',ARRAY['read:email','manage:automations']);

SELECT throws_ok($$INSERT INTO public.email_watches (workspace_id,inbox_id,api_key_id)
  VALUES ('d8000000-0000-0000-0000-000000000003','d8000000-0000-0000-0000-000000000004',
          'd8000000-0000-0000-0000-000000000005')$$,'23503','email_watch_invalid_owner','reject cross-workspace insert');

SET LOCAL ROLE service_role;
DO $$
DECLARE v_watch public.email_watches;
BEGIN
  INSERT INTO public.email_watches(id, workspace_id,inbox_id,api_key_id)
  VALUES ('d8000000-0000-0000-0000-000000000006','d8000000-0000-0000-0000-000000000002',
          'd8000000-0000-0000-0000-000000000004','d8000000-0000-0000-0000-000000000005')
  RETURNING * INTO STRICT v_watch;
END;
$$;
RESET ROLE;

SELECT throws_ok($$INSERT INTO public.email_watches (workspace_id,inbox_id,api_key_id)
  SELECT workspace_id,inbox_id,api_key_id FROM public.email_watches$$,'23505',NULL,'duplicate watch rejected');
DELETE FROM vault.secrets WHERE name IN ('functions_base_url','dispatch_secret','app_base_url');
SELECT vault.create_secret('https://fn.pilot.invalid/functions/v1','functions_base_url');
SELECT vault.create_secret('pilot-secret','dispatch_secret');
SELECT public.dispatch_email_watches();
SELECT is((SELECT count(*) FROM net.http_request_queue WHERE url = 'https://fn.pilot.invalid/functions/v1/mcp-server/email-watch-dispatch'),
          0::bigint,'no dispatch outside staging');
SELECT vault.create_secret('https://staging.mcpemails.com','app_base_url');
SELECT public.dispatch_email_watches();
SELECT is((SELECT headers->>'x-region' FROM net.http_request_queue WHERE url = 'https://fn.pilot.invalid/functions/v1/mcp-server/email-watch-dispatch'),
          'eu-central-1','watch dispatcher pins Frankfurt');
SELECT is((SELECT count(*) FROM net.http_request_queue WHERE url = 'https://fn.pilot.invalid/functions/v1/mcp-server/email-watch-dispatch'),
          1::bigint,'due watch schedules a request against the configured target');

CREATE TEMP TABLE claims AS SELECT * FROM public.lease_email_watches(1);
SELECT is((SELECT count(*) FROM claims),1::bigint,'claimed due watch');
SELECT is((SELECT count(*) FROM public.lease_email_watches(1)),0::bigint,'leased watch cannot be taken twice');
SELECT public.dispatch_email_watches();
SELECT is((SELECT count(*) FROM net.http_request_queue WHERE url = 'https://fn.pilot.invalid/functions/v1/mcp-server/email-watch-dispatch'),
          1::bigint,'no extra post when nothing is due');
SELECT is((SELECT public.finish_email_watch(id,gen_random_uuid(),'{}',ARRAY['bad']) FROM claims),
          -1,'wrong lease rejected');
UPDATE public.email_watches SET leased_until = now()-interval '1 second';
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{}',ARRAY['bad']) FROM claims),
          -1,'expired lease rejected');
CREATE TEMP TABLE second_claim AS SELECT * FROM public.lease_email_watches();
SELECT isnt((SELECT lease_token FROM second_claim),(SELECT lease_token FROM claims),'lease replaced after crash');

SET LOCAL ROLE service_role;
SELECT public.finish_email_watch(id,lease_token,'{"page":1}',ARRAY['a','b','a'],NULL,true) FROM public.email_watches;
UPDATE public.email_watch_items SET acknowledged_at = now() WHERE message_id = 'a';
RESET ROLE;
SELECT is((SELECT count(*) FROM public.email_watch_items),2::bigint,'one row per new message');
SELECT is((SELECT count(*) FROM public.email_watch_items WHERE acknowledged_at IS NULL),1::bigint,'ack removes from pending');
SELECT ok((SELECT cursor = '{"page":1}'::jsonb AND next_check_at <= now() FROM public.email_watches),
          'checkpoint advanced and backlog due at next tick');
CREATE TEMP TABLE third_claim AS SELECT * FROM public.lease_email_watches();
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{"page":2}',ARRAY['a','b','c']) FROM third_claim),
          1,'overlap drops both pending and acknowledged duplicates');
SELECT is((SELECT count(*) FROM public.lease_email_watches()),0::bigint,'finished watch waits until next interval');
UPDATE public.email_watches SET next_check_at = now();
CREATE TEMP TABLE fourth_claim AS SELECT * FROM public.lease_email_watches();
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{"page":3}',ARRAY['d'],'watch_scan_failed') FROM fourth_claim),
          0,'failed scan inserts nothing');
SELECT ok((SELECT cursor = '{"page":2}'::jsonb AND failures = 1 AND next_check_at > now() AND lease_token IS NULL
           FROM public.email_watches),'failure backs off without advancing');
UPDATE public.email_watches SET next_check_at = now();
CREATE TEMP TABLE fifth_claim AS SELECT * FROM public.lease_email_watches();
UPDATE public.email_watches SET enabled = false;
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{}',ARRAY['e']) FROM fifth_claim),
          -1,'pause invalidates a lease');
SELECT is((SELECT count(*) FROM public.lease_email_watches()),0::bigint,'paused watch is skipped');
UPDATE public.email_watches SET enabled = true;
INSERT INTO public.email_watch_items(watch_id,message_id)
SELECT id,'item-'||n FROM public.email_watches CROSS JOIN generate_series(1,998) n;
CREATE TEMP TABLE sixth_claim AS SELECT * FROM public.lease_email_watches();
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{}',ARRAY['f']) FROM sixth_claim),-2,'queue bounded');
SELECT ok((SELECT cursor = '{"page":2}'::jsonb AND last_error = 'queue_full' FROM public.email_watches),
          'overflow keeps checkpoint');
SELECT is((SELECT count(*) FROM public.email_watch_items),1001::bigint,'failed writes left no extra messages');

INSERT INTO public.email_watches(workspace_id,inbox_id,api_key_id,filters)
SELECT workspace_id,inbox_id,api_key_id,jsonb_build_object('subject',n::text) FROM public.email_watches CROSS JOIN generate_series(1,9) n;
SELECT throws_ok($$INSERT INTO public.email_watches(workspace_id,inbox_id,api_key_id,filters)
  SELECT workspace_id,inbox_id,api_key_id,'{"subject":"eleven"}' FROM public.email_watches LIMIT 1$$,
  '23514','email_watch_limit','cap enforced atomically per credential');
-- Run the actual retention query. Acknowledged references age out. An
-- expired hourly token with a live OAuth grant must keep the entire queue.
UPDATE public.email_watch_items SET acknowledged_at = now() - interval '31 days' WHERE message_id = 'a';
UPDATE public.api_keys SET expires_at = now() - interval '5 minutes' WHERE id = 'd8000000-0000-0000-0000-000000000005';
INSERT INTO public.oauth_refresh_tokens(refresh_hash,client_id,client_name,workspace_id,user_id,api_key_id,expires_at)
VALUES ('pilot-token-hash','pilot','pilot','d8000000-0000-0000-0000-000000000002',
        'd8000000-0000-0000-0000-000000000001','d8000000-0000-0000-0000-000000000005',now() + interval '1 day');
DO $$ BEGIN EXECUTE (SELECT command FROM cron.job WHERE jobname = 'retain-email-watches'); END $$;
SELECT is((SELECT count(*) FROM public.email_watches),10::bigint,'access token expiry does not remove live OAuth watches');
SELECT is((SELECT count(*) FROM public.email_watch_items),1000::bigint,'retention only prunes old acknowledgements');
DELETE FROM public.api_keys WHERE id = 'd8000000-0000-0000-0000-000000000005';
SELECT is((SELECT count(*) FROM public.email_watches),0::bigint,'deleting credential removes watches');
SELECT is((SELECT count(*) FROM public.email_watch_items),0::bigint,'deleting watch cascades to items');
SELECT * FROM finish();
ROLLBACK;
