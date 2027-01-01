BEGIN;
SELECT plan(18);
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

SELECT ok(NOT has_table_privilege('service_role','public.email_watch_items','DELETE')
  AND NOT has_function_privilege('authenticated','public.reset_event_uids()','EXECUTE')
  AND NOT has_function_privilege('service_role','public.reset_event_uids()','EXECUTE'),
  'reset is available only through the database trigger');
SET LOCAL ROLE service_role;
SELECT public.subscribe_mcp_event('recovery','d8000000-0000-0000-0000-000000000005','d8000000-0000-0000-0000-000000000002',
 'd8000000-0000-0000-0000-000000000004','{}','{"uidValidity":1,"uidNext":5}','sealed-1',now()+interval '1 hour');
SELECT public.finish_email_watch(id,lease_token,'{}','{}','watch_scan_failed') FROM public.lease_email_watch_groups();
RESET ROLE;
SELECT ok((SELECT next_check_at = now()+interval '1 minute' AND failures=1 AND cursor->>'uidNext'='5'
  FROM public.email_watches), 'first failure retries in one minute without moving the cursor');
UPDATE public.email_watches SET failures=9,next_check_at=now();
SELECT public.finish_email_watch(id,lease_token,'{}','{}','watch_scan_failed') FROM public.lease_email_watch_groups();
SELECT ok((SELECT next_check_at = now()+interval '15 minutes' FROM public.email_watches), 'retry interval is bounded');

INSERT INTO public.email_watch_items(watch_id,message_id)
  SELECT id,'INBOX:5' FROM public.email_watches;
CREATE TEMP TABLE original AS SELECT * FROM public.lease_mcp_events();
SELECT public.subscribe_mcp_event('recovery','d8000000-0000-0000-0000-000000000005','d8000000-0000-0000-0000-000000000002',
 'd8000000-0000-0000-0000-000000000004','{}','{}','sealed-2',now()+interval '1 day');
SELECT ok((SELECT NOT public.mcp_event_active(item_id,lease_token) FROM original),'rotation invalidates stale send');
SELECT ok((SELECT NOT public.finish_mcp_event(item_id,lease_token,410) FROM original),'stale 410 cannot unsubscribe');
CREATE TEMP TABLE rotated AS SELECT * FROM public.lease_mcp_events();
SELECT ok((SELECT a.item_id=b.item_id AND a.lease_token<>b.lease_token AND b.callback='sealed-2'
   FROM original a CROSS JOIN rotated b), 'retry now uses the new callback and original ID');
UPDATE public.email_watch_items SET event_attempts=7;
SELECT public.finish_mcp_event(item_id,lease_token,429) FROM rotated;
SELECT ok((SELECT acknowledged_at IS NULL AND event_failed_at IS NULL AND event_attempts=8
   AND event_due_at=now()+interval '15 minutes' FROM public.email_watch_items),'429 still retries on attempt eight');
UPDATE public.email_watch_items SET event_attempts=31,event_due_at=now();
SET LOCAL ROLE service_role;
SELECT public.finish_mcp_event(item_id,lease_token,503) FROM public.lease_mcp_events();
RESET ROLE;
SELECT ok((SELECT acknowledged_at IS NULL AND event_failed_at IS NOT NULL AND event_status=503
   AND event_attempts=32 FROM public.email_watch_items),'exhausted retries mark a failure without acknowledgement');
SELECT is((SELECT count(*) FROM public.lease_mcp_events()),0::bigint,'terminal item is no longer sent');

INSERT INTO public.email_watch_items(watch_id,message_id)
  SELECT id,'INBOX:'||n FROM public.email_watches CROSS JOIN generate_series(6,1004) n;
UPDATE public.email_watches SET next_check_at=now();
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{"uidValidity":1,"uidNext":1006}',ARRAY['INBOX:1005'])
  FROM public.lease_email_watch_groups()),1,'terminal failures do not occupy live queue capacity');
UPDATE public.email_watches SET next_check_at=now();
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{"uidValidity":1,"uidNext":1007}',ARRAY['INBOX:1006'])
  FROM public.lease_email_watch_groups()),-2,'full queue blocks the next page');
SELECT ok((SELECT last_error='queue_full' AND cursor->>'uidNext'='1006' AND next_check_at=now()+interval '1 minute'
  FROM public.email_watches),'full queue retains the checkpoint and sets a fallback retry');
SET LOCAL ROLE service_role;
SELECT public.finish_mcp_event(item_id,lease_token,202) FROM public.lease_mcp_events(1);
RESET ROLE;
SELECT ok((SELECT next_check_at=now() FROM public.email_watches),'delivery immediately wakes blocked scanner');
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{"uidValidity":1,"uidNext":1007}',ARRAY['INBOX:1006'])
  FROM public.lease_email_watch_groups()),1,'blocked page can now commit');
UPDATE public.email_watch_items SET event_failed_at=now()-interval '31 days' WHERE event_failed_at IS NOT NULL;
DO $$ BEGIN EXECUTE (SELECT command FROM cron.job WHERE jobname='retain-email-watches'); END $$;
SELECT is((SELECT count(*) FROM public.email_watch_items),1001::bigint,'old failures are purged independently');

CREATE TEMP TABLE stale AS SELECT * FROM public.lease_mcp_events(1);
UPDATE public.email_watches SET next_check_at=now();
SET LOCAL ROLE service_role;
SELECT public.finish_email_watch(id,lease_token,'{"uidValidity":2,"uidNext":6}','{}')
  FROM public.lease_email_watch_groups();
RESET ROLE;
SELECT ok((SELECT last_error='watch_uidvalidity_rebased' AND failures=0 AND cursor->>'uidValidity'='2' FROM public.email_watches)
  AND NOT EXISTS(SELECT FROM public.email_watch_items), 'reset atomically advances baseline and removes obsolete UID references');
SELECT ok((SELECT NOT public.mcp_event_active(item_id,lease_token) FROM stale),'reset invalidates in-flight event');
UPDATE public.email_watches SET next_check_at=now();
SELECT is((SELECT public.finish_email_watch(id,lease_token,'{"uidValidity":2,"uidNext":7}',ARRAY['INBOX:6'])
  FROM public.lease_email_watch_groups()),1,'new mailbox can reuse previous UID');
SELECT * FROM finish();
ROLLBACK;
