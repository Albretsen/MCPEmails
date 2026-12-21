-- Existing address books remain read-only. Enable new capabilities explicitly.
alter table public.address_book_connections
  add column writes boolean not null default false,
  add column grant_revision uuid not null default gen_random_uuid(),
  drop constraint address_book_connections_provider_check,
  add constraint address_book_connections_provider_check check (provider in ('graph','google','carddav','vcf')),
  add constraint contact_snapshot_read_only check (provider <> 'vcf' or not writes);
alter table public.calendar_rollout
  add column contact_writes boolean not null default false,
  add column contact_imports boolean not null default false;

-- Leave paused and restricted installations unchanged. Keep contact_providers
-- compatible with the previous deployment during the staging rollout.
update public.calendar_rollout
   set contact_writes = writes, contact_imports = true
 where id and enabled and contact_providers @> array['google','graph','carddav'];

create table public.contact_reviews (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.address_book_connections(id) on delete cascade,
  payload text not null,
  approved boolean not null default false,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index contact_reviews_connection on public.contact_reviews(connection_id,expires_at);
create index contact_reviews_expiry on public.contact_reviews(expires_at);
alter table public.contact_reviews enable row level security;
revoke all on public.contact_reviews from public, anon, authenticated;
grant select,insert,update,delete on public.contact_reviews to service_role;

-- Token rotation leaves grants intact. Changes of authority invalidate all reviews.
create function public.contact_grant_changed() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.grant_revision := gen_random_uuid();
  delete from public.contact_reviews where connection_id = old.id;
  return new;
end
$$;
revoke all on function public.contact_grant_changed() from public, anon, authenticated, service_role;
create trigger contact_grant_changed before update of
  writes, grant_revision, user_id, workspace_id, api_key_id, provider, label
on public.address_book_connections for each row execute function public.contact_grant_changed();

create function public.contact_rollout_changed() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
  update public.address_book_connections set grant_revision = gen_random_uuid() where writes;
  return null;
end
$$;
revoke all on function public.contact_rollout_changed() from public, anon, authenticated, service_role;
create trigger contact_rollout_changed after update of
  enabled, contact_providers, contact_writes, workspace_ids or delete
on public.calendar_rollout for each row execute function public.contact_rollout_changed();

select cron.schedule('contact-expire-reviews', '*/5 * * * *', $$
  delete from public.contact_reviews where expires_at <= now()
$$);

-- Keep all live kinds, including any added by other releases. Read under
-- the same lock as the replacement, and handle either CHECK representation
-- used in 20261201220000. Never replace an unrecognised constraint.
DO $$
DECLARE
  v_def text;
  v_values text[];
  v_extra text[] := ARRAY[
    'contact_approved',
    'contact_rejected',
    'contact_created',
    'contact_updated',
    'contact_deleted'
  ];
BEGIN
  LOCK TABLE public.workspace_audit_events IN ACCESS EXCLUSIVE MODE;
  SELECT pg_get_constraintdef(c.oid) INTO STRICT v_def
    FROM pg_constraint c
   WHERE c.conrelid = 'public.workspace_audit_events'::regclass
     AND c.conname = 'workspace_audit_events_kind_check';
  IF v_def ~ '''\{' THEN
    v_values := substring(v_def from '''(\{[^}]*\})''')::text[];
  ELSE
    v_values := ARRAY(SELECT (regexp_matches(v_def, '''([a-z_0-9]+)''', 'g'))[1]);
  END IF;
  IF coalesce(cardinality(v_values), 0) = 0 OR NOT ('invite_sent' = ANY(v_values)) THEN
    RAISE EXCEPTION 'Unexpected workspace audit kind check';
  END IF;
  IF v_extra <@ v_values THEN RETURN; END IF;
  SELECT array_agg(DISTINCT v ORDER BY v) INTO v_values
    FROM unnest(v_values || v_extra) AS v;
  ALTER TABLE public.workspace_audit_events DROP CONSTRAINT workspace_audit_events_kind_check;
  EXECUTE format(
    'ALTER TABLE public.workspace_audit_events ADD CONSTRAINT workspace_audit_events_kind_check CHECK (kind = ANY (%L::text[]))',
    v_values
  );
END
$$;
