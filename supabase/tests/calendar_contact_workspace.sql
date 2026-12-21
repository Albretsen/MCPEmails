-- Realistic member, teammate, second key and second workspace. Disposable DB only.
begin;
select plan(12);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
select id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',id::text||'@member.invalid','x',now(),now(),now(),'{"provider":"email"}','{}'
from unnest(array['ca220000-0000-4000-8000-000000000001','ca220000-0000-4000-8000-000000000002']::uuid[]) id;
insert into public.workspaces(id,slug,display_name,owner_id,plan) values
('ca220000-0000-4000-8000-000000000003','review-alpha','Alpha','ca220000-0000-4000-8000-000000000001','pro'),
('ca220000-0000-4000-8000-000000000004','review-beta','Beta','ca220000-0000-4000-8000-000000000002','pro');
insert into public.workspace_members(workspace_id,user_id,role) values
('ca220000-0000-4000-8000-000000000003','ca220000-0000-4000-8000-000000000001','owner'),
('ca220000-0000-4000-8000-000000000003','ca220000-0000-4000-8000-000000000002','member'),
('ca220000-0000-4000-8000-000000000004','ca220000-0000-4000-8000-000000000002','owner')
on conflict(workspace_id,user_id) do update set role=excluded.role;
create temporary table cohort as
  select gen_random_uuid() id, workspace_id, user_id, name from public.workspace_members
  cross join lateral unnest(case when role='member' then array['member','second','renew','scope']
    when workspace_id='ca220000-0000-4000-8000-000000000003' then array['teammate'] else array['elsewhere'] end) name
  where workspace_id in ('ca220000-0000-4000-8000-000000000003','ca220000-0000-4000-8000-000000000004');
insert into public.api_keys(id,workspace_id,created_by,name,key_prefix,key_hash,scopes)
  select id,workspace_id,user_id,name,'test',id::text,'{manage:contacts}' from cohort;
insert into public.calendar_connections(id,workspace_id,user_id,api_key_id,provider,account,can_write,secret,calendar_grants)
  select id,workspace_id,user_id,id,'graph','fixture',true,'fixture','{"main":"write"}' from cohort;
insert into public.address_book_connections(id,workspace_id,user_id,api_key_id,provider,label,writes,secret)
  select id,workspace_id,user_id,id,'graph','fixture',true,'fixture' from cohort;
insert into public.calendar_reviews(connection_id,payload,approved)
  select id,'fixture',approved from cohort cross join (values(true),(false)) flags(approved);
insert into public.contact_reviews(connection_id,payload,approved)
  select id,'fixture',approved from cohort cross join (values(true),(false)) flags(approved);
create temporary table revisions as
  select c.id,c.name,b.grant_revision book,k.grant_revision calendar from cohort c
  join public.address_book_connections b using(id) join public.calendar_connections k using(id);
create temporary view remaining as
  select name,'book' kind from public.contact_reviews join cohort on connection_id=cohort.id
  union all select name,'calendar' from public.calendar_reviews join cohort on connection_id=cohort.id;

update public.api_keys set expires_at=now()+interval '1 hour' where id in (select id from cohort);
update public.calendar_connections set secret='rotated' where id in (select id from cohort);
update public.address_book_connections set secret='rotated' where id in (select id from cohort);
select is((select count(*) from remaining),24::bigint,'Token refresh preserves approvals');

update public.calendar_connections set grant_revision=gen_random_uuid() where id=(select id from cohort where name='renew');
select is_empty($$select * from remaining where name='renew' and kind='calendar'$$,'Renewal clears both calendar decisions');
select is((select count(*) from remaining where name='renew'),2::bigint,'Renewal leaves other product alone');

update public.api_keys set scopes='{}' where id=(select id from cohort where name='scope');
select is_empty($$select * from remaining where name='scope' and kind='book'$$,'Removing manage:contacts invalidates decisions');
select is((select count(*) from remaining where name='scope'),2::bigint,'Contact scope does not control calendar approvals');

update public.api_keys set deleted_at=now() where id=(select id from cohort where name='second');
select is_empty($$select * from remaining where name='second'$$,'Soft revocation clears both products');
select is((select count(*) from remaining where name='member'),4::bigint,'Sibling key retains its own reviews');
delete from public.workspace_members where workspace_id='ca220000-0000-4000-8000-000000000003' and user_id='ca220000-0000-4000-8000-000000000002';
insert into public.workspace_members(workspace_id,user_id,role)
values ('ca220000-0000-4000-8000-000000000003','ca220000-0000-4000-8000-000000000002','admin');
select is_empty($$select * from remaining where name not in ('teammate','elsewhere')$$,'Rejoining cannot restore stale reviews');
select is((select count(*) from remaining where name='teammate'),4::bigint,'Another user retains reviews');
select is((select count(*) from remaining where name='elsewhere'),4::bigint,'Same user in a second workspace retains reviews');
select is((select count(*) from revisions r join public.address_book_connections b using(id)
  join public.calendar_connections k using(id) where r.name in ('member','second','renew','scope')
  and b.grant_revision<>r.book and k.grant_revision<>r.calendar),4::bigint,'In-flight approvals invalidated');
select is((select count(*) from cohort join public.calendar_connections k using(id)
  join public.address_book_connections b using(id) where k.secret='rotated' and b.secret='rotated'),6::bigint,'Credential contents preserved');
select * from finish();
rollback;
