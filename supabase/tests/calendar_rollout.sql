begin;
select plan(9);
select is((select count(*)::int from public.calendar_rollout),1,'One staging policy');
select ok((select relrowsecurity from pg_class where oid='public.calendar_rollout'::regclass),'Rollout table requires RLS');
select is_empty($$
  select role_name from (values ('anon'),('authenticated')) as roles(role_name)
  where has_table_privilege(role_name,'public.calendar_rollout','SELECT,INSERT,UPDATE,DELETE')
$$,'Browser roles have no rollout access');
select ok(has_table_privilege('service_role','public.calendar_rollout','SELECT')
  and not has_table_privilege('service_role','public.calendar_rollout','INSERT,UPDATE,DELETE,TRUNCATE'),
  'Application service can only read rollout configuration');
select throws_ok($$
  update public.calendar_rollout set calendar_providers = array['invalid'] where id
$$,'23514',null,'Unknown provider is rejected');
select throws_ok($$
  insert into public.calendar_rollout(id) values(false)
$$,'23514',null,'Second policy row is rejected');
select ok(exists(select 1 from pg_trigger where tgrelid='public.calendar_rollout'::regclass
  and tgname='calendar_rollout_changed' and tgenabled='O'),'Calendar rollout changes invalidate approvals');
select is((select count(*)::int from cron.job where jobname='calendar-expire-reviews'
  and active and schedule='*/5 * * * *'),1,'One active review cleanup job');
select is((select google_open::text || cardinality(google_workspace_ids) from public.calendar_rollout),
  'false0','Google starts closed for every workspace');
select * from finish();
rollback;
