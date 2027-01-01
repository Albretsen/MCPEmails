BEGIN;
SELECT plan(13);
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
VALUES ('d8000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000000',
        'authenticated','authenticated','watch@pilot.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');
INSERT INTO public.workspaces (id,slug,display_name,owner_id,plan) VALUES
 ('d8000000-0000-0000-0000-000000000002','pilot-watch','Pilot','d8000000-0000-0000-0000-000000000001','solo'),
 ('d8000000-0000-0000-0000-000000000003','other-watch','Other','d8000000-0000-0000-0000-000000000001','solo');
CREATE TEMP TABLE batch AS
SELECT n, gen_random_uuid() AS box,gen_random_uuid() AS key_id FROM generate_series(1,64) n;
INSERT INTO public.inboxes(id,workspace_id,provider,email_address,status,imap_host,smtp_host)
SELECT box,'d8000000-0000-0000-0000-000000000002','imap',n||'@scale.invalid','active',
  'imap-'||CASE WHEN n<=12 THEN 0 ELSE n END||'.invalid','smtp.invalid' FROM batch;
INSERT INTO public.api_keys(id,workspace_id,created_by,name,key_hash,key_prefix,scopes)
SELECT key_id,'d8000000-0000-0000-0000-000000000002','d8000000-0000-0000-0000-000000000001',
  'qa',md5(key_id::text),'mcpe_t',ARRAY['read:email','manage:automations'] FROM batch;
INSERT INTO public.email_watches(mcp_subscription_id,workspace_id,inbox_id,api_key_id,filters,next_check_at)
SELECT 'qa-'||n||'-'||v,'d8000000-0000-0000-0000-000000000002',box,key_id,'{}',now()-interval '2 minutes'+ n*interval '1 ms'
  FROM batch CROSS JOIN generate_series(1,10) v;
INSERT INTO public.mcp_event_callbacks(watch_id,callback,expires_at)
SELECT id,'test-only',now()+interval '1 day' FROM public.email_watches WHERE workspace_id='d8000000-0000-0000-0000-000000000002';
SELECT ok(NOT has_function_privilege('anon','public.email_watch_candidates()','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.lease_email_watch_groups(integer)','EXECUTE'),
  'worker functions are service-only');
SELECT is((SELECT schedule FROM cron.job WHERE jobname='dispatch-email-watches'),'10 seconds','short bounded queue tick');
DELETE FROM vault.secrets WHERE name IN ('functions_base_url','dispatch_secret','app_base_url');
SELECT vault.create_secret('https://fn.scale.invalid/functions/v1','functions_base_url');
SELECT vault.create_secret('scale-test','dispatch_secret');
SELECT vault.create_secret('https://staging.mcpemails.com','app_base_url');
SELECT public.dispatch_email_watches();
SELECT is((SELECT count(*) FROM net.http_request_queue WHERE url LIKE 'https://fn.scale.invalid/%'
  AND headers->>'x-watch-lane'='scan'),16::bigint,'launch only sixteen scan workers for 640 watches');
SET LOCAL ROLE service_role;
DO $$BEGIN FOR j IN 1..16 LOOP PERFORM * FROM public.lease_email_watch_groups(3); END LOOP; END$$;
RESET ROLE;
SELECT is((SELECT count(*) FROM public.email_watches WHERE leased_until IS NOT NULL),480::bigint,'ten filters share each mailbox slot');
SELECT is((SELECT count(DISTINCT inbox_id) FROM public.email_watches WHERE leased_until IS NOT NULL),48::bigint,'global mailbox cap');
SELECT is((SELECT count(DISTINCT inbox_id) FROM public.email_watches w JOIN batch b ON b.box=w.inbox_id
  WHERE leased_until IS NOT NULL AND b.n<=12),8::bigint,'host limit leaves capacity for other hosts');
SELECT is((SELECT count(*) FROM public.lease_email_watch_groups(3)),0::bigint,'overlapping workers cannot exceed cap');
CREATE TEMP TABLE probe AS SELECT * FROM public.email_watches WHERE leased_until IS NOT NULL ORDER BY id LIMIT 1;
SELECT public.finish_email_watch(id,lease_token,'{}',ARRAY['msg']) FROM probe;
SELECT ok((SELECT next_check_at BETWEEN now()+interval '55 seconds' AND now()+interval '60 seconds'
  FROM public.email_watches WHERE id=(SELECT id FROM probe)), 'success is due on the next minute, including worker jitter');
SELECT is((SELECT count(*) FROM public.lease_email_watch_groups(3)),0::bigint,'siblings in progress still occupy the mailbox');
SELECT public.finish_email_watch(id,lease_token,'{}','{}','watch_scan_failed') FROM public.email_watches
  WHERE inbox_id=(SELECT inbox_id FROM probe) AND leased_until IS NOT NULL;
SELECT is((SELECT count(*) FROM public.email_watches WHERE next_check_at=now()+interval '1 minute'),9::bigint,
  'provider errors retry after one minute');
SELECT is((SELECT count(*) FROM public.lease_email_watch_groups(3)),10::bigint,'freed slot goes to next mailbox');
INSERT INTO public.email_watch_items(watch_id,message_id)
  SELECT id,'burst-'||n FROM probe CROSS JOIN generate_series(1,100) n;
SELECT public.dispatch_email_watches();
SELECT is((SELECT count(*) FROM net.http_request_queue WHERE url LIKE 'https://fn.scale.invalid/%'
  AND headers->>'x-watch-lane'='delivery'),8::bigint,'backlog dispatches independently even when all scan slots are full');
DO $$BEGIN FOR j IN 1..8 LOOP PERFORM * FROM public.lease_mcp_events(10); END LOOP; END$$;
SELECT public.dispatch_email_watches();
SELECT is((SELECT count(*) FROM net.http_request_queue WHERE url LIKE 'https://fn.scale.invalid/%'
  AND headers->>'x-watch-lane'='delivery'),8::bigint,'fully occupied delivery pool causes no further requests');
SELECT * FROM finish();
ROLLBACK;
