-- ============================================================
-- MCPEmails - new mailboxes start private
-- 20261130200000_inbox_visibility_private_default
-- ============================================================
--
-- default_inbox_visibility() (20261111190000) answered 'company' while
-- pricing_switches.business_seat_pricing was off. In a Business workspace
-- with more than one person that made every newly connected mailbox visible
-- to the whole team, including a person's own private address, until its
-- owner changed it. A private mailbox must never be shared by default.
--
-- New mailboxes now start private whatever the switch says. Only the person
-- who connected one can make it company-wide (PATCH
-- /api/inboxes/[id]/visibility). Nothing changes for existing rows, and in a
-- one-person workspace private and company-wide reach the same person.
--
-- Billing is unaffected: the mailbox add-on counts by the subscription's base
-- price, not by this default (lib/stripe/mailbox-addon.ts).
-- ============================================================

CREATE OR REPLACE FUNCTION public.default_inbox_visibility()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT 'private'::text;
$$;
REVOKE EXECUTE ON FUNCTION public.default_inbox_visibility() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.default_inbox_visibility() TO authenticated, service_role;
