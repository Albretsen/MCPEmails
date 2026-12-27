begin;
select plan(5);
select ok((select relrowsecurity from pg_class where oid = 'public.dpa_signatures'::regclass), 'RLS enabled');
select ok(not has_table_privilege('anon','public.dpa_signatures','SELECT,INSERT,UPDATE,DELETE'), 'no anonymous access');
select ok(not has_table_privilege('authenticated','public.dpa_signatures','SELECT,INSERT,UPDATE,DELETE'), 'no direct customer access');
select ok(has_table_privilege('service_role','public.dpa_signatures','SELECT') and has_table_privilege('service_role','public.dpa_signatures','INSERT'), 'server can sign and retrieve');
select ok(not has_table_privilege('service_role','public.dpa_signatures','UPDATE,DELETE,TRUNCATE'), 'API cannot overwrite or clear records');
select * from finish();
rollback;
