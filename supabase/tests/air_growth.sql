begin;
select plan(23);

insert into public.experiments (key, name, variants, status, started_at)
select k, k, '[{"id":"control","label":"Original","weight":50},{"id":"air","label":"Air","weight":50}]'::jsonb,
  'running', now() - interval '12 days'
from unnest(array['homepage_air_night_v1','air_dashboard_v1']) k
on conflict (key) do update set name = excluded.name, status = excluded.status,
  started_at = excluded.started_at, concluded_at = null, variants = excluded.variants;

delete from public.experiment_assignments where experiment_key in ('homepage_air_night_v1','air_dashboard_v1');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values ('ea710000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','air-test@example.invalid','x',now(),now(),now(),'{"provider":"email"}','{}');

create temp table fixture as
select id as workspace, owner_id from public.workspaces where owner_id = 'ea710000-0000-4000-8000-000000000001';
update public.workspaces set created_at = now() - interval '9 days',
  onboarding_value_activated_at = now() - interval '8 days' where id = (select workspace from fixture);
insert into public.inboxes (id,workspace_id,provider,email_address,status,imap_host)
select 'ea710000-0000-4000-8000-000000000002', workspace,'imap','air-test@example.invalid','active','imap.example.invalid' from fixture;

insert into public.experiment_assignments (experiment_key,subject_id,variant_id,first_assigned_at) values
  ('homepage_air_night_v1', repeat('a',32),'air',now() - interval '11 days'),
  ('homepage_air_night_v1', repeat('b',32),'control',now() - interval '13 days'),
  ('air_dashboard_v1', (select replace(workspace::text,'-','') from fixture),'control',now() - interval '8 days'),
  ('air_dashboard_v1', repeat('c',32),'air',now() - interval '4 hours');
insert into public.experiment_subjects (subject_id,workspace_id,user_id)
select repeat('a',32), workspace, owner_id from fixture;

insert into public.activity_log (workspace_id,inbox_id,tool_name,status,created_at)
select workspace, 'ea710000-0000-4000-8000-000000000002', tool, 'success', now() - age
from fixture cross join (values
  ('email_read',interval '9 days'), ('inbox_list',interval '7 days 12 hours'),
  ('email_read',interval '6 days'), ('email_read',interval '5 days')
) as events(tool,age);

select is(public.air_growth(28) #>> '{homepage_air_night_v1,rows,0,signups}', '0', 'pilot has same-day attribution');
update public.experiments set name = 'Air · Site journey' where key = 'homepage_air_night_v1';
set local role service_role;
create temp table report as select public.air_growth(28) as r;

select is((select jsonb_array_length(r #> '{homepage_air_night_v1,rows}') from report), 1, 'ignore pre-launch visits');
select is((select r #>> '{homepage_air_night_v1,rows,0,signups}' from report), '1', 'journey counts later signup');
select is((select r #>> '{homepage_air_night_v1,rows,0,activated}' from report), '1', 'activation clock starts at signup');
select is(public.air_growth(7) #> '{homepage_air_night_v1,rows}', '[]'::jsonb, 'honor reporting window');
select ok((select r #> '{air_dashboard_v1,rows}' @>
  '[{"arm":"control","assigned":1,"eligible_day":1,"active_day":0,"eligible_week":1,"active_week":1}]' from report),
  'ignore earlier and list activity, count multiple later calls once');
select ok((select r #> '{air_dashboard_v1,rows}' @>
  '[{"arm":"air","assigned":1,"eligible_day":0,"eligible_week":0}]' from report), 'recent assignments are pending');
select ok((select (r #>> '{air_dashboard_v1,fixed_split}')::boolean from report), 'recognize fixed distribution');
reset role;
select ok(not has_function_privilege('anon','public.air_growth(integer)','execute'), 'no anonymous access');
select ok(not has_function_privilege('authenticated','public.air_growth(integer)','execute'), 'no browser access');
select ok(not has_function_privilege('authenticated','public.air_record_visit(text,text,text,text,text)','execute'), 'only the server can record visits');
update public.experiments set started_at=now()-interval '1 hour' where key='homepage_air_night_v1';
select is(public.air_growth(28) #> '{homepage_air_night_v1,rows}', '[]'::jsonb, 'old visitors do not enter the new window');
set local role service_role;
select is(public.air_record_visit(repeat('a',32),'air','mobile','/signup','connector_claude'),'air','same browser enters new window with original assignment');
select is(public.air_record_visit(repeat('a',32),'air','desktop','/','direct'),'air','refresh is idempotent');
reset role;
-- pgTAP uses a single transaction. Put the wall-clock visit before transaction now().
update public.air_site_exposures set seen_at=now()-interval '1 minute' where subject_id=repeat('a',32);
select is(public.air_growth(28) #>> '{homepage_air_night_v1,rows,0,visitors}', '1', 'count returning visitor once');
select is(public.air_growth(28) #>> '{homepage_air_night_v1,rows,0,signups}', '0', 'prior signup excluded');
select ok(public.air_growth(28) #> '{homepage_air_night_v1,breakdown}' @>
  '[{"dimension":"device","bucket":"mobile","visitors":1},{"dimension":"landing","bucket":"/signup","visitors":1},{"dimension":"source","bucket":"connector_claude","visitors":1}]', 'first exposure dimensions never overwritten');
select is(public.air_growth(28)->'air_dashboard_v1', (select r->'air_dashboard_v1' from report),'dashboard unchanged');
select is(public.air_growth_since(28,null) #> '{homepage_air_night_v1,breakdown}',
  public.air_growth(28) #> '{homepage_air_night_v1,breakdown}', 'board window preserves first exposure groups');
select is(public.air_growth_since(28,now()-interval '1 hour') #> '{homepage_air_night_v1,rows}',
  '[]'::jsonb, 'release window excludes returning visitors assigned before release');
select is(public.air_growth_since(28,now()-interval '4 hours') #> '{air_dashboard_v1,rows}',
  '[{"arm":"air","assigned":1,"active_so_far":0,"eligible_day":0,"active_day":0,"eligible_week":0,"active_week":0}]'::jsonb,
  'release boundary is inclusive and pending workspaces stay out of mature rates');
select ok(not has_function_privilege('anon','public.air_growth_since(integer,timestamptz)','execute'), 'no anonymous release access');
select ok(not has_function_privilege('authenticated','public.air_growth_since(integer,timestamptz)','execute'), 'no browser release access');
select * from finish();
rollback;
