alter table public.calendar_rollout
  add column if not exists google_event_writes boolean not null default false;

-- Invalidate outstanding approvals on pause before they can be reused.
create or replace trigger calendar_rollout_changed
after update of enabled, calendar_providers, writes, workspace_ids, google_open, google_workspace_ids, google_event_writes or delete
on public.calendar_rollout for each row execute function public.calendar_rollout_changed();
