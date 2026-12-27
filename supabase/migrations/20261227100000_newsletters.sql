-- ============================================================
-- MCPEmails - newsletters through the customer's own platform
-- 20261227100000_newsletters
-- ============================================================
--
-- A customer connects the newsletter platform they already pay for. Their AI
-- app saves a draft THERE, an owner or admin approves it in the browser, and
-- the PLATFORM sends it. Nothing here is sent from our servers, our domain or
-- a customer's mailbox, and the ordinary email tables are not touched.
--
-- WHAT IS NOT STORED: the people on a list. Only a list's name and size. The
-- one exception is somebody who wrote in to be taken off a list: their address
-- is kept, encrypted, inside that one request and removed when it is decided.
--
-- TWO OFF SWITCHES, both in newsletter_rollout, both read without a cache:
--   * enabled = false          nobody has newsletters,
--   * blocked_workspace_ids    one customer has not.
-- Neither needs a release. Newsletters a platform already has scheduled still
-- go out from there; only the platform can stop those.
--
-- Everything is service-role only. The web app and the MCP server check
-- membership, role, plan and key access before they touch a row.

-- Give up quickly rather than queue behind running queries: the audit kinds
-- below lock a table that is written all the time.
set local lock_timeout = '3s';

-- ------------------------------------------------------------
-- 1. The switch
-- ------------------------------------------------------------
create table if not exists public.newsletter_rollout (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  -- NULL: every workspace. A list: only these. Empty: none.
  workspace_ids uuid[] default '{}',
  -- Wins over everything above.
  blocked_workspace_ids uuid[] not null default '{}',
  platforms text[] not null default '{}' check (platforms <@
    array['mailchimp','brevo','mailerlite','mailjet','practice']),
  -- false: every account is drafts only, whatever the customer picked.
  scheduling boolean not null default false,
  -- newsletter_unsubscribe. Needs the privacy policy to name it first.
  removals boolean not null default false,
  -- ChatGPT lists new tools only once OpenAI has reviewed them.
  chatgpt boolean not null default false
);
comment on table public.newsletter_rollout is
  'One row that decides who has newsletters. Changed by an operator in SQL; the service role can only read it.';
alter table public.newsletter_rollout enable row level security;
revoke all on public.newsletter_rollout from public, anon, authenticated, service_role;
grant select on public.newsletter_rollout to service_role;

-- A fresh database starts with newsletters off.
insert into public.newsletter_rollout (id) values (true) on conflict (id) do nothing;

-- ------------------------------------------------------------
-- 2. A connected platform account
-- ------------------------------------------------------------
create table if not exists public.newsletter_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  connected_by uuid references public.users(id) on delete set null,
  platform text not null check (platform in ('mailchimp','brevo','mailerlite','mailjet','practice')),
  -- The platform's own account id and name.
  account_id text not null check (char_length(account_id) between 1 and 200),
  account_name text not null check (char_length(account_name) between 1 and 200),
  -- The sign-in or key, AES-256-GCM like every other stored token.
  secret text not null,
  status text not null default 'active' check (status in ('active','expired')),
  -- What the customer allows: false saves drafts only.
  can_schedule boolean not null default true,
  -- What the platform's plan allows. NULL: it does not say.
  platform_can_schedule boolean,
  platform_plan text,
  -- AI apps the workspace connects later get access too.
  new_apps boolean not null default true,
  time_zone text not null default 'UTC' check (char_length(time_zone) between 1 and 64),
  -- The look and the footer, used in every newsletter.
  business_name text check (char_length(business_name) <= 120),
  postal_address text check (char_length(postal_address) <= 300),
  reason text check (char_length(reason) <= 300),
  logo_url text check (logo_url is null or (logo_url ~ '^https://' and char_length(logo_url) <= 1000)),
  brand_color text check (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$'),
  -- Names and sizes of lists, tags and segments, and the sender addresses.
  -- A copy with an age, because some platforms allow 100 questions an hour.
  overview jsonb,
  overview_at timestamptz,
  -- Changes when the grant changes, so a stale form cannot overwrite a new one.
  revision uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, platform, account_id)
);
comment on table public.newsletter_connections is
  'A newsletter platform account a workspace connected. Service role only; secret is encrypted by the app.';

-- Which AI app may use it. No row: new_apps decides.
create table if not exists public.newsletter_access (
  connection_id uuid not null references public.newsletter_connections(id) on delete cascade,
  api_key_id uuid not null references public.api_keys(id) on delete cascade,
  allowed boolean not null,
  changed_by uuid references public.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  primary key (connection_id, api_key_id)
);
create index if not exists newsletter_access_key_idx on public.newsletter_access (api_key_id);

-- "Everyone on this list agreed to get our newsletter." Asked once per list.
create table if not exists public.newsletter_list_consents (
  connection_id uuid not null references public.newsletter_connections(id) on delete cascade,
  list_id text not null,
  confirmed_by uuid references public.users(id) on delete set null,
  confirmed_at timestamptz not null default now(),
  primary key (connection_id, list_id)
);

-- ------------------------------------------------------------
-- 3. A newsletter made here
-- ------------------------------------------------------------
create table if not exists public.newsletters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  -- Disconnecting removes the newsletters made here from our side. They stay
  -- on the platform.
  connection_id uuid not null references public.newsletter_connections(id) on delete cascade,
  platform_id text not null check (char_length(platform_id) between 1 and 200),
  edit_url text,
  -- 'scheduling': an approval is being carried out at this moment. It is also
  -- the lock that lets only one approval in.
  status text not null default 'draft'
    check (status in ('draft','waiting','scheduling','scheduled','sending','sent','unknown','gone')),
  subject text not null,
  preview_text text not null default '',
  -- What the AI app wrote, so a small change does not need the whole text again.
  body text not null,
  -- The AI app brought its own HTML. body is then the plain text of it.
  own_html boolean not null default false,
  -- Statements the AI app itself said nobody had told it. Shown, marked, to the
  -- person who approves.
  unconfirmed text[] not null default '{}' check (cardinality(unconfirmed) <= 20),
  language text not null default 'en' check (char_length(language) between 2 and 35),
  list_id text not null,
  list_name text not null,
  part_id text,
  part_name text,
  people integer check (people is null or people >= 0),
  from_name text not null,
  from_email text not null,
  reply_to text not null,
  -- One of three things:
  --   * a 64-character fingerprint of the draft as we last saw it at the
  --     platform. A different one there now means somebody edited it there;
  --   * 'writing:<random>:<fingerprint before>' while somebody is writing to the
  --     draft (since updated_at). The random part makes it a lock;
  --   * 'written:<random>:<fingerprint before>' when our last write has not been
  --     read back yet. The next look adopts what is there, and tells by the old
  --     fingerprint whether the write arrived.
  platform_hash text not null,
  -- Fingerprint of the logo, colour and footer it was last saved with, so a new
  -- postal address reaches drafts that are already there.
  look_hash text,
  send_at timestamptz,
  sent_at timestamptz,
  totals jsonb,
  totals_at timestamptz,
  -- The last test, and the version it was a test of.
  test_to text,
  test_at timestamptz,
  test_hash text,
  -- When the dispatcher looks at it again. NULL: never.
  next_check_at timestamptz,
  created_by uuid references public.users(id) on delete set null,
  created_by_key uuid references public.api_keys(id) on delete set null,
  app_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (connection_id, platform_id)
);
comment on table public.newsletters is
  'Newsletters made through MCPEmails: the draft lives on the platform, this is what we need to show, compare and follow it.';
create index if not exists newsletters_workspace_idx on public.newsletters (workspace_id, updated_at desc);
create index if not exists newsletters_check_idx on public.newsletters (next_check_at) where next_check_at is not null;

-- ------------------------------------------------------------
-- 4. A request for approval
-- ------------------------------------------------------------
create table if not exists public.newsletter_requests (
  -- Also the id in https://mcpemails.com/approvals/<id>.
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  connection_id uuid not null references public.newsletter_connections(id) on delete cascade,
  kind text not null default 'send' check (kind in ('send','unsubscribe')),
  newsletter_id uuid references public.newsletters(id) on delete cascade,
  status text not null default 'waiting' check (status in (
    'waiting','scheduling','scheduled','done','rejected','expired','withdrawn','cancelled','failed','unknown')),
  -- What was asked for. The approval page compares all of it with the platform.
  asked_hash text,
  -- Subject, sender and a fingerprint of the text at the time of asking, so the
  -- page can say what changed since.
  asked jsonb not null default '{}'::jsonb,
  -- Fingerprint of what the person approved. "Approved by" is only said while
  -- the platform still holds exactly this.
  approved_hash text,
  list_id text not null,
  list_name text not null,
  part_id text,
  part_name text,
  people integer check (people is null or people >= 0),
  send_at timestamptz,
  expires_at timestamptz not null,
  -- kind 'unsubscribe' only: how far the removal has got, saved after each
  -- person, so a second press and a killed function never report wrong numbers.
  removed integer not null default 0 check (removed >= 0),
  not_found integer not null default 0 check (not_found >= 0),
  -- kind 'unsubscribe' only: who asked to leave, encrypted. Emptied when decided.
  payload text,
  asked_by uuid references public.users(id) on delete set null,
  asked_by_key uuid references public.api_keys(id) on delete set null,
  app_name text,
  decided_by uuid references public.users(id) on delete set null,
  decided_at timestamptz,
  -- The words of whoever rejected it, for the AI app to act on.
  note text check (char_length(note) <= 500),
  -- One word for why the platform said no.
  failure text,
  -- Notices: claimed once each, so nobody gets the same one twice.
  asked_notice_at timestamptz,
  reminder_notice_at timestamptz,
  ended_notice_at timestamptz,
  -- When we noticed that something a person approved is not going out, or was
  -- stopped on the way. Set by the server, never for a cancel made in MCPEmails.
  dropped_at timestamptz,
  -- When the people were told.
  dropped_notice_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint newsletter_requests_send_has_newsletter check (
    (kind = 'send' and newsletter_id is not null and send_at is not null and asked_hash is not null)
    or (kind = 'unsubscribe' and newsletter_id is null and send_at is null))
);
comment on table public.newsletter_requests is
  'One request that a person approves or rejects, signed in, in the browser. Service role only.';
-- Two open requests for one newsletter could schedule it twice.
create unique index if not exists newsletter_requests_one_open
  on public.newsletter_requests (newsletter_id)
  where status in ('waiting','scheduling','unknown');
create index if not exists newsletter_requests_workspace_idx
  on public.newsletter_requests (workspace_id, status, created_at desc);
create index if not exists newsletter_requests_newsletter_idx
  on public.newsletter_requests (newsletter_id, created_at desc);
create index if not exists newsletter_requests_expiry_idx
  on public.newsletter_requests (expires_at) where status = 'waiting';

-- ------------------------------------------------------------
-- 5. The practice platform's memory. Staging and tests only: production never
--    lists 'practice' and the code refuses it there.
-- ------------------------------------------------------------
create table if not exists public.newsletter_practice (
  account_id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['newsletter_connections','newsletter_access','newsletter_list_consents',
                           'newsletters','newsletter_requests','newsletter_practice'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end
$$;

-- ------------------------------------------------------------
-- 6. Audit kinds, added to whatever the live constraint holds
-- ------------------------------------------------------------
do $$
declare
  v_def text;
  v_values text[];
  v_extra text[] := array[
    'newsletter_connected','newsletter_reconnected','newsletter_disconnected','newsletter_settings_changed',
    'newsletter_access_changed','newsletter_list_confirmed','newsletter_approved','newsletter_rejected',
    'newsletter_time_changed','newsletter_cancelled','newsletter_removal_approved','newsletter_removal_rejected'
  ];
begin
  lock table public.workspace_audit_events in access exclusive mode;
  select pg_get_constraintdef(c.oid) into strict v_def
    from pg_constraint c
   where c.conrelid = 'public.workspace_audit_events'::regclass
     and c.conname = 'workspace_audit_events_kind_check';
  if v_def ~ '''\{' then
    v_values := substring(v_def from '''(\{[^}]*\})''')::text[];
  else
    v_values := array(select (regexp_matches(v_def, '''([a-z_0-9]+)''', 'g'))[1]);
  end if;
  if coalesce(cardinality(v_values), 0) = 0 or not ('invite_sent' = any(v_values)) then
    raise exception 'Unexpected workspace audit kind check';
  end if;
  if v_extra <@ v_values then return; end if;
  select array_agg(distinct v order by v) into v_values from unnest(v_values || v_extra) as v;
  alter table public.workspace_audit_events drop constraint workspace_audit_events_kind_check;
  execute format(
    'alter table public.workspace_audit_events add constraint workspace_audit_events_kind_check check (kind = any (%L::text[]))',
    v_values);
end
$$;

-- ------------------------------------------------------------
-- 7. Requests nobody answered
-- ------------------------------------------------------------
-- A late approval must send nothing, so every decision checks expires_at
-- itself. This only tidies the state up, and is safe to run at any time.
create or replace function public.expire_newsletter_requests()
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_count integer;
begin
  -- A removal still being carried out after ten minutes lost its function. It
  -- goes back to waiting with the people who are left (payload), so it can be
  -- approved again. This must come first: one that is also past its time then
  -- expires below, and no encrypted address is kept forever.
  update public.newsletter_requests r
     set status = 'waiting', decided_by = null, decided_at = null, updated_at = now()
   where r.kind = 'unsubscribe' and r.status = 'scheduling'
     and r.updated_at < now() - interval '10 minutes';

  with ended as (
    update public.newsletter_requests r
       set status = 'expired', payload = null, updated_at = now()
     where r.status = 'waiting' and r.expires_at <= now()
    returning r.newsletter_id
  ), back as (
    update public.newsletters n
       set status = 'draft', send_at = null, updated_at = now()
      from ended e
     where n.id = e.newsletter_id and n.status = 'waiting'
    returning n.id
  )
  select count(*) into v_count from ended;
  return v_count;
end;
$fn$;
revoke all on function public.expire_newsletter_requests() from public, anon, authenticated;
grant execute on function public.expire_newsletter_requests() to service_role;

-- ------------------------------------------------------------
-- 8. Notices: each is claimed by one dispatcher, once
-- ------------------------------------------------------------
-- 'asked'    a request waits for you
-- 'reminder' it still waits, and closes within two hours (a day, when it was
--            asked for more than two days ahead)
-- 'ended'    nobody answered in time, or it was scheduled
-- 'dropped'  it was approved and is not going out, or was stopped on the way;
--            then only this is said, never a late 'scheduled'
create or replace function public.claim_newsletter_notices(p_limit integer default 25)
returns table (request_id uuid, workspace_id uuid, notice text)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 25), 100));
begin
  perform public.expire_newsletter_requests();

  return query
  update public.newsletter_requests r set asked_notice_at = now()
   where r.id in (
     select q.id from public.newsletter_requests q
      where q.status = 'waiting' and q.asked_notice_at is null
        and q.expires_at > now() and q.created_at > now() - interval '1 day'
      order by q.created_at limit v_limit for update skip locked)
  returning r.id, r.workspace_id, 'asked'::text;

  return query
  update public.newsletter_requests r set reminder_notice_at = now()
   where r.id in (
     select q.id from public.newsletter_requests q
      where q.status = 'waiting' and q.reminder_notice_at is null and q.asked_notice_at is not null
        and q.expires_at > now()
        and q.expires_at - now() <= case
              when q.expires_at - q.created_at > interval '2 days' then interval '1 day'
              else interval '2 hours' end
        -- Asked and closing within the same few hours: the first notice is enough.
        and now() - q.created_at > interval '2 hours'
      order by q.expires_at limit v_limit for update skip locked)
  returning r.id, r.workspace_id, 'reminder'::text;

  return query
  update public.newsletter_requests r set ended_notice_at = now()
   where r.id in (
     select q.id from public.newsletter_requests q
      where q.status in ('expired','scheduled') and q.kind = 'send' and q.ended_notice_at is null
        and q.dropped_at is null
        and q.updated_at > now() - interval '1 day'
      order by q.updated_at limit v_limit for update skip locked)
  returning r.id, r.workspace_id, r.status;

  return query
  update public.newsletter_requests r set dropped_notice_at = now()
   where r.id in (
     select q.id from public.newsletter_requests q
      where q.kind = 'send' and q.dropped_at is not null and q.dropped_notice_at is null
        and q.dropped_at > now() - interval '1 day'
      order by q.dropped_at limit v_limit for update skip locked)
  returning r.id, r.workspace_id, 'dropped'::text;
end;
$fn$;
revoke all on function public.claim_newsletter_notices(integer) from public, anon, authenticated;
grant execute on function public.claim_newsletter_notices(integer) to service_role;

-- Newsletters whose state at the platform is due for another look. Claiming
-- moves next_check_at ahead, so two dispatchers never ask about the same one
-- and a crash is retried ten minutes later. Due is next_check_at alone, whatever
-- the status, so a killed approval does not stay in 'scheduling'.
create or replace function public.claim_newsletter_checks(p_limit integer default 20)
returns table (newsletter_id uuid)
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  return query
  update public.newsletters n set next_check_at = now() + interval '10 minutes'
   where n.id in (
     select q.id from public.newsletters q
      where q.next_check_at is not null and q.next_check_at <= now()
      order by q.next_check_at
      limit greatest(1, least(coalesce(p_limit, 20), 50)) for update skip locked)
  returning n.id;
end;
$fn$;
revoke all on function public.claim_newsletter_checks(integer) from public, anon, authenticated;
grant execute on function public.claim_newsletter_checks(integer) to service_role;

-- ------------------------------------------------------------
-- 9. pg_cron: call the web app only when something is due
-- ------------------------------------------------------------
create or replace function public.dispatch_newsletters()
returns void
language plpgsql
security definer
set search_path = public, vault, extensions
as $fn$
declare
  v_url    text;
  v_secret text;
begin
  perform public.expire_newsletter_requests();

  -- Exactly the conditions of the two claim functions, never wider: anything
  -- counted here that no claim ever takes would call the web app every minute.
  -- Keep in step.
  if not exists (
       select 1 from public.newsletter_requests q
        where (q.status = 'waiting' and q.asked_notice_at is null
               and q.expires_at > now() and q.created_at > now() - interval '1 day')
           or (q.status = 'waiting' and q.reminder_notice_at is null and q.asked_notice_at is not null
               and q.expires_at > now()
               and q.expires_at - now() <= case
                     when q.expires_at - q.created_at > interval '2 days' then interval '1 day'
                     else interval '2 hours' end
               and now() - q.created_at > interval '2 hours')
           or (q.status in ('expired','scheduled') and q.kind = 'send' and q.ended_notice_at is null
               and q.dropped_at is null
               and q.updated_at > now() - interval '1 day')
           or (q.kind = 'send' and q.dropped_at is not null and q.dropped_notice_at is null
               and q.dropped_at > now() - interval '1 day'))
     and not exists (
       select 1 from public.newsletters n where n.next_check_at is not null and n.next_check_at <= now())
  then
    return;
  end if;

  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'dispatch_secret' limit 1;
  exception when others then
    v_secret := null;
  end;
  v_url := public._app_base_url() || '/api/internal/newsletters/dispatch';
  if v_secret is null or v_secret = '' or v_url is null then
    raise warning 'dispatch_newsletters: dispatch_secret or app_base_url is not set, skipping.';
    return;
  end if;

  -- Fire and forget, empty body: the route claims its own work.
  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Dispatch-Secret', v_secret),
    body    := '{}'::jsonb
  );
end;
$fn$;
revoke all on function public.dispatch_newsletters() from public, anon, authenticated;

do $guard$
begin
  if exists (select 1 from cron.job where jobname = 'dispatch-newsletters') then
    perform cron.unschedule('dispatch-newsletters');
  end if;
end;
$guard$;
select cron.schedule('dispatch-newsletters', '* * * * *', $$select public.dispatch_newsletters()$$);
