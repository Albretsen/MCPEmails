-- Staging email watch pilot. Only the worker and the authenticated tool
-- handler use these tables. Persist the filter and mailbox references, never
-- a copy of a matched email, attachment or provider response.
CREATE TABLE IF NOT EXISTS public.email_watches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  api_key_id uuid NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
  inbox_id uuid NOT NULL REFERENCES public.inboxes(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  enabled boolean NOT NULL DEFAULT true,
  filters jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(filters) = 'object' AND octet_length(filters::text) <= 1800),
  cursor jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(cursor) = 'object' AND octet_length(cursor::text) <= 4096),
  last_checked_at timestamptz,
  next_check_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  leased_until timestamptz,
  last_error text CHECK (last_error ~ '^[a-z0-9_]{1,64}$'),
  failures integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  CHECK ((lease_token IS NULL) = (leased_until IS NULL)),
  UNIQUE (api_key_id, inbox_id, filters)
);
CREATE INDEX IF NOT EXISTS email_watches_due ON public.email_watches (next_check_at, id) WHERE enabled;
CREATE INDEX IF NOT EXISTS email_watches_inbox ON public.email_watches (inbox_id);
CREATE INDEX IF NOT EXISTS email_watches_workspace ON public.email_watches (workspace_id);

CREATE TABLE IF NOT EXISTS public.email_watch_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  watch_id uuid NOT NULL REFERENCES public.email_watches(id) ON DELETE CASCADE,
  message_id text NOT NULL CHECK (octet_length(message_id) BETWEEN 1 AND 2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  UNIQUE (watch_id, message_id)
);
CREATE INDEX IF NOT EXISTS email_watch_items_pending
  ON public.email_watch_items (watch_id, created_at, id) WHERE acknowledged_at IS NULL;
CREATE INDEX IF NOT EXISTS email_watch_items_retention
  ON public.email_watch_items (acknowledged_at) WHERE acknowledged_at IS NOT NULL;

ALTER TABLE public.email_watches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_watch_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_watches, public.email_watch_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.email_watches TO service_role;
GRANT UPDATE (enabled, cursor, last_checked_at, next_check_at, lease_token, leased_until, last_error, failures)
  ON public.email_watches TO service_role;
GRANT SELECT, INSERT ON public.email_watch_items TO service_role;
GRANT UPDATE (acknowledged_at) ON public.email_watch_items TO service_role;

-- Serialize concurrent creates under the same key. Check duplicate first so
-- callers can recover an existing watch even when all ten slots are taken.
CREATE OR REPLACE FUNCTION public.guard_email_watch()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.enabled <> NEW.enabled THEN
      NEW.lease_token := NULL;
      NEW.leased_until := NULL;
      NEW.next_check_at := now();
    END IF;
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.api_keys k
    WHERE k.id = NEW.api_key_id AND k.workspace_id = NEW.workspace_id
      AND k.deleted_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now())
    FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.inboxes i
      WHERE i.id = NEW.inbox_id AND i.workspace_id = NEW.workspace_id AND i.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'email_watch_invalid_owner' USING ERRCODE = '23503';
  END IF;
  IF (SELECT count(*) FROM public.email_watches w WHERE w.api_key_id = NEW.api_key_id) >= 10
    AND NOT EXISTS (SELECT 1 FROM public.email_watches w
                    WHERE w.api_key_id = NEW.api_key_id AND w.inbox_id = NEW.inbox_id AND w.filters = NEW.filters)
  THEN
    RAISE EXCEPTION 'email_watch_limit' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_email_watch() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER guard_email_watch BEFORE INSERT OR UPDATE OF enabled ON public.email_watches
  FOR EACH ROW EXECUTE FUNCTION public.guard_email_watch();

CREATE OR REPLACE FUNCTION public.lease_email_watches(p_limit integer DEFAULT 5)
RETURNS SETOF public.email_watches LANGUAGE sql SET search_path = '' AS $$
  UPDATE public.email_watches w
     SET lease_token = gen_random_uuid(), leased_until = now() + interval '120 seconds'
   WHERE w.id IN (
     SELECT q.id FROM public.email_watches q
      WHERE q.enabled AND q.next_check_at <= now() AND (q.leased_until IS NULL OR q.leased_until <= now())
      ORDER BY q.next_check_at, q.id
      LIMIT greatest(0, least(coalesce(p_limit, 5), 10)) FOR UPDATE SKIP LOCKED
   )
   RETURNING w.*;
$$;
REVOKE ALL ON FUNCTION public.lease_email_watches(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lease_email_watches(integer) TO service_role;

-- Insert and advance as a single commit. An old worker cannot overwrite a
-- newer lease. A full queue keeps its checkpoint and retries the entire page.
-- Returns number inserted, -1 for a lost lease, -2 for a full queue.
CREATE OR REPLACE FUNCTION public.finish_email_watch(
  p_watch_id uuid, p_lease_token uuid, p_cursor jsonb, p_message_ids text[],
  p_error text DEFAULT NULL, p_more boolean DEFAULT false
)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_added integer := 0;
  v_new text[];
BEGIN
  PERFORM 1 FROM public.email_watches
    WHERE id = p_watch_id AND enabled AND lease_token = p_lease_token AND leased_until > clock_timestamp()
    FOR UPDATE;
  IF NOT FOUND THEN RETURN -1; END IF;

  IF p_error IS NULL THEN
    IF p_message_ids IS NULL OR cardinality(p_message_ids) > 100 OR array_position(p_message_ids, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'email_watch_invalid_batch' USING ERRCODE = '22023';
    END IF;
    SELECT array_agg(DISTINCT m) INTO v_new FROM unnest(p_message_ids) m
      WHERE NOT EXISTS (SELECT 1 FROM public.email_watch_items i WHERE i.watch_id = p_watch_id AND i.message_id = m);
    IF coalesce(cardinality(v_new),0) + (SELECT count(*) FROM public.email_watch_items
                                         WHERE watch_id = p_watch_id AND acknowledged_at IS NULL) > 1000 THEN
      p_error := 'queue_full';
      v_added := -2;
    ELSE
      INSERT INTO public.email_watch_items(watch_id, message_id)
        SELECT p_watch_id, m FROM unnest(v_new) m ON CONFLICT (watch_id, message_id) DO NOTHING;
      GET DIAGNOSTICS v_added = ROW_COUNT;
    END IF;
  END IF;

  UPDATE public.email_watches
     SET lease_token = NULL, leased_until = NULL, last_checked_at = now(), last_error = p_error,
         failures = CASE WHEN p_error IS NULL THEN 0 ELSE failures + 1 END,
         cursor = CASE WHEN p_error IS NULL THEN p_cursor ELSE cursor END,
         next_check_at = CASE
           WHEN p_error IS NOT NULL THEN now() + interval '5 minutes' * (1 << least(failures, 6))
           WHEN p_more THEN now()
           ELSE now() + interval '5 minutes'
         END
   WHERE id = p_watch_id;
  RETURN v_added;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_email_watch(uuid,uuid,jsonb,text[],text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_email_watch(uuid,uuid,jsonb,text[],text,boolean) TO service_role;

-- Hosted only. Runs as the cron owner, with no additional definer rights.
-- Match the lease query before reading Vault or scheduling any network work.
CREATE OR REPLACE FUNCTION public.dispatch_email_watches()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_url text;
  v_secret text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.email_watches
     WHERE enabled AND next_check_at <= now() AND (leased_until IS NULL OR leased_until <= now())
  ) THEN RETURN; END IF;
  -- Deliberately staging-only. No production mailbox routing until launch.
  IF public._app_base_url() IS DISTINCT FROM 'https://staging.mcpemails.com' THEN RETURN; END IF;
  v_url := public._functions_base_url() || '/mcp-server/email-watch-dispatch';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'dispatch_secret' LIMIT 1;
  IF v_url IS NULL OR nullif(v_secret,'') IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url := v_url, body := '{}'::jsonb,
    headers := '{"x-region":"eu-central-1"}'::jsonb || jsonb_build_object('Content-Type', 'application/json', 'X-Dispatch-Secret', v_secret)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.dispatch_email_watches() FROM PUBLIC, anon, authenticated, service_role;

SELECT cron.schedule('dispatch-email-watches', '* * * * *', $$SELECT public.dispatch_email_watches()$$);

-- Keep acknowledged references through overlapping scans. Pending references
-- are bounded per watch and remain available until acknowledged or removed.
SELECT cron.schedule('retain-email-watches', '23 * * * *', $job$
  DELETE FROM public.email_watch_items WHERE id IN (
    SELECT id FROM public.email_watch_items WHERE acknowledged_at < now() - interval '30 days'
    ORDER BY acknowledged_at LIMIT 5000
  );
  DELETE FROM public.email_watches WHERE id IN (
    SELECT w.id FROM public.email_watches w
      JOIN public.api_keys k ON k.id = w.api_key_id
      JOIN public.inboxes i ON i.id = w.inbox_id
      JOIN public.workspaces x ON x.id = w.workspace_id
     WHERE k.deleted_at IS NOT NULL OR i.deleted_at IS NOT NULL OR x.deleted_at IS NOT NULL
        -- OAuth rotates an hour-long access token on the same key. Only the
        -- expiry of the underlying grant means the connection has ended.
        OR (k.expires_at <= now() AND NOT EXISTS (
          SELECT 1 FROM public.oauth_refresh_tokens r
           WHERE r.api_key_id = k.id AND r.revoked_at IS NULL AND r.expires_at > now()
        ))
     LIMIT 100
  );
$job$);
