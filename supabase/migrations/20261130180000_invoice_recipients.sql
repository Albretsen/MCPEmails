-- ============================================================
-- Invoice email: extra addresses that receive a copy of every paid invoice
--
-- WHY. Paying customers asked for their invoices to go straight to a
-- bookkeeping inbox instead of downloading them every month. Stripe only
-- emails the customer's own address, and its CC recipients can be set in the
-- Dashboard only, not through the API. So the web app stores the extra
-- addresses here and the Stripe webhook mails a copy on `invoice.paid`.
--
-- WHAT.
--   1. public.billing_invoice_recipients: one row per user (billing is per
--      user, like user_billing), up to 3 lower-case addresses. The owner reads
--      and writes their own row through PostgREST; RLS and the CHECKs are the
--      guard, the API route validates the same rules first for a readable
--      error.
--   2. public.invoice_copy_sends: one row per Stripe invoice id, claimed by
--      the webhook BEFORE it calls Resend. The primary key is the dedupe: a
--      retried or duplicate `invoice.paid` finds the row and sends nothing.
--      Service role only.
--
-- RE-RUNNABLE. IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS only,
-- so it can be applied with `db query -f` and recorded with `migration repair`.
-- ============================================================

-- 1. Address check, shared by the CHECK constraint. Deliberately loose (one @,
--    a dot in the domain, no spaces or angle brackets, at most 254 chars, lower
--    case); the API route applies the same rule.
CREATE OR REPLACE FUNCTION public.is_invoice_recipient_list(emails text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(bool_and(
           e IS NOT NULL
           AND length(e) <= 254
           AND e = lower(e)
           AND e ~ '^[^@\s<>,;"]+@[^@\s<>,;"]+\.[^@\s<>,;".]{2,}$'
         ), true)
         AND cardinality(emails) = (SELECT count(DISTINCT x) FROM unnest(emails) AS x)
  FROM unnest(emails) AS e;
$$;

CREATE TABLE IF NOT EXISTS public.billing_invoice_recipients (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  emails     text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_invoice_recipients_max3 CHECK (cardinality(emails) <= 3),
  CONSTRAINT billing_invoice_recipients_valid CHECK (public.is_invoice_recipient_list(emails))
);

COMMENT ON TABLE public.billing_invoice_recipients IS
  'Extra addresses (max 3) that get a copy of every paid Stripe invoice, e.g. a bookkeeping inbox. Owner reads/writes own row; the Stripe webhook reads it with the service role on invoice.paid.';

ALTER TABLE public.billing_invoice_recipients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS billing_invoice_recipients_select_own ON public.billing_invoice_recipients;
CREATE POLICY billing_invoice_recipients_select_own ON public.billing_invoice_recipients
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS billing_invoice_recipients_insert_own ON public.billing_invoice_recipients;
CREATE POLICY billing_invoice_recipients_insert_own ON public.billing_invoice_recipients
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS billing_invoice_recipients_update_own ON public.billing_invoice_recipients;
CREATE POLICY billing_invoice_recipients_update_own ON public.billing_invoice_recipients
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS billing_invoice_recipients_delete_own ON public.billing_invoice_recipients;
CREATE POLICY billing_invoice_recipients_delete_own ON public.billing_invoice_recipients
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.billing_invoice_recipients FROM anon;
REVOKE ALL ON public.billing_invoice_recipients FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.billing_invoice_recipients TO authenticated;
GRANT ALL ON public.billing_invoice_recipients TO service_role;

-- 2. One copy per invoice.
CREATE TABLE IF NOT EXISTS public.invoice_copy_sends (
  invoice_id         text PRIMARY KEY,
  user_id            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  stripe_customer_id text,
  recipient_count    integer NOT NULL DEFAULT 0,
  status             text NOT NULL DEFAULT 'claimed'
                     CHECK (status IN ('claimed', 'sent', 'failed')),
  resend_id          text,
  error              text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  sent_at            timestamptz
);

COMMENT ON TABLE public.invoice_copy_sends IS
  'Dedupe ledger for the invoice copy email: the webhook inserts the invoice id before calling Resend, so a retried invoice.paid never sends twice. No addresses stored. Service role only.';

ALTER TABLE public.invoice_copy_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_copy_sends FROM anon;
REVOKE ALL ON public.invoice_copy_sends FROM authenticated;
GRANT ALL ON public.invoice_copy_sends TO service_role;
