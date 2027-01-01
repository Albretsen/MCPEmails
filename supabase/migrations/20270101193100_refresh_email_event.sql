-- A temporary provider outage must not prevent a verified client from
-- renewing its existing grant. Never recreate a deleted or expired watch.
DO $migration$
BEGIN
IF to_regclass('public.mcp_event_callbacks') IS NULL THEN RETURN; END IF;
CREATE OR REPLACE FUNCTION public.refresh_mcp_event(
  p_subscription_id text, p_api_key_id uuid, p_workspace_id uuid, p_inbox_id uuid,
  p_filters jsonb, p_callback text, p_expires_at timestamptz
) RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_expires_at IS NULL OR NOT isfinite(p_expires_at) OR p_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'invalid_subscription' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subscription_id, 0));
  SELECT id INTO v_id FROM public.email_watches
    WHERE mcp_subscription_id = p_subscription_id AND api_key_id = p_api_key_id
      AND workspace_id = p_workspace_id AND inbox_id = p_inbox_id AND filters = p_filters AND enabled
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.mcp_event_callbacks
    SET previous_callback = callback, rotated_at = now(), callback = p_callback,
        expires_at = p_expires_at, revision = revision + 1
    WHERE watch_id = v_id AND expires_at > clock_timestamp();
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.refresh_mcp_event(text,uuid,uuid,uuid,jsonb,text,timestamptz)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_mcp_event(text,uuid,uuid,uuid,jsonb,text,timestamptz)
  TO service_role;
END;
$migration$;
