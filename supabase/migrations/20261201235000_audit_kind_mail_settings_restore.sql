-- ============================================================
-- MCPEmails - keep 'mail_settings_changed' in the audit kind CHECK
-- 20261201235000_audit_kind_mail_settings_restore
-- ============================================================
--
-- On production, 20261201210000 (MCPE-13/15) added 'mail_settings_changed'
-- and 20261201150000 (MCPE-17) was applied after it. 150000 writes the kind
-- list as a literal, so it dropped that kind, and the later migrations rebuilt
-- from the live constraint without it. This puts it back.
--
-- Built from the live constraint, like 20261201190000. Re-running changes
-- nothing, and on a database that already has the kind it is a no-op.

DO $$
DECLARE
  v_values text[];
BEGIN
  SELECT array_agg(DISTINCT v ORDER BY v) INTO v_values
  FROM (
    SELECT (regexp_matches(pg_get_constraintdef(c.oid), '([a-z_]+)', 'g'))[1] AS v
    FROM   pg_constraint c
    WHERE  c.conrelid = 'public.workspace_audit_events'::regclass
      AND  c.conname = 'workspace_audit_events_kind_check'
    UNION
    SELECT unnest(ARRAY['mail_settings_changed'])
  ) s
  WHERE v NOT IN ('check', 'kind', 'any', 'text');
  ALTER TABLE public.workspace_audit_events DROP CONSTRAINT IF EXISTS workspace_audit_events_kind_check;
  EXECUTE format(
    'ALTER TABLE public.workspace_audit_events ADD CONSTRAINT workspace_audit_events_kind_check CHECK (kind = ANY (%L::text[]))',
    v_values
  );
END
$$;
