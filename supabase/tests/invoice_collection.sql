-- Synthetic private mailboxes. No delivery or provider requests.
begin;
select plan(14);
select ok(not has_table_privilege('authenticated','public.invoice_documents','select'), 'no direct document reads');
select ok(not has_table_privilege('anon','public.invoice_events','insert'), 'analytics goes through validation');
select ok(not has_function_privilege('authenticated','public.invoice_growth(int)','execute'), 'admin reporting is service only');
select ok(not has_function_privilege('authenticated','public.invoice_status(uuid,uuid,uuid)','execute'), 'status is service only');

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',id::text||'@invoice.invalid','x',now(),now(),now(),'{"provider":"email"}','{}'
from unnest(array['9cf30000-0000-4000-8000-000000000001','9cf30000-0000-4000-8000-000000000002']::uuid[]) id;
insert into public.workspaces(id,slug,display_name,owner_id,plan)
values('9cf30000-0000-4000-8000-000000000003','invoice-test','Sample','9cf30000-0000-4000-8000-000000000001','solo');
insert into public.workspace_members(workspace_id,user_id,role) values
('9cf30000-0000-4000-8000-000000000003','9cf30000-0000-4000-8000-000000000001','owner'),
('9cf30000-0000-4000-8000-000000000003','9cf30000-0000-4000-8000-000000000002','admin')
on conflict(workspace_id,user_id) do update set role=excluded.role;
insert into public.inboxes(id,workspace_id,provider,email_address,status,imap_host,owner_user_id,visibility,send_approval_required,send_review_mode)
values('9cf30000-0000-4000-8000-000000000004','9cf30000-0000-4000-8000-000000000003','imap','sample@invoice.invalid','active','imap.invoice.invalid','9cf30000-0000-4000-8000-000000000001','private',false,'off');

set local role service_role;
insert into public.invoice_collectors(workspace_id,user_id,config,enabled)
values('9cf30000-0000-4000-8000-000000000003','9cf30000-0000-4000-8000-000000000001','cipher',true);
insert into public.invoice_documents(workspace_id,inbox_id,source_key,fingerprint,payload,status,reason,auto_revision,counted)
select workspace_id,'9cf30000-0000-4000-8000-000000000004','message','file','cipher','ready','matched',revision,true
from public.invoice_collectors where workspace_id='9cf30000-0000-4000-8000-000000000003';
create temp view sample as select workspace_id w,user_id u,revision r,'9cf30000-0000-4000-8000-000000000004'::uuid i
from public.invoice_collectors where workspace_id='9cf30000-0000-4000-8000-000000000003';
select is(public.invoice_plan(w),'pro','solo maps to Pro') from sample;
select is(public.invoice_status(w,i,u)->>'ready','1','owner sees own counts') from sample;
select is(public.invoice_status(w,i,'9cf30000-0000-4000-8000-000000000002'),null::jsonb,'other admins cannot read private counts') from sample;
select ok(public.invoice_auto_allowed(w,i,u,r),'explicit enabled revision can run') from sample;
select ok(not public.invoice_auto_allowed(w,i,u,gen_random_uuid()),'stale revision cannot run') from sample;
select ok(public.invoice_growth(30) ? 'documents','aggregate reporting available');
update public.invoice_collectors set enabled=false where workspace_id=(select w from sample);
select ok(not public.invoice_auto_allowed(w,i,u,r),'pause blocks sends') from sample;
select is(public.invoice_status(w,i,u)->>'review','1','paused delivery waits for review') from sample;
update public.inboxes set deleted_at=now() where id=(select i from sample);
select is(public.invoice_status(w,i,u),null::jsonb,'disconnect revokes status') from sample;
select is((select count(*) from public.invoice_documents where workspace_id=(select w from sample)),0::bigint,'disconnect forgets document metadata');
reset role;
select * from finish();
rollback;
