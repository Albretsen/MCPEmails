BEGIN;
SELECT plan(24);
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid='public.mcp_event_callbacks'::regclass)
   AND NOT has_table_privilege('authenticated','public.mcp_event_callbacks','SELECT')
   AND NOT has_function_privilege('anon','public.lease_mcp_events(integer)','EXECUTE')
   AND NOT has_function_privilege('authenticated','public.unsubscribe_mcp_event(text,uuid)','EXECUTE'),
   'callback material and RPCs are service-only');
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

SET LOCAL ROLE service_role;
INSERT INTO public.email_watches(workspace_id,inbox_id,api_key_id)
VALUES ('d8000000-0000-0000-0000-000000000002','d8000000-0000-0000-0000-000000000004','d8000000-0000-0000-0000-000000000005');
SELECT public.subscribe_mcp_event(s,'d8000000-0000-0000-0000-000000000005','d8000000-0000-0000-0000-000000000002',
 'd8000000-0000-0000-0000-000000000004','{}','{"page":1}','sealed-1',now()+interval '1 hour')
 FROM unnest(ARRAY['sub_a','sub_b']) s;
SELECT public.subscribe_mcp_event('sub_a','d8000000-0000-0000-0000-000000000005','d8000000-0000-0000-0000-000000000002',
 'd8000000-0000-0000-0000-000000000004','{}','{"page":2}','sealed-2',now()+interval '2 hours');
RESET ROLE;
SELECT is((SELECT count(*) FROM public.email_watches),3::bigint,'two destinations and a manual watch coexist, refresh idempotent');
SELECT ok((SELECT w.cursor='{"page":1}'::jsonb AND c.expires_at=now()+interval '2 hours'
  FROM public.email_watches w JOIN public.mcp_event_callbacks c ON w.id=c.watch_id WHERE mcp_subscription_id='sub_a'),
  'refresh extends the grant without skipping mail');
SELECT public.unsubscribe_mcp_event('sub_a',gen_random_uuid());
SELECT is((SELECT count(*) FROM public.mcp_event_callbacks),2::bigint,'another credential cannot remove the subscription');

UPDATE public.email_watches SET next_check_at = now()+interval '5 minutes';
INSERT INTO public.email_watch_items(watch_id,message_id)
 SELECT id,'first' FROM public.email_watches WHERE mcp_subscription_id IS DISTINCT FROM 'sub_b';
DELETE FROM vault.secrets WHERE name IN ('functions_base_url','dispatch_secret','app_base_url');
SELECT vault.create_secret('https://fn.pilot.invalid/functions/v1','functions_base_url');
SELECT vault.create_secret('pilot-secret','dispatch_secret');
SELECT vault.create_secret('https://staging.mcpemails.com','app_base_url');
SELECT public.dispatch_email_watches();
SELECT is((SELECT count(*) FROM net.http_request_queue WHERE url='https://fn.pilot.invalid/functions/v1/mcp-server/email-watch-dispatch'),
          1::bigint,'a due delivery schedules dispatch even with no due scans');
CREATE TEMP TABLE claimed AS SELECT * FROM public.lease_mcp_events(0);
GRANT INSERT,SELECT ON claimed TO service_role;
SET LOCAL ROLE service_role;
INSERT INTO claimed SELECT * FROM public.lease_mcp_events(10);
RESET ROLE;
SELECT is((SELECT count(*) FROM claimed),1::bigint,'ordinary queue ignored');
SELECT ok((SELECT callback='sealed-2' AND previous_callback='sealed-1' FROM claimed),'rotation grace period');
SELECT is((SELECT count(*) FROM public.lease_mcp_events()),0::bigint,'cannot claim twice');
SELECT ok((SELECT public.mcp_event_active(item_id,lease_token) FROM claimed),'lease initially current');
SELECT ok((SELECT NOT public.finish_mcp_event(item_id,gen_random_uuid(),200) FROM claimed),'bad lease cannot finish');
SET LOCAL ROLE service_role;
SELECT public.finish_mcp_event(item_id,lease_token,503) FROM claimed;
RESET ROLE;
SELECT ok((SELECT event_due_at>now() AND event_attempts=1 AND acknowledged_at IS NULL
 FROM public.email_watch_items WHERE id=(SELECT item_id FROM claimed)), 'transient failures back off');
UPDATE public.email_watch_items SET event_due_at=now();
CREATE TEMP TABLE retried AS SELECT * FROM public.lease_mcp_events();
SELECT ok((SELECT r.item_id=c.item_id AND r.lease_token<>c.lease_token FROM retried r CROSS JOIN claimed c),'stable event ID, new token');
SELECT ok((SELECT public.finish_mcp_event(item_id,lease_token,202) FROM retried),'accept asynchronous delivery');
SELECT is((SELECT count(*) FROM public.lease_mcp_events()),0::bigint,'accepted delivery leaves queue');
INSERT INTO public.email_watch_items(watch_id,message_id)
 SELECT id,n FROM public.email_watches CROSS JOIN unnest(ARRAY['large','exhausted','gone']) n WHERE mcp_subscription_id='sub_a';
UPDATE public.email_watch_items SET event_attempts=31 WHERE message_id='exhausted';
CREATE TEMP TABLE burst AS SELECT * FROM public.lease_mcp_events();
SELECT public.finish_mcp_event(item_id,lease_token,CASE WHEN message_id='large' THEN 413 ELSE 0 END)
 FROM burst WHERE message_id<>'gone';
SELECT is((SELECT count(*) FROM public.email_watch_items WHERE message_id IN ('large','exhausted') AND acknowledged_at IS NULL AND event_failed_at IS NOT NULL),
 2::bigint,'413 and exhausted attempts are terminal');
SELECT ok((SELECT public.finish_mcp_event(item_id,lease_token,410) FROM burst WHERE message_id='gone'),'410 ends subscription');
SELECT is((SELECT count(*) FROM public.mcp_event_callbacks),1::bigint,'410 leaves other destination intact');
SELECT is((SELECT count(*) FROM public.email_watch_items),1::bigint,'only manual item remains');
INSERT INTO public.email_watch_items(watch_id,message_id)
 SELECT id,'expire' FROM public.email_watches WHERE mcp_subscription_id='sub_b';
CREATE TEMP TABLE expiring AS SELECT * FROM public.lease_mcp_events();
UPDATE public.mcp_event_callbacks SET expires_at=now()-interval '1 minute';
UPDATE public.email_watches SET next_check_at=now() WHERE mcp_subscription_id='sub_b';
SELECT ok((SELECT NOT public.mcp_event_active(item_id,lease_token) FROM expiring),'expiry invalidates in-flight lease');
SELECT is((SELECT count(*) FROM public.lease_email_watches()),0::bigint,'expired subscriptions cannot scan');
SELECT public.dispatch_email_watches();
SELECT is((SELECT count(*) FROM public.mcp_event_callbacks),0::bigint,'expired callback purged');
SELECT is((SELECT count(*) FROM public.email_watches),1::bigint,'expired watch purged without removing manual watch');
SELECT public.subscribe_mcp_event('sub_b','d8000000-0000-0000-0000-000000000005','d8000000-0000-0000-0000-000000000002',
 'd8000000-0000-0000-0000-000000000004','{}','{}','sealed-3',now()+interval '1 hour');
INSERT INTO public.email_watch_items(watch_id,message_id)
 SELECT id,'cancel' FROM public.email_watches WHERE mcp_subscription_id='sub_b';
CREATE TEMP TABLE stopping AS SELECT * FROM public.lease_mcp_events();
SELECT public.unsubscribe_mcp_event('sub_b','d8000000-0000-0000-0000-000000000005');
SELECT public.unsubscribe_mcp_event('sub_b','d8000000-0000-0000-0000-000000000005');
SELECT ok((SELECT NOT public.mcp_event_active(item_id,lease_token) FROM stopping),'unsubscribe invalidates lease');
SELECT is((SELECT count(*) FROM public.mcp_event_callbacks),0::bigint,'unsubscribe is idempotent');
SELECT * FROM finish();
ROLLBACK;
