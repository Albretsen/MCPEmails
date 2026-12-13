-- ============================================================
-- Fan-out limit as a workspace setting (MCPE-17)
--
-- workspaces.fanout_recipient_limit (migration 20261103120000) replaced the
-- fan-out brake's default of 25 distinct recipients per identical message per
-- inbox per hour, but only support could set it, by hand. Owners and admins
-- now set it on the Approvals page (PUT /api/approvals/settings, bounds 5 to
-- 500 enforced there), and every change is audited like the approval window.
--
-- No change to outbound_send_gate: it already reads the column. The column
-- CHECK stays "> 0" so a value support set by hand outside the page's bounds
-- keeps working until an admin changes it.
-- ============================================================

COMMENT ON COLUMN public.workspaces.fanout_recipient_limit IS
  'Fan-out brake: distinct recipients one identical message may reach from one '
  'inbox within an hour before further copies are held for approval. NULL uses '
  'the default in mcp-server/outbound-brakes.ts (25). Set on the Approvals page '
  'by an owner or admin (5 to 500).';

ALTER TABLE public.workspace_audit_events
  DROP CONSTRAINT IF EXISTS workspace_audit_events_kind_check;
ALTER TABLE public.workspace_audit_events
  ADD CONSTRAINT workspace_audit_events_kind_check CHECK (kind IN (
    'invite_sent',
    'invite_cancelled',
    'invite_accepted',
    'member_removed',
    'member_left',
    'role_changed',
    'inbox_visibility_changed',
    'recipient_rule_changed',
    'approval_window_changed',
    'ownership_transferred',
    'fanout_limit_changed'
  ));
