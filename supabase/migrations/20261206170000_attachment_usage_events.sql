-- ============================================================
-- MCPEmails: durable usage counts for the attach routes
-- 20261206170000_attachment_usage_events (MCPE-36)
-- ============================================================
--
-- attachment_uploads rows are purged a day after their 2-hour slot expires
-- (20261119120000), so on 2026-12-06 the table had 0 rows and nobody could say
-- how many upload slots had ever been created or used. This table is never
-- purged. It holds no filename, URL or storage path: a workspace, a source, an
-- event, the tool, a size and a closed reason code.
--
--   source 'upload_link'   a slot from `draft` action 'upload_link'
--                          (written by the triggers below)
--   source 'chatgpt_files' a file ChatGPT handed over in `files`
--                          (written by mcp-server, attachment-usage.ts)
--
--   event 'issued'          slot created
--   event 'consumed'        slot's file first attached to a draft or email
--   event 'expired_unused'  slot deleted without ever being used
--   event 'downloaded'      ChatGPT file fetched and attached
--   event 'download_failed' ChatGPT file could not be fetched or was too big
--
-- RLS on, no policies: service role only.
-- Idempotent.
-- ============================================================

create table if not exists public.attachment_usage_events (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  -- No foreign key on purpose: a workspace deletion cascades to its slots,
  -- whose delete trigger writes here, and the counts outlive the workspace.
  workspace_id uuid,
  source       text not null check (source in ('upload_link', 'upload_id', 'chatgpt_files')),
  event        text not null check (event in ('issued', 'consumed', 'expired_unused', 'downloaded', 'download_failed')),
  tool         text check (tool is null or char_length(tool) <= 64),
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  reason       text check (reason is null or char_length(reason) <= 40)
);

create index if not exists attachment_usage_events_occurred_idx
  on public.attachment_usage_events (occurred_at);

alter table public.attachment_usage_events enable row level security;
revoke all on public.attachment_usage_events from anon, authenticated;

create or replace function public.attachment_uploads_usage_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.attachment_usage_events (workspace_id, source, event, size_bytes)
    values (new.workspace_id, 'upload_link', 'issued', new.declared_size_bytes);
    return new;
  elsif tg_op = 'UPDATE' then
    if old.consumed_at is null and new.consumed_at is not null then
      insert into public.attachment_usage_events (workspace_id, source, event)
      values (new.workspace_id, 'upload_link', 'consumed');
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.consumed_at is null then
      insert into public.attachment_usage_events (workspace_id, source, event)
      values (old.workspace_id, 'upload_link', 'expired_unused');
    end if;
    return old;
  end if;
  return null;
end;
$$;

revoke all on function public.attachment_uploads_usage_event() from public, anon, authenticated;

drop trigger if exists attachment_uploads_usage_event on public.attachment_uploads;
create trigger attachment_uploads_usage_event
  after insert or update of consumed_at or delete on public.attachment_uploads
  for each row execute function public.attachment_uploads_usage_event();
