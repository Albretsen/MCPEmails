-- Exercise the operator switches with synthetic grants inside one transaction.
-- Run only in a disposable test database. Nothing contacts a provider.
begin;
select plan(10);

insert into auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,
  created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('ca150000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','rollback@calendar.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');
insert into public.workspaces (id, slug, display_name, owner_id, plan)
values ('ca150000-0000-4000-8000-000000000002','calendar-rollback','Calendar rollback',
  'ca150000-0000-4000-8000-000000000001','solo');
insert into public.api_keys (id, workspace_id, created_by, name, key_prefix, key_hash, scopes)
values ('ca150000-0000-4000-8000-000000000003','ca150000-0000-4000-8000-000000000002',
  'ca150000-0000-4000-8000-000000000001','Rollback','mcpe_test','calendar-rollback-hash','{read:email}');

update public.calendar_rollout set enabled=true, writes=true, workspace_ids=null,
  calendar_providers=array['graph','icloud'], contact_providers=array['graph'] where id;
insert into public.calendar_connections
  (id,workspace_id,user_id,api_key_id,provider,account,can_write,secret,calendar_grants)
values ('ca150000-0000-4000-8000-000000000004','ca150000-0000-4000-8000-000000000002',
  'ca150000-0000-4000-8000-000000000001','ca150000-0000-4000-8000-000000000003',
  'graph','rollback@calendar.invalid',true,'fixture','{"private":"write","shared":"availability"}');
create temporary table original_grant as
  select * from public.calendar_connections where id='ca150000-0000-4000-8000-000000000004';
insert into public.calendar_reviews (connection_id,payload,approved)
  select id,'fixture',flag from original_grant cross join (values(false),(true)) flags(flag);

update public.calendar_rollout set writes=writes where id;
update public.calendar_rollout set contact_providers='{}' where id;
select is((select count(*) from public.calendar_reviews join original_grant g on connection_id=g.id),
  2::bigint,'No-op and contact-only updates preserve calendar reviews');
select is((select grant_revision from public.calendar_connections where id=(select id from original_grant)),
  (select grant_revision from original_grant),'Unrelated changes preserve the grant revision');

update public.calendar_rollout set writes=false where id;
select ok((select enabled and not writes from public.calendar_rollout where id),'Write pause keeps reads enabled');
select is_empty('select 1 from public.calendar_reviews where connection_id=(select id from original_grant)',
  'Pause invalidates both approved and pending reviews');
select isnt((select grant_revision from public.calendar_connections where id=(select id from original_grant)),
  (select grant_revision from original_grant),'Pause invalidates in-flight confirmations');
update public.calendar_rollout set writes=true where id;
select is_empty('select 1 from public.calendar_reviews where connection_id=(select id from original_grant)',
  'Resume never resurrects old approvals');

insert into public.calendar_reviews (connection_id,payload,approved) select id,'fixture',true from original_grant;
update public.calendar_rollout set calendar_providers=array['icloud'] where id;
select is_empty('select 1 from public.calendar_reviews where connection_id=(select id from original_grant)',
  'Provider rollback invalidates approvals');
insert into public.calendar_reviews (connection_id,payload,approved) select id,'fixture',true from original_grant;
update public.calendar_rollout set workspace_ids='{}' where id;
select is_empty('select 1 from public.calendar_reviews where connection_id=(select id from original_grant)',
  'Closing the cohort invalidates approvals');
insert into public.calendar_reviews (connection_id,payload,approved) select id,'fixture',true from original_grant;
update public.calendar_rollout set enabled=false where id;
select is_empty('select 1 from public.calendar_reviews where connection_id=(select id from original_grant)',
  'Global stop invalidates approvals');
update public.calendar_rollout set enabled=true, workspace_ids=null,
  calendar_providers=array['graph','icloud'], contact_providers=array['graph'] where id;
select results_eq(
  'select id,secret,can_write,calendar_grants from public.calendar_connections where id=(select id from original_grant)',
  'select id,secret,can_write,calendar_grants from original_grant',
  'Recovery preserves credentials and individual calendar permissions');
select * from finish();
rollback;
