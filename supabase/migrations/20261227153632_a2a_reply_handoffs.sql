-- Staging pilot. These grants are never direct mailbox credentials.
-- Only hashes of the bearer, selected source and proposed reply are retained.
create table public.a2a_reply_handoffs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  inbox_id uuid not null references public.inboxes(id) on delete cascade,
  source_id text not null check (octet_length(source_id) between 1 and 2048),
  source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  agent text not null check (char_length(agent) between 1 and 64),
  reference text check (char_length(reference) between 1 and 64),
  state text not null default 'ready'
    check (state in ('ready','working','completed','failed','uncertain','canceled')),
  request_hash text check (request_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  check (expires_at > created_at and expires_at <= created_at + interval '15 minutes'),
  check ((state in ('ready', 'canceled')) = (request_hash is null))
);

alter table public.a2a_reply_handoffs enable row level security;
revoke all on table public.a2a_reply_handoffs from public, anon, authenticated, service_role;
grant select, insert on public.a2a_reply_handoffs to service_role;
grant update (state, request_hash, updated_at) on public.a2a_reply_handoffs to service_role;
create index a2a_reply_handoffs_owner on public.a2a_reply_handoffs (workspace_id, user_id, created_at desc);
create index a2a_reply_handoffs_expiry on public.a2a_reply_handoffs (expires_at);
create index a2a_reply_handoffs_inbox on public.a2a_reply_handoffs (inbox_id);

-- A lost provider response must never trigger a second automatic write.
-- A job that exceeds the route's execution budget needs manual reconciliation.
select cron.schedule('a2a-reply-retention', '*/5 * * * *', $$
  update public.a2a_reply_handoffs set state = 'uncertain', updated_at = now()
   where state = 'working' and updated_at < now() - interval '3 minutes';
  delete from public.a2a_reply_handoffs where expires_at < now() - interval '24 hours';
$$);
