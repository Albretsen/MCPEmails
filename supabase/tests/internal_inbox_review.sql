begin;
select plan(12);
select ok(not has_function_privilege('authenticated','public.claim_inbox_review()','execute'),'no browser claim');
select ok(not has_table_privilege('authenticated','public.inbox_reviews','select'),'no direct reads');
select ok(not has_function_privilege('anon','public.inbox_review_settings(uuid,uuid,boolean,uuid)','execute'),'no anonymous configuration');

insert into auth.users(id,email,email_confirmed_at,instance_id,aud,role,encrypted_password,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('fea00000-0000-0000-0000-000000000001','review@rls-test.invalid',now(),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','x',now(),now(),'{"provider":"email"}','{}');
insert into public.users(id,email,display_name)
values ('fea00000-0000-0000-0000-000000000001','review@rls-test.invalid','Review') on conflict do nothing;
insert into public.workspaces(id,owner_id,web_client_enabled,slug,display_name,plan)
values ('fea00000-0000-0000-0000-000000000002','fea00000-0000-0000-0000-000000000001',true,'review-test','Review','pro');
insert into public.workspace_members(workspace_id,user_id,role)
values ('fea00000-0000-0000-0000-000000000002','fea00000-0000-0000-0000-000000000001','owner');
insert into public.inboxes(id,workspace_id,owner_user_id,provider,email_address,status,visibility)
values ('fea00000-0000-0000-0000-000000000003','fea00000-0000-0000-0000-000000000002','fea00000-0000-0000-0000-000000000001','imap','review@rls-test.invalid','active','private');

create temp view review_fixture as select
 'fea00000-0000-0000-0000-000000000001'::uuid u,
 'fea00000-0000-0000-0000-000000000002'::uuid w,
 'fea00000-0000-0000-0000-000000000003'::uuid i;
select ok(public.inbox_review_settings(u,w,true,i) is null,'external owner cannot enable') from review_fixture;
insert into public.internal_accounts(email) values ('review@rls-test.invalid');
select ok(public.claim_inbox_review() is null,'internal owner defaults off');
select ok(public.inbox_review_settings(u,w,true,gen_random_uuid()) is null,'foreign inbox refused') from review_fixture;
select ok(not has_function_privilege('authenticated','public.inbox_review_settings(uuid,uuid,boolean,uuid)','execute'),'no browser override');
select ok(public.inbox_review_settings(u,w,true,i)->>'inbox_id'=i::text,'opt in') from review_fixture;
create temp table leased as select (public.claim_inbox_review()->>'token')::uuid token;
select ok(token is not null and public.claim_inbox_review() is null,'only one daily run') from leased;
delete from public.internal_accounts where email='review@rls-test.invalid';
select ok(not public.check_inbox_review(u,w,i,token,'ciphertext'),'revocation blocks publishing') from review_fixture,leased;
update public.inbox_reviews set attempted_at=now()-interval '1 day';
select ok(public.claim_inbox_review() is null,'revoked internal status blocks cron');
insert into public.internal_accounts(email) values ('review@rls-test.invalid');
update leased set token=(public.claim_inbox_review()->>'token')::uuid;
do $$ begin perform public.inbox_review_settings(u,w,true,null) from review_fixture; end $$;
select ok(token is not null and not public.check_inbox_review(u,w,i,token,'ciphertext'),'opt-out cancels work') from review_fixture,leased;
select * from finish();
rollback;
