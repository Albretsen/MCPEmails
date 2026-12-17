-- One-time change after deploying and verifying the December 16 attribution fix.
-- Use the first visit under the new window even for a returning browser.
-- No assignments, signup links or dashboard dates are changed.
begin;
set local lock_timeout = '3s';
do $$
begin
  perform 1 from public.experiments
    where key = 'homepage_air_night_v1' and name = 'Air · Site journey'
      and status = 'running' and started_at = timestamptz '2026-12-15 13:56:44.622609+00'
    for update;
  if not found or not exists (
    select 1 from public.air_site_exposures
    where window_start = timestamptz '2026-12-15 13:56:44.622609+00'
      and device <> 'unknown' and source <> 'unknown' and landing <> '/other'
  ) then
    raise exception 'Expected original running window and verified dimension data';
  end if;
  update public.experiments set started_at=clock_timestamp()
    where key='homepage_air_night_v1';
end $$;
select key,started_at from public.experiments where key in ('homepage_air_night_v1','air_dashboard_v1');
commit;
