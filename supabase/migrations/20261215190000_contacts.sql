-- Address book connections are explicit per-key grants. Existing connections
-- retain their encrypted secrets and start read-only unless already opted in.
CREATE TABLE IF NOT EXISTS public.address_book_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  api_key_id uuid NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
  provider text NOT NULL,
  label text NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 80),
  secret text NOT NULL,
  UNIQUE (api_key_id, provider, label)
);
ALTER TABLE public.address_book_connections
  ADD COLUMN IF NOT EXISTS writes boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS grant_revision uuid NOT NULL DEFAULT gen_random_uuid(),
  DROP CONSTRAINT IF EXISTS address_book_connections_provider_check,
  ADD CONSTRAINT address_book_connections_provider_check CHECK (provider IN ('google','graph','carddav','vcf')),
  DROP CONSTRAINT IF EXISTS contact_snapshot_read_only,
  ADD CONSTRAINT contact_snapshot_read_only CHECK (provider <> 'vcf' OR NOT writes);
ALTER TABLE public.address_book_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.address_book_connections FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.address_book_connections TO service_role;

-- Only operators can change the singleton. An empty workspace list allows
-- nobody. NULL explicitly enables all workspaces, subject to individual grants.
CREATE TABLE IF NOT EXISTS public.contact_rollout (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  contact_providers text[] NOT NULL DEFAULT '{}' CHECK (
    contact_providers <@ ARRAY['google','graph','carddav']
  ),
  contact_imports boolean NOT NULL DEFAULT false,
  contact_writes boolean NOT NULL DEFAULT false,
  workspace_ids uuid[] DEFAULT '{}'
);
ALTER TABLE public.contact_rollout ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contact_rollout FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.contact_rollout TO service_role;
INSERT INTO public.contact_rollout DEFAULT VALUES ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.contact_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.address_book_connections(id) ON DELETE CASCADE,
  payload text NOT NULL,
  approved boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);
CREATE INDEX IF NOT EXISTS contact_reviews_connection ON public.contact_reviews(connection_id, expires_at);
CREATE INDEX IF NOT EXISTS contact_reviews_expiry ON public.contact_reviews(expires_at);
ALTER TABLE public.contact_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contact_reviews FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contact_reviews TO service_role;

-- Refreshing a token preserves its grant. A grant change withdraws pending
-- approvals and stops confirmations that already claimed their review row.
CREATE OR REPLACE FUNCTION public.contact_grant_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  NEW.grant_revision := gen_random_uuid();
  DELETE FROM public.contact_reviews WHERE connection_id = OLD.id;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.contact_grant_changed() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS contact_grant_changed ON public.address_book_connections;
CREATE TRIGGER contact_grant_changed BEFORE UPDATE OF
  writes, grant_revision, user_id, workspace_id, api_key_id, provider, label
ON public.address_book_connections FOR EACH ROW EXECUTE FUNCTION public.contact_grant_changed();

CREATE OR REPLACE FUNCTION public.contact_policy_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NULL; END IF;
  UPDATE public.address_book_connections SET grant_revision = gen_random_uuid() WHERE writes;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.contact_policy_changed() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS contact_policy_changed ON public.contact_rollout;
CREATE TRIGGER contact_policy_changed AFTER UPDATE OR DELETE ON public.contact_rollout
  FOR EACH ROW EXECUTE FUNCTION public.contact_policy_changed();

-- Expiration is checked at decision and consumption even if cleanup is delayed.
SELECT cron.schedule('contact-expire-reviews', '*/5 * * * *', $$
  DELETE FROM public.contact_reviews WHERE expires_at <= now()
$$);

-- Keep all live kinds, including any added by other releases. Read under
-- the same lock as the replacement, and handle either CHECK representation
-- used in 20261201220000. Never replace an unrecognised constraint.
DO $$
DECLARE
  v_def text;
  v_values text[];
  v_extra text[] := ARRAY[
    'address_book_connected',
    'address_book_disconnected',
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
