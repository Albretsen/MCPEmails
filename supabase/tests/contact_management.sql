begin;
select plan(6);
select ok((select relrowsecurity from pg_class where oid='public.contact_reviews'::regclass),'Contact reviews require RLS');
select is_empty($$
  select role_name from (values ('anon'),('authenticated')) as roles(role_name)
  where has_table_privilege(role_name,'public.contact_reviews','SELECT,INSERT,UPDATE,DELETE')
$$,'Only the server may access contact reviews');
select ok(has_table_privilege('service_role','public.contact_reviews','INSERT') and
  has_table_privilege('service_role','public.contact_reviews','DELETE'),'Server can propose and consume reviews');
select ok(exists(select 1 from pg_trigger where tgrelid='public.address_book_connections'::regclass
  and tgname='contact_grant_changed' and tgenabled='O'),'Grant changes invalidate reviews');
select ok(exists(select 1 from pg_trigger where tgrelid='public.calendar_rollout'::regclass
  and tgname='contact_rollout_changed' and tgenabled='O'),'Contact rollout changes invalidate approvals');
select is((select count(*)::int from cron.job where jobname='contact-expire-reviews'
  and active and schedule='*/5 * * * *'),1,'One active contact cleanup job');
select * from finish();
rollback;
