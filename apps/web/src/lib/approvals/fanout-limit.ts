/**
 * The fan-out limit, per workspace (`workspaces.fanout_recipient_limit`,
 * migrations 20261103120000 and 20261201150000): how many distinct recipients
 * one identical message may reach from one inbox within an hour before further
 * copies are held for approval.
 *
 * NULL in the column means the server default, mcp-server's
 * FANOUT_RECIPIENT_LIMIT (supabase/functions/mcp-server/outbound-brakes.ts),
 * which DEFAULT_FANOUT_RECIPIENT_LIMIT mirrors. Owners and admins pick a value
 * from MIN to MAX on the Approvals page. Support may have set a value outside
 * those bounds by hand; it is shown as stored and kept until someone changes it.
 */
export const DEFAULT_FANOUT_RECIPIENT_LIMIT = 25;
export const MIN_FANOUT_RECIPIENT_LIMIT = 5;
export const MAX_FANOUT_RECIPIENT_LIMIT = 500;

/** A value the Approvals page may save. */
export function isFanoutRecipientLimit(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= MIN_FANOUT_RECIPIENT_LIMIT
    && value <= MAX_FANOUT_RECIPIENT_LIMIT;
}

/** The limit in force: the stored value when it is a positive integer, else the default. */
export function storedFanoutRecipientLimit(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : DEFAULT_FANOUT_RECIPIENT_LIMIT;
}

/** What to store for a chosen limit: the default is stored as NULL, so it follows the server default. */
export function fanoutLimitColumnValue(limit: number): number | null {
  return limit === DEFAULT_FANOUT_RECIPIENT_LIMIT ? null : limit;
}
