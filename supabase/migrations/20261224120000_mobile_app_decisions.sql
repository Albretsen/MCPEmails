-- ============================================================
-- Decisions made in the mobile app get their own surface
-- ============================================================
-- They were stored as 'review_page', the same as the web review link, so phone
-- approvals could not be counted. Older rows keep 'review_page'.
--
-- Apply BEFORE the web deploy: the new code writes 'mobile_app', and until this
-- constraint allows it every decision made in the app is refused.
--
-- Gives up after 3 seconds if a long transaction holds the table, so held sends
-- wait no longer than that. Nothing is changed then: run the file again.
-- ============================================================
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.send_approvals DROP CONSTRAINT IF EXISTS send_approvals_decided_via_check;
ALTER TABLE public.send_approvals ADD CONSTRAINT send_approvals_decided_via_check
  CHECK (decided_via IS NULL OR decided_via IN
    ('dashboard', 'review_page', 'mcp_app', 'no_approval_rule', 'email', 'slack', 'mobile_app'));

COMMIT;
