-- Hosted staging only. A failed delivery is not an acknowledgement.
DO $migration$
BEGIN
IF to_regclass('public.mcp_event_callbacks') IS NULL THEN RETURN; END IF;

ALTER TABLE public.mcp_event_callbacks ADD COLUMN revision bigint NOT NULL DEFAULT 1;
ALTER TABLE public.email_watch_items
  ADD COLUMN event_revision bigint,
  ADD COLUMN event_failed_at timestamptz,
  ADD CONSTRAINT email_watch_delivery_terminal CHECK (
    event_failed_at IS NULL OR
    (acknowledged_at IS NULL AND event_due_at = 'infinity' AND event_lease_token IS NULL)
  );
GRANT UPDATE(event_failed_at,event_revision) ON public.email_watch_items TO service_role;
-- Repair terminal failures recorded by the pilot. Keep their delivery IDs
-- for deduplication without automatically replaying previously closed mail.
UPDATE public.email_watch_items i
   SET event_failed_at = acknowledged_at, acknowledged_at = NULL, event_due_at = 'infinity'
  FROM public.email_watches w
 WHERE w.id = i.watch_id AND w.mcp_subscription_id IS NOT NULL
   AND i.acknowledged_at IS NOT NULL AND i.event_status NOT BETWEEN 200 AND 299;
CREATE INDEX email_watch_failed_retention ON public.email_watch_items(event_failed_at)
  WHERE event_failed_at IS NOT NULL;
CREATE INDEX email_watch_event_pending ON public.email_watch_items(watch_id)
  WHERE acknowledged_at IS NULL AND event_failed_at IS NULL;

-- An IMAP UID belongs to a particular UIDVALIDITY. Purge references, even
-- acknowledged IDs, atomically with an event watch's new baseline. This
-- trigger grants neither a general DELETE capability nor direct RPC access.
CREATE OR REPLACE FUNCTION public.reset_event_uids()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.email_watch_items WHERE watch_id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.reset_event_uids() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER reset_event_uids AFTER UPDATE OF cursor ON public.email_watches
  FOR EACH ROW WHEN (
    NEW.mcp_subscription_id IS NOT NULL AND
    OLD.cursor->>'uidValidity' <> NEW.cursor->>'uidValidity'
  ) EXECUTE FUNCTION public.reset_event_uids();

CREATE OR REPLACE FUNCTION public.finish_email_watch(
  p_watch_id uuid, p_lease_token uuid, p_cursor jsonb, p_message_ids text[],
  p_error text DEFAULT NULL, p_more boolean DEFAULT false
)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_added integer := 0;
  v_new text[];
  is_event boolean;
  rebase boolean;
BEGIN
  SELECT mcp_subscription_id IS NOT NULL,
         mcp_subscription_id IS NOT NULL AND cursor->>'uidValidity' <> p_cursor->>'uidValidity'
    INTO is_event, rebase FROM public.email_watches
    WHERE id = p_watch_id AND enabled AND lease_token = p_lease_token AND leased_until > clock_timestamp()
    FOR UPDATE;
  IF NOT FOUND THEN RETURN -1; END IF;

  IF p_error IS NULL THEN
    IF (rebase AND cardinality(p_message_ids) <> 0) OR p_message_ids IS NULL OR cardinality(p_message_ids) > 100 OR array_position(p_message_ids, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'email_watch_invalid_batch' USING ERRCODE = '22023';
    END IF;
    SELECT array_agg(DISTINCT m) INTO v_new FROM unnest(p_message_ids) m
      WHERE NOT EXISTS (SELECT 1 FROM public.email_watch_items i WHERE i.watch_id = p_watch_id AND i.message_id = m);
    IF coalesce(cardinality(v_new),0) + (SELECT count(*) FROM public.email_watch_items
                                         WHERE watch_id = p_watch_id AND acknowledged_at IS NULL AND event_failed_at IS NULL) > 1000 THEN
      p_error := 'queue_full';
      v_added := -2;
    ELSE
      INSERT INTO public.email_watch_items(watch_id, message_id, event_due_at)
        SELECT p_watch_id, m, CASE WHEN is_event THEN now() ELSE 'infinity'::timestamptz END FROM unnest(v_new) m ON CONFLICT (watch_id, message_id) DO NOTHING;
      GET DIAGNOSTICS v_added = ROW_COUNT;
    END IF;
  END IF;

  UPDATE public.email_watches
     SET lease_token = NULL, leased_until = NULL, last_checked_at = now(), last_error = CASE
           WHEN p_error IS NULL AND rebase THEN 'watch_uidvalidity_rebased'
           ELSE p_error END,
         failures = CASE WHEN p_error IS NULL THEN 0 ELSE failures + 1 END,
         cursor = CASE WHEN p_error IS NULL THEN p_cursor ELSE cursor END,
         next_check_at = CASE
           WHEN is_event AND p_error = 'queue_full' THEN now() + interval '1 minute'
           WHEN is_event AND p_error IS NOT NULL THEN now() + interval '1 minute' * least(15,1 << least(failures,4))
           WHEN p_error IS NOT NULL THEN now() + interval '5 minutes' * (1 << least(failures, 6))
           WHEN p_more THEN now()
           -- Schedule from lease start. Five seconds of slack absorbs dispatch jitter.
           WHEN is_event THEN greatest(now(), leased_until - interval '65 seconds')
           ELSE now() + interval '5 minutes'
         END
   WHERE id = p_watch_id;
  RETURN v_added;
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
       SET revision = revision + 1, previous_callback = callback, rotated_at = now(), callback = p_callback, expires_at = p_expires_at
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
     SET event_revision = c.revision, event_lease_token = gen_random_uuid(), event_due_at = now() + interval '120 seconds'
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
       AND i.event_revision = c.revision AND i.acknowledged_at IS NULL AND i.event_due_at > clock_timestamp()
       AND w.enabled AND c.expires_at > clock_timestamp()
  );
$$;

CREATE OR REPLACE FUNCTION public.finish_mcp_event(p_item_id uuid,p_lease_token uuid,p_status integer)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_watch_id uuid;
  v_revision bigint;
  v_attempt integer;
  v_full boolean;
  v_success boolean := coalesce(p_status BETWEEN 200 AND 299,false);
  v_retry boolean;
BEGIN
  -- Same lock order as a renewal, reset or unsubscribe. Read the current
  -- callback generation after acquiring the watch lock.
  SELECT w.id, w.last_error = 'queue_full' INTO v_watch_id, v_full
    FROM public.email_watches w JOIN public.email_watch_items i ON i.watch_id = w.id
    WHERE i.id = p_item_id AND w.mcp_subscription_id IS NOT NULL AND w.enabled
    FOR UPDATE OF w;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT i.event_revision, i.event_attempts + 1 INTO v_revision, v_attempt
    FROM public.email_watch_items i
    WHERE i.id = p_item_id AND i.event_lease_token = p_lease_token
      AND i.event_due_at > clock_timestamp() AND i.acknowledged_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  -- A failure (including HTTP 410) from the old callback must never stop
  -- the renewed subscription. Retry with the same event ID and new secret.
  IF NOT v_success AND NOT EXISTS (
    SELECT FROM public.mcp_event_callbacks c WHERE c.watch_id = v_watch_id
      AND c.revision = v_revision AND c.expires_at > clock_timestamp()
  ) THEN
    UPDATE public.email_watch_items SET event_lease_token = NULL, event_due_at = now()
      WHERE id = p_item_id;
    RETURN false;
  END IF;
  IF p_status = 410 THEN
    DELETE FROM public.email_watches WHERE id = v_watch_id;
    RETURN FOUND;
  END IF;

  -- 32 attempts over about seven hours. Preserve the final status for
  -- inspection, with the same bounded retention as accepted deliveries.
  v_retry := v_attempt < 32 AND (coalesce(p_status,0) IN (0,408,425,429) OR p_status BETWEEN 500 AND 599);
  UPDATE public.email_watch_items
    SET event_lease_token = NULL, event_attempts = v_attempt, event_status = coalesce(p_status,0),
        event_due_at = CASE WHEN v_retry THEN now() + interval '1 minute' * least(15,1 << least(v_attempt-1,4))
                            ELSE 'infinity'::timestamptz END,
        acknowledged_at = CASE WHEN v_success THEN now() END,
        event_failed_at = CASE WHEN NOT (v_success OR v_retry) THEN now() END
    WHERE id = p_item_id;

  -- Resume a blocked scan immediately when deliveries free space. The
  -- one-minute fallback covers a raced scan or an abandoned worker.
  IF v_full AND NOT v_retry THEN
    UPDATE public.email_watches SET next_check_at = now()
      WHERE id = v_watch_id AND lease_token IS NULL AND next_check_at > now();
  END IF;
  RETURN true;
END;
$$;

PERFORM cron.schedule('retain-email-watches','* * * * *',$job$
  DELETE FROM public.email_watch_items WHERE id IN (
    SELECT id FROM public.email_watch_items WHERE acknowledged_at < now() - interval '30 days'
    ORDER BY acknowledged_at LIMIT 5000
  );
  DELETE FROM public.email_watch_items WHERE id IN (
    SELECT id FROM public.email_watch_items WHERE event_failed_at < now() - interval '30 days'
    ORDER BY event_failed_at LIMIT 5000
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

END;
$migration$;
