-- Staging pilot. Keep configuration and pending deliveries separate from
-- manual watches even for identical filters. Reuse the pilot's checkpoint,
-- atomic page commit, deduplication, leases and bounded retention.
DO $migration$
BEGIN
IF to_regclass('public.email_watches') IS NULL THEN
  RAISE NOTICE 'No email watch pilot installed, skipping MCP Events';
  RETURN;
END IF;

ALTER TABLE public.email_watches
  ADD COLUMN mcp_subscription_id text UNIQUE CHECK (octet_length(mcp_subscription_id) BETWEEN 1 AND 200),
  DROP CONSTRAINT email_watches_api_key_id_inbox_id_filters_key;
CREATE UNIQUE INDEX email_watches_manual ON public.email_watches(api_key_id,inbox_id,filters)
  WHERE mcp_subscription_id IS NULL;

-- callback is the encrypted (destination, signing secret) pair. Never return
-- these fields to the scan worker or the user's manual watch tooling.
CREATE TABLE public.mcp_event_callbacks (
  watch_id uuid PRIMARY KEY REFERENCES public.email_watches(id) ON DELETE CASCADE,
  callback text NOT NULL CHECK (octet_length(callback) BETWEEN 1 AND 16384),
  previous_callback text,
  rotated_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE INDEX mcp_event_expiration ON public.mcp_event_callbacks(expires_at);
ALTER TABLE public.mcp_event_callbacks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_event_callbacks FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.mcp_event_callbacks TO service_role;

ALTER TABLE public.email_watch_items
  ADD COLUMN event_lease_token uuid,
  ADD COLUMN event_due_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN event_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN event_status integer;
GRANT UPDATE(event_lease_token,event_due_at,event_attempts,event_status) ON public.email_watch_items TO service_role;
CREATE INDEX email_watch_event_due ON public.email_watch_items(watch_id,event_due_at,id)
  WHERE acknowledged_at IS NULL;

CREATE OR REPLACE FUNCTION public.lease_email_watches(p_limit integer DEFAULT 5)
RETURNS SETOF public.email_watches LANGUAGE sql SET search_path = '' AS $$
  UPDATE public.email_watches w
     SET lease_token = gen_random_uuid(), leased_until = now() + interval '120 seconds'
   WHERE w.id IN (
     SELECT q.id FROM public.email_watches q
      WHERE q.enabled AND q.next_check_at <= now() AND (q.leased_until IS NULL OR q.leased_until <= now())
        AND (q.mcp_subscription_id IS NULL OR EXISTS (
          SELECT 1 FROM public.mcp_event_callbacks c WHERE c.watch_id = q.id AND c.expires_at > now()
        ))
      ORDER BY q.next_check_at, q.id
      LIMIT greatest(0, least(coalesce(p_limit, 5), 10)) FOR UPDATE SKIP LOCKED
   )
   RETURNING w.*;
$$;

-- Serialize all watch creates for a credential. Only actual duplicates may
-- bypass the cap so a new destination cannot reuse a manual watch's slot.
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
                    WHERE w.api_key_id = NEW.api_key_id AND w.inbox_id = NEW.inbox_id AND w.filters = NEW.filters
                    AND w.mcp_subscription_id IS NOT DISTINCT FROM NEW.mcp_subscription_id)
  THEN
    RAISE EXCEPTION 'email_watch_limit' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.subscribe_mcp_event(
  p_subscription_id text, p_api_key_id uuid, p_workspace_id uuid, p_inbox_id uuid,
  p_filters jsonb, p_cursor jsonb, p_callback text, p_expires_at timestamptz
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_subscription_id IS NULL OR p_expires_at IS NULL OR p_expires_at <= clock_timestamp()
     OR NOT isfinite(p_expires_at) THEN
    RAISE EXCEPTION 'invalid_subscription' USING ERRCODE = '22023';
  END IF;
  -- Serialize retries, unsubscribe and refresh even before a watch exists.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subscription_id, 0));
  SELECT id INTO v_id FROM public.email_watches
    WHERE mcp_subscription_id = p_subscription_id AND api_key_id = p_api_key_id
      AND workspace_id = p_workspace_id AND inbox_id = p_inbox_id AND filters = p_filters
    FOR UPDATE;
  IF v_id IS NOT NULL THEN
    UPDATE public.mcp_event_callbacks
       SET previous_callback = callback, rotated_at = now(), callback = p_callback, expires_at = p_expires_at
     WHERE watch_id = v_id AND expires_at > clock_timestamp();
    IF FOUND THEN RETURN; END IF;
    -- No replay after expiration: create a fresh checkpoint and queue.
    DELETE FROM public.email_watches WHERE id = v_id;
  END IF;
  INSERT INTO public.email_watches(mcp_subscription_id,api_key_id,workspace_id,inbox_id,filters,cursor)
    VALUES(p_subscription_id,p_api_key_id,p_workspace_id,p_inbox_id,p_filters,p_cursor)
    RETURNING id INTO v_id;
  INSERT INTO public.mcp_event_callbacks(watch_id,callback,expires_at) VALUES(v_id,p_callback,p_expires_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.unsubscribe_mcp_event(p_subscription_id text, p_api_key_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subscription_id, 0));
  DELETE FROM public.email_watches WHERE mcp_subscription_id = p_subscription_id AND api_key_id = p_api_key_id;
END;
$$;

-- event_due_at doubles as the lease deadline. An abandoned claim becomes
-- visible again after 120s. The item UUID is stable across all attempts.
CREATE OR REPLACE FUNCTION public.lease_mcp_events(p_limit integer DEFAULT 5)
RETURNS TABLE(subscription_id text,api_key_id uuid,workspace_id uuid,inbox_id uuid,
  item_id uuid,message_id text,created_at timestamptz,lease_token uuid,
  callback text,previous_callback text,expires_at timestamptz)
LANGUAGE sql SET search_path = '' AS $$
  WITH due AS (
    SELECT i.id FROM public.email_watch_items i
      JOIN public.email_watches w ON w.id = i.watch_id
      JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
     WHERE i.acknowledged_at IS NULL AND i.event_due_at <= now() AND w.enabled AND c.expires_at > now()
     ORDER BY i.event_due_at,i.id
     LIMIT greatest(0,least(coalesce(p_limit,5),30)) FOR UPDATE OF i SKIP LOCKED
  )
  UPDATE public.email_watch_items i
     SET event_lease_token = gen_random_uuid(), event_due_at = now() + interval '120 seconds'
    FROM due, public.email_watches w JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
   WHERE i.id = due.id AND i.watch_id = w.id
   RETURNING w.mcp_subscription_id,w.api_key_id,w.workspace_id,w.inbox_id,
     i.id,i.message_id,i.created_at,i.event_lease_token,c.callback,
     CASE WHEN c.rotated_at > now() - interval '5 minutes' THEN c.previous_callback END,c.expires_at;
$$;

-- The edge worker also rechecks mailbox permissions and OAuth grant validity
-- before sending. An unsubscribe or expiry while queued invalidates the lease.
CREATE OR REPLACE FUNCTION public.mcp_event_active(p_item_id uuid,p_lease_token uuid)
RETURNS boolean LANGUAGE sql SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.email_watch_items i
      JOIN public.email_watches w ON w.id = i.watch_id
      JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
     WHERE i.id = p_item_id AND i.event_lease_token = p_lease_token
       AND i.acknowledged_at IS NULL AND i.event_due_at > clock_timestamp()
       AND w.enabled AND c.expires_at > clock_timestamp()
  );
$$;

CREATE OR REPLACE FUNCTION public.finish_mcp_event(p_item_id uuid,p_lease_token uuid,p_status integer)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_watch_id uuid;
BEGIN
  IF p_status = 410 THEN
    -- Lock parent before child as in the scan commit and cascading delete.
    SELECT w.id INTO v_watch_id FROM public.email_watches w
      JOIN public.email_watch_items i ON i.watch_id = w.id
      WHERE i.id = p_item_id AND w.mcp_subscription_id IS NOT NULL FOR UPDATE OF w;
    PERFORM 1 FROM public.email_watch_items WHERE id = p_item_id FOR UPDATE;
    IF NOT public.mcp_event_active(p_item_id,p_lease_token) THEN RETURN false; END IF;
    DELETE FROM public.email_watches WHERE id = v_watch_id;
    RETURN FOUND;
  END IF;
  UPDATE public.email_watch_items
    SET event_lease_token = NULL, event_attempts = event_attempts + 1, event_status = p_status,
        event_due_at = now() + interval '1 minute' * (1 << least(event_attempts,6)),
        acknowledged_at = CASE WHEN event_attempts < 7 AND
            (p_status IN (0,408,425,429) OR p_status BETWEEN 500 AND 599)
          THEN NULL ELSE now() END
    WHERE id = p_item_id AND event_lease_token = p_lease_token AND event_due_at > clock_timestamp()
      AND acknowledged_at IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION
  public.subscribe_mcp_event(text,uuid,uuid,uuid,jsonb,jsonb,text,timestamptz),
  public.unsubscribe_mcp_event(text,uuid),public.lease_mcp_events(integer),
  public.mcp_event_active(uuid,uuid),public.finish_mcp_event(uuid,uuid,integer)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
  public.subscribe_mcp_event(text,uuid,uuid,uuid,jsonb,jsonb,text,timestamptz),
  public.unsubscribe_mcp_event(text,uuid),public.lease_mcp_events(integer),
  public.mcp_event_active(uuid,uuid),public.finish_mcp_event(uuid,uuid,integer)
  TO service_role;

-- Keep the pilot's single cron job. Recheck the expiry predicate under
-- the watch lock so concurrent refreshes never lose their new subscription.
CREATE OR REPLACE FUNCTION public.dispatch_email_watches()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_url text;
  v_secret text;
  v_id uuid;
BEGIN
  IF public._app_base_url() IS DISTINCT FROM 'https://staging.mcpemails.com' THEN RETURN; END IF;
  FOR v_id IN
    SELECT w.id FROM public.email_watches w JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
      WHERE c.expires_at <= now() LIMIT 100 FOR UPDATE OF w SKIP LOCKED
  LOOP
    DELETE FROM public.email_watches w WHERE w.id = v_id
      AND EXISTS (SELECT 1 FROM public.mcp_event_callbacks c WHERE c.watch_id = v_id AND c.expires_at <= now());
  END LOOP;
  UPDATE public.mcp_event_callbacks SET previous_callback = NULL, rotated_at = NULL
    WHERE rotated_at <= now() - interval '5 minutes';
  IF NOT EXISTS (
    SELECT 1 FROM public.email_watches
     WHERE enabled AND next_check_at <= now() AND (leased_until IS NULL OR leased_until <= now())
  ) AND NOT EXISTS (
    SELECT 1 FROM public.email_watch_items i
      JOIN public.email_watches w ON w.id = i.watch_id
      JOIN public.mcp_event_callbacks c ON c.watch_id = w.id
     WHERE i.acknowledged_at IS NULL AND i.event_due_at <= now() AND w.enabled AND c.expires_at > now()
  ) THEN RETURN; END IF;
  v_url := public._functions_base_url() || '/mcp-server/email-watch-dispatch';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'dispatch_secret' LIMIT 1;
  IF v_url IS NULL OR nullif(v_secret,'') IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url := v_url, body := '{}'::jsonb,
    headers := '{"x-region":"eu-central-1"}'::jsonb || jsonb_build_object('Content-Type', 'application/json', 'X-Dispatch-Secret', v_secret)
  );
END;
$$;
END;
$migration$;
