-- Manual only, AFTER release approval, with both experiments paused and all
-- pilot writers drained. Apply using psql -v ON_ERROR_STOP=1 -v approve_air=...
-- No migration, CI job or web process runs this file.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
select set_config('app.approve_air', :'approve_air', true);
do $$
declare
  launch_time timestamptz;
begin
  if current_setting('app.approve_air', true) is distinct from 'reset-air-and-start' then
    raise exception 'Missing explicit Air cutover approval';
  end if;
  perform pg_advisory_xact_lock(hashtext('air-cutover-v1'));
  perform 1 from public.experiments
    where key in ('homepage_air_night_v1','air_dashboard_v1') for update;
  if (select count(*) from public.experiments
      where key in ('homepage_air_night_v1','air_dashboard_v1')
        and status='draft' and winner_variant_id is null
        and jsonb_array_length(variants)=2
        and variants->0 @> '{"id":"control","weight":50}'::jsonb
        and variants->1 @> '{"id":"air","weight":50}'::jsonb) <> 2
    or exists (select from public.experiments where key='homepage_air_night_v1' and name='Air · Site journey')
    or exists (select from public.experiment_assignments where experiment_key='air_dashboard_v1')
    or to_regprocedure('public.air_growth(integer)') is null then
    raise exception 'Expected paused 50/50 pilot, fresh dashboard and installed Growth report';
  end if;
  -- Fixed archive names also make accidental replays fail closed. No shared
  -- subject links, billing, activity or other experiments are reset.
  create schema air_pilot_archive;
  revoke all on schema air_pilot_archive from public, anon, authenticated, service_role;
  create table air_pilot_archive.pilot as select * from public.experiments where key='homepage_air_night_v1';
  create table air_pilot_archive.assignments as select * from public.experiment_assignments where experiment_key='homepage_air_night_v1';
  delete from public.experiment_assignments where experiment_key='homepage_air_night_v1';
  launch_time := clock_timestamp();
  update public.experiments set name='Air · Site journey',
    description='Air across the public journey and setup. Fixed 50/50 allocation.'
    where key='homepage_air_night_v1';
  update public.experiments set status='running',started_at=launch_time,concluded_at=null
    where key in ('homepage_air_night_v1','air_dashboard_v1');
end $$;
commit;
