/**
 * Team changes for the Security audit view: public.workspace_audit_events
 * (migration 20261111190100_business_admin_audit).
 *
 * Written only from server routes, AFTER they have authorised the change and
 * the change has landed, with the service-role client (the table has no write
 * policy). Owners and admins read them through GET /api/security/audit-log.
 *
 * NEVER THROWS. A team change that already happened must not answer 500
 * because its audit row could not be written: the failure is logged and the
 * route carries on. `details` stays small and value-free (a role, a
 * visibility, a domain list); never message content, never a token.
 */

export const WORKSPACE_AUDIT_KINDS = [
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
  // Per-mailbox access (20261201220000, MCPE-3/MCPE-4).
  'inbox_access_changed',
  'inbox_made_personal',
  'fanout_limit_changed',
  // Written by a trigger on send_approvals for every decision a person makes
  // (migration 20261201190000): details { decision, via, operation, inbox_id }.
  'approval_decided',
  'slack_approvals_changed',
  // Workspace AI instructions and the company signature (20261201210000, MCPE-13/15).
  'mail_settings_changed',
  'calendar_connected',
  'calendar_reconnected',
  'calendar_permissions_changed',
  'calendar_disconnected',
  'calendar_approved',
  'calendar_rejected',
  'address_book_connected',
  'contact_approved',
  'contact_rejected',
  'contact_created',
  'contact_updated',
  'contact_deleted',
  'address_book_disconnected',
  'calendar_event_created',
  'calendar_event_updated',
  'calendar_event_rescheduled',
  'calendar_event_cancelled',
  'calendar_rsvp_saved',
  // Newsletters (20261227100000, section 6).
  'newsletter_connected',
  'newsletter_reconnected',
  'newsletter_disconnected',
  'newsletter_settings_changed',
  'newsletter_access_changed',
  'newsletter_list_confirmed',
  'newsletter_approved',
  'newsletter_rejected',
  'newsletter_time_changed',
  'newsletter_cancelled',
  'newsletter_removal_approved',
  'newsletter_removal_rejected',
] as const;

export type WorkspaceAuditKind = (typeof WORKSPACE_AUDIT_KINDS)[number];

export interface WorkspaceAuditEventInput {
  workspaceId: string;
  actorUserId: string | null;
  kind: WorkspaceAuditKind;
  /** What it was done to: an invited address, a member's user id, an inbox id. */
  target?: string | null;
  details?: Record<string, unknown>;
}

/** The row as inserted. Exported for tests. */
export function workspaceAuditRow(input: WorkspaceAuditEventInput): Record<string, unknown> {
  return {
    workspace_id: input.workspaceId,
    actor_user_id: input.actorUserId,
    kind: input.kind,
    target: input.target == null ? null : String(input.target).slice(0, 320),
    details: input.details ?? {},
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * `service` is the service-role client, or a function that makes one (so a
 * route that has none yet does not throw before this function's guard).
 */
export async function recordWorkspaceAuditEvent(service: any, input: WorkspaceAuditEventInput): Promise<boolean> {
  try {
    const db = typeof service === 'function' ? service() : service;
    const { error } = await db.from('workspace_audit_events').insert(workspaceAuditRow(input));
    if (error) {
      console.error('[workspace-audit] insert failed:', input.kind, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[workspace-audit] insert threw:', input.kind, err instanceof Error ? err.message : String(err));
    return false;
  }
}
