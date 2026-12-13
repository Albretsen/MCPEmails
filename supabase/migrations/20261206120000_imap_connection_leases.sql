-- Per-mailbox IMAP connection leases for the mcp-server edge function.
--
-- Mail hosts cap how many IMAP connections one account may hold at once
-- (Yahoo 5, Amazon WorkMail and others similar). A client that fans out ten
-- parallel tool calls on one mailbox opens ten connections, the host refuses
-- most of them at LOGIN, and every refused call then spends ~23 s in retries
-- while the others still hold their slots. On 2026-12-06 one WorkMail
-- workspace produced 790 such failures in 37 minutes.
--
-- Edge calls run in separate isolates, so an in-memory queue cannot see its
-- neighbours. This table is the shared count: a caller takes a lease before it
-- dials and gives it back when the socket closes. A lease that is never given
-- back (a worker killed mid-call) expires on its own, so a slot can only leak
-- for `p_ttl_seconds`.
--
-- `mailbox_key` is a SHA-256 of host + username computed in the function, so
-- no address is stored here.

CREATE TABLE IF NOT EXISTS public.imap_connection_leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mailbox_key text NOT NULL,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS imap_connection_leases_key_idx
  ON public.imap_connection_leases (mailbox_key, expires_at);

ALTER TABLE public.imap_connection_leases ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role (which bypasses RLS) touches it.
REVOKE ALL ON public.imap_connection_leases FROM anon, authenticated;

-- Take one lease for `p_key` if fewer than `p_max` live ones exist.
-- Returns the lease id, or NULL when the mailbox is at its limit.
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
  v_live integer;
  v_id uuid;
BEGIN
  -- Serialises acquirers of the same mailbox only; other mailboxes never wait.
  PERFORM pg_advisory_xact_lock(hashtextextended('imap_lease:' || p_key, 0));

  DELETE FROM public.imap_connection_leases
   WHERE mailbox_key = p_key AND expires_at <= now();

  SELECT count(*) INTO v_live
    FROM public.imap_connection_leases
   WHERE mailbox_key = p_key;

  IF v_live >= GREATEST(p_max, 1) THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.imap_connection_leases (mailbox_key, expires_at)
  VALUES (p_key, now() + make_interval(secs => GREATEST(p_ttl_seconds, 1)))
  RETURNING id INTO v_id;

  -- Self-trimming for keys nobody acquires again, about once in 500 calls.
  IF random() < 0.002 THEN
    DELETE FROM public.imap_connection_leases WHERE expires_at < now() - interval '1 hour';
  END IF;

  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.release_imap_connection_lease(p_id uuid)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $fn$
  DELETE FROM public.imap_connection_leases WHERE id = p_id;
$fn$;

REVOKE ALL ON FUNCTION public.acquire_imap_connection_lease(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_imap_connection_lease(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_imap_connection_lease(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_imap_connection_lease(uuid) TO service_role;
GRANT ALL ON public.imap_connection_leases TO service_role;
