begin;
select plan(10);
select ok((select relrowsecurity from pg_class where oid='public.a2a_reply_handoffs'::regclass), 'grants are private');
select ok(not has_table_privilege('anon','public.a2a_reply_handoffs','select,insert,update,delete'), 'anonymous callers have no access');
select ok(not has_table_privilege('authenticated','public.a2a_reply_handoffs','select,insert,update,delete'), 'sessions cannot bypass the handler');
select ok(has_column_privilege('service_role','public.a2a_reply_handoffs','state','update')
 and not has_column_privilege('service_role','public.a2a_reply_handoffs','source_id','update')
 and not has_column_privilege('service_role','public.a2a_reply_handoffs','expires_at','update'), 'service can change status but cannot retarget or extend a grant');

insert into auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('db000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000',
 'authenticated','authenticated','handoff@pilot.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');
insert into public.workspaces (id,slug,display_name,owner_id,plan)
 values ('db000000-0000-4000-8000-000000000002','pilot-handoff','Pilot','db000000-0000-4000-8000-000000000001','solo');
insert into public.inboxes (id,workspace_id,provider,email_address,status,imap_host,smtp_host)
 values ('db000000-0000-4000-8000-000000000003','db000000-0000-4000-8000-000000000002','imap','test@pilot.invalid','active','imap.pilot.invalid','smtp.pilot.invalid');
set local role service_role;
insert into public.a2a_reply_handoffs (workspace_id,user_id,inbox_id,agent,source_id,source_hash,token_hash)
 values ('db000000-0000-4000-8000-000000000002','db000000-0000-4000-8000-000000000001','db000000-0000-4000-8000-000000000003','Test','opaque',repeat('a',64),repeat('b',64));
reset role;
select is((select expires_at - created_at from public.a2a_reply_handoffs where token_hash=repeat('b',64)),interval '15 minutes','short expiry');
select throws_ok($$update public.a2a_reply_handoffs set state='working' where token_hash=repeat('b',64)$$, '23514', null, 'claim requires fingerprint');
select throws_ok($$update public.a2a_reply_handoffs set state='sent' where token_hash=repeat('b',64)$$, '23514', null, 'no sending state');
set local role service_role;
with claims as (update public.a2a_reply_handoffs set state='working',request_hash=repeat('c',64)
 where token_hash=repeat('b',64) and state='ready' and expires_at>now() returning id)
select is((select count(*) from claims),1::bigint,'first claim succeeds');
with claims as (update public.a2a_reply_handoffs set state='working',request_hash=repeat('d',64)
 where token_hash=repeat('b',64) and state='ready' and expires_at>now() returning id)
select is((select count(*) from claims),0::bigint,'second claim cannot write');
reset role;
select is((select request_hash from public.a2a_reply_handoffs where token_hash=repeat('b',64)),repeat('c',64),'first hash preserved');
select * from finish();
rollback;
