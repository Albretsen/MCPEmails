begin;
select plan(4);
select is_empty($$
  select relname from pg_class where relnamespace='public'::regnamespace
  and relname in ('address_book_connections','calendar_connections','calendar_reviews')
  and not relrowsecurity
$$, 'Contact and calendar credentials require row security');
select is_empty($$
  select c.relname from pg_class c cross join (values ('anon'),('authenticated')) as r(role_name)
  where c.relnamespace='public'::regnamespace
    and c.relname in ('address_book_connections','calendar_connections','calendar_reviews')
    and has_table_privilege(r.role_name, c.oid, 'SELECT,INSERT,UPDATE,DELETE')
$$, 'Browser roles cannot read credentials or change calendar approvals');
select is((select count(*)::int from pg_class where relnamespace='public'::regnamespace
  and relname in ('address_book_connections','calendar_connections','calendar_reviews')
  and has_table_privilege('service_role',oid,'SELECT')),3,'All three service tables exist');
select ok(exists(select 1 from pg_trigger where tgrelid='public.calendar_connections'::regclass
  and tgname='calendar_permissions_changed' and tgenabled='O'),'Permission changes invalidate calendar approvals');
select * from finish();
rollback;
