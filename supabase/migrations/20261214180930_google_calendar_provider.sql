alter table public.calendar_connections
  drop constraint if exists calendar_connections_provider_check,
  add constraint calendar_connections_provider_check check (provider in ('graph','caldav','google'));
