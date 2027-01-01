BEGIN;
SELECT plan(6);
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
 FROM unnest(ARRAY['sub_a']) s;
SELECT ok(NOT has_function_privilege('authenticated','public.refresh_mcp_event(text,uuid,uuid,uuid,jsonb,text,timestamptz)','EXECUTE'),
  'no public access to renewal');
SELECT ok(NOT public.refresh_mcp_event('sub_a',gen_random_uuid(),'d8000000-0000-0000-0000-000000000002',
 'd8000000-0000-0000-0000-000000000004','{}','wrong',now()+interval '1 day'),'other key cannot refresh');
SELECT ok(public.refresh_mcp_event('sub_a','d8000000-0000-0000-0000-000000000005','d8000000-0000-0000-0000-000000000002',
 'd8000000-0000-0000-0000-000000000004','{}','sealed-2',now()+interval '1 day'),'active grant renews');
RESET ROLE;
SELECT ok((SELECT w.cursor='{"page":1}'::jsonb AND c.expires_at=now()+interval '1 day' AND c.revision=2
  AND c.previous_callback='sealed-1' AND c.callback='sealed-2'
  FROM public.email_watches w JOIN public.mcp_event_callbacks c ON w.id=c.watch_id WHERE mcp_subscription_id='sub_a'),
  'renewal rotates the callback and preserves the checkpoint');
UPDATE public.mcp_event_callbacks SET expires_at=now()-interval '1 second';
SELECT ok(NOT public.refresh_mcp_event('sub_a','d8000000-0000-0000-0000-000000000005','d8000000-0000-0000-0000-000000000002',
 'd8000000-0000-0000-0000-000000000004','{}','sealed-3',now()+interval '1 day'),'expired grant cannot be renewed');
SELECT is((SELECT callback FROM public.mcp_event_callbacks WHERE callback='sealed-2'),'sealed-2','expired callback was not replaced');
SELECT * FROM finish();
ROLLBACK;
