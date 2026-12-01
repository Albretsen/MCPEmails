-- ============================================================
-- MCPEmails - opt-out category for "a send waits for your approval" emails
-- 20261201185000_approval_notices_opt_out
-- ============================================================
--
-- The approval-request emails (20261201190000, MCPE-12) carry an unsubscribe
-- link for the category 'approval_notices'. On staging that category came with
-- 20261031220000_forward_approval_notices, which production does not have, so
-- production's users_unsubscribed_categories_known CHECK does not know it and
-- the opt-out would fall back to a global unsubscribe.
--
-- Built from the live constraint, so a category another migration added (for
-- example 'approval_receipts' on staging) is kept. Re-running changes nothing.

DO $$
DECLARE
  v_values text[];
BEGIN
  SELECT array_agg(DISTINCT v ORDER BY v) INTO v_values
  FROM (
    SELECT (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g'))[1] AS v
    FROM   pg_constraint c
    WHERE  c.conrelid = 'public.users'::regclass
      AND  c.conname = 'users_unsubscribed_categories_known'
    UNION
    SELECT unnest(ARRAY['lifecycle', 'product_update', 'research', 'activity_summary', 'approval_notices'])
  ) s;
  ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_unsubscribed_categories_known;
  EXECUTE format(
    'ALTER TABLE public.users ADD CONSTRAINT users_unsubscribed_categories_known CHECK (unsubscribed_categories <@ %L::text[])',
    v_values
  );
END
$$;
