-- Google Calendar and Contacts in production. Both default to closed.
-- google_workspace_ids admits named workspaces (review recording, pilot).
-- google_open admits every workspace once Google has approved the permissions.
-- Google must also be listed in calendar_providers or contact_providers.
alter table public.calendar_rollout
  add column if not exists google_open boolean not null default false,
  add column if not exists google_workspace_ids uuid[] not null default '{}';

-- Closing either switch must cancel changes that are waiting for confirmation.
create or replace trigger calendar_rollout_changed
after update of enabled, calendar_providers, writes, workspace_ids, google_open, google_workspace_ids or delete
on public.calendar_rollout for each row execute function public.calendar_rollout_changed();
create or replace trigger contact_rollout_changed after update of
  enabled, contact_providers, contact_writes, workspace_ids, google_open, google_workspace_ids or delete
on public.calendar_rollout for each row execute function public.contact_rollout_changed();
