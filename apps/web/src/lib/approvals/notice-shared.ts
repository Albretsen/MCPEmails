/**
 * Shared by the approval-request emails (request-notices.ts) and their
 * dispatcher. On staging the same values also live in forward-notices.ts,
 * which batches rule-forward notices; keep the two in step.
 */

/** The per-category opt-out these emails honour (users.unsubscribed_categories). */
export const APPROVAL_NOTICES_CATEGORY = 'approval_notices' as const;

/**
 * The same header a rule's own forward carries (RULE_FORWARD_HEADER in
 * mcp-server/triage-engine.ts). The engine refuses anything with this header,
 * so an automation can never forward one of these emails.
 */
export const NOTICE_LOOP_GUARD_HEADER = 'X-MCPEmails-Rule-Forward';

/** Stated in UTC and labelled: no reader's time zone reaches the server. */
export function formatDeadline(iso: string): string {
  const date = new Date(iso);
  return `${new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(date)} UTC`;
}
