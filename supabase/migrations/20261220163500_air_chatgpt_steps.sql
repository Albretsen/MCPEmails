-- Diagnostic milestones only. No new identifiers, URLs, OAuth data or account details.
-- One browser can try several methods. Never sum method counts as unique visitors.
create table public.air_chatgpt_steps (
  subject_id text not null check (subject_id ~ '^[a-f0-9]{32}$'),
  revision smallint not null default 1 check (revision = 1),
  arm text not null check (arm in ('control','air')),
  step text not null check (step in (
    'google', 'github', 'microsoft', 'password',
    'password_error', 'password_invalid', 'confirmation', 'app_handoff',
    'login_google', 'login_github', 'login_microsoft', 'login_password',
    'login_error', 'login_magic', 'login_sso', 'signup_request',
    'login_request', 'callback_error', 'cancelled', 'return_existing',
    'return_recent'
  )),
  seen_at timestamptz not null default clock_timestamp(),
  primary key(subject_id, revision, step)
);
alter table public.air_chatgpt_steps enable row level security;
revoke all on public.air_chatgpt_steps from public, anon, authenticated;
grant select, insert on public.air_chatgpt_steps to service_role;
create index air_chatgpt_steps_seen on public.air_chatgpt_steps(seen_at);
