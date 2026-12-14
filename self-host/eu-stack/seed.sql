-- Only ever run against a fresh, disposable local database.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM public.workspaces)
    OR current_setting('cron.launch_active_jobs') <> 'off'
  THEN RAISE EXCEPTION 'Expected pristine isolated database'; END IF;
END $$;
UPDATE cron.job SET active=false;
UPDATE storage.buckets SET public=false;
DROP POLICY IF EXISTS "Public read signature-assets" ON storage.objects;
\set uid '00000000-0000-0000-0000-000000000001'
\set email 'eustaging@fixture.invalid'
-- Match the shared self-host CLI's fixed workspace UUID, not the signup trigger's random one.
ALTER TABLE auth.users DISABLE TRIGGER USER;
INSERT INTO auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
  raw_app_meta_data,raw_user_meta_data,created_at,updated_at,
  confirmation_token,recovery_token,email_change_token_new,email_change)
VALUES ('00000000-0000-0000-0000-000000000000', :'uid', 'authenticated','authenticated', :'email',
  extensions.crypt(:'pass', extensions.gen_salt('bf',12)),now(),
  '{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','');
ALTER TABLE auth.users ENABLE TRIGGER USER;
INSERT INTO auth.identities (provider_id,user_id,identity_data,provider,created_at,updated_at)
VALUES (:'uid', :'uid', jsonb_build_object('sub', :'uid', 'email', :'email','email_verified',true), 'email', now(),now());
INSERT INTO public.users (id,email,display_name) VALUES (:'uid', :'email','Synthetic operator');
INSERT INTO public.workspaces (id,slug,display_name,owner_id,plan,grandfathered,free_action_cap_exempt)
VALUES (:'uid','eu-staging','Synthetic EU workspace',:'uid','pro',true,true);
INSERT INTO public.workspace_members (workspace_id,user_id,role) VALUES (:'uid',:'uid','owner');
COMMIT;
