-- Keep all live kinds, including any added by other releases. Read under
-- the same lock as the replacement, and handle either CHECK representation
-- used in 20261201220000. Never replace an unrecognised constraint.
DO $$
DECLARE
  v_def text;
  v_values text[];
  v_extra text[] := ARRAY[
    'calendar_connected',
    'calendar_reconnected',
    'calendar_permissions_changed',
    'calendar_disconnected',
    'calendar_approved',
    'calendar_rejected',
    'address_book_connected',
    'address_book_disconnected',
    'calendar_event_created',
    'calendar_event_updated',
    'calendar_event_rescheduled',
    'calendar_event_cancelled',
    'calendar_rsvp_saved'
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
