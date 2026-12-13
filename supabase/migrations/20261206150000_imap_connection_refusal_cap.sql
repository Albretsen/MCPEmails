-- A mailbox whose host refused us while we held fewer connections than our
-- limit gets a lower limit for a while (mcp-server/imap-connection-lease.ts).
--
-- The account's own phone and desktop clients count against the host's cap, so
-- the cap we may use is often below the 3 we ask for. On 2026-12-06 an Amazon
-- WorkMail mailbox kept refusing the third connection; every queued call that
-- took that slot was refused too, sat in the old 5 s + 10 s back-off holding
-- it, and the queue behind it timed out. Now the refused call reports the
-- refusal: its lease is dropped and the mailbox's cap becomes the leases still
-- live (at least 1) until `expires_at`.
--
-- `acquire_imap_connection_lease` keeps its signature, so the deployed function
-- keeps working while this migration is applied ahead of the new code.

CREATE TABLE IF NOT EXISTS public.imap_mailbox_cap_overrides (
  mailbox_key text PRIMARY KEY,
  cap integer NOT NULL CHECK (cap >= 1),
  expires_at timestamptz NOT NULL
);

ALTER TABLE public.imap_mailbox_cap_overrides ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role (which bypasses RLS) touches it.
REVOKE ALL ON public.imap_mailbox_cap_overrides FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.acquire_imap_connection_lease(
  p_key text,
  p_max integer,
  p_ttl_seconds integer
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_max integer := GREATEST(p_max, 1);
  v_override integer;
  v_live integer;
  v_id uuid;
BEGIN
  -- Serialises acquirers of the same mailbox only; other mailboxes never wait.
  PERFORM pg_advisory_xact_lock(hashtextextended('imap_lease:' || p_key, 0));

  SELECT cap INTO v_override
    FROM public.imap_mailbox_cap_overrides
   WHERE mailbox_key = p_key AND expires_at > now();
  IF v_override IS NOT NULL THEN
    v_max := LEAST(v_max, v_override);
  END IF;

  DELETE FROM public.imap_connection_leases
   WHERE mailbox_key = p_key AND expires_at <= now();

  SELECT count(*) INTO v_live
    FROM public.imap_connection_leases
   WHERE mailbox_key = p_key;

  IF v_live >= v_max THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.imap_connection_leases (mailbox_key, expires_at)
  VALUES (p_key, now() + make_interval(secs => GREATEST(p_ttl_seconds, 1)))
  RETURNING id INTO v_id;

  -- Self-trimming for keys nobody acquires again, about once in 500 calls.
  IF random() < 0.002 THEN
    DELETE FROM public.imap_connection_leases WHERE expires_at < now() - interval '1 hour';
    DELETE FROM public.imap_mailbox_cap_overrides WHERE expires_at < now() - interval '1 hour';
  END IF;

  RETURN v_id;
END;
$fn$;

-- The host refused the connection lease `p_id` was taken for. Drops the lease
-- and caps the mailbox at the leases still live (never below 1) for
-- `p_cap_seconds`. A lease that is already gone (expired, released) is a no-op.
CREATE OR REPLACE FUNCTION public.report_imap_connection_refused(
  p_id uuid,
  p_cap_seconds integer
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_key text;
  v_live integer;
BEGIN
  SELECT mailbox_key INTO v_key FROM public.imap_connection_leases WHERE id = p_id;
  IF v_key IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('imap_lease:' || v_key, 0));

  DELETE FROM public.imap_connection_leases WHERE id = p_id;

  SELECT count(*) INTO v_live
    FROM public.imap_connection_leases
   WHERE mailbox_key = v_key AND expires_at > now();

  INSERT INTO public.imap_mailbox_cap_overrides (mailbox_key, cap, expires_at)
  VALUES (v_key, GREATEST(v_live, 1), now() + make_interval(secs => GREATEST(p_cap_seconds, 1)))
  ON CONFLICT (mailbox_key) DO UPDATE
    SET cap = EXCLUDED.cap,
        expires_at = EXCLUDED.expires_at;
END;
$fn$;

REVOKE ALL ON FUNCTION public.acquire_imap_connection_lease(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.report_imap_connection_refused(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_imap_connection_lease(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.report_imap_connection_refused(uuid, integer) TO service_role;
GRANT ALL ON public.imap_mailbox_cap_overrides TO service_role;
