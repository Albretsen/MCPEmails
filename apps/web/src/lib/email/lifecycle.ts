/**
 * Shared plumbing for LIFECYCLE email: the non-transactional kind.
 *
 * WHAT COUNTS AS LIFECYCLE. A receipt, an invite, a password reset and a
 * security notice are transactional: the person asked for them by doing
 * something, and they must send whatever anyone's preferences say. Everything
 * else, including a win-back to somebody who has already left, is lifecycle. It
 * is marketing-adjacent, it needs a working one-click opt-out, and it must
 * check that opt-out before every single send.
 *
 * Nothing in this file may be imported by the purchase-confirmation or invite
 * paths. Those two must never learn how to be suppressed.
 *
 * WHAT THIS FILE USED TO CONTAIN. A send ledger (`claimSend` / `finaliseSend`
 * against `lifecycle_email_sends`) and a Resend sender, built on 2026-09-02 for
 * a "personal ask" founder campaign that was dropped on 2026-09-07. Nothing
 * ever called them: the billing lifecycle emails carry their own sender in
 * billing-lifecycle.ts, and their idempotency comes from the unique index on
 * `billing_email_sends` rather than from a second ledger. They were removed
 * rather than left in place, because unused send machinery next to live send
 * machinery is a thing somebody reaches for by mistake. The
 * `lifecycle_email_sends` table is still there, empty, for whenever a real
 * campaign needs it.
 *
 * ENVIRONMENT, all read at call time and never at module load:
 *   LIFECYCLE_EMAIL_FROM  The win-back sender. Deliberately a different address
 *                         from the transactional one.
 *                         Default: Asgeir Albretsen <asgeir@mcpemails.com>,
 *                         which is a real mailbox on the account. Production
 *                         uses asgeir@updates.mcpemails.com (Resend-only
 *                         subdomain, no mailbox; replies via lifecycleReplyTo).
 *   NEXT_PUBLIC_APP_URL   Base URL for links.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

/**
 * Mirrors the CHECK constraint on `users.unsubscribed_categories`. Adding one
 * here without adding it to the constraint means the opt-out silently fails to
 * store, so the two lists are kept adjacent on purpose.
 *
 * `activity_summary` is the day-8 "Your first week with MCPEmails" report
 * (src/lib/retention/first-30-days.ts). Added to the constraint by
 * 20261024170000_first_30_days.sql.
 *
 * `approval_notices` is the emails saying something waits for approval: a
 * held send (src/lib/approvals/request-notices.ts, opt-out added to the
 * constraint by 20261201185000_approval_notices_opt_out.sql) and rule
 * forwards waiting, batched per rule (src/lib/approvals/forward-notices.ts).
 * Both senders read only this category, not the global opt-out: stopping
 * win-backs must not stop being told that a forward is about to expire.
 *
 * `approval_receipts` is the receipts for forwards a no-approval rule sent. Added
 * by 20261031235000_forward_test_fixes.sql. It is its own category so that stopping
 * receipts never stops the emails saying forwards are waiting or failing.
 */
export const LIFECYCLE_CATEGORIES = ['lifecycle', 'product_update', 'research', 'activity_summary', 'approval_notices', 'approval_receipts'] as const;
export type LifecycleCategory = (typeof LIFECYCLE_CATEGORIES)[number];

export function isLifecycleCategory(value: string): value is LifecycleCategory {
  return (LIFECYCLE_CATEGORIES as readonly string[]).includes(value);
}

const DEFAULT_APP_URL = 'https://mcpemails.com';
const DEFAULT_FROM = 'Asgeir Albretsen <asgeir@mcpemails.com>';

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? DEFAULT_APP_URL).replace(/\/+$/, '');
}

export function lifecycleFrom(): string {
  return process.env.LIFECYCLE_EMAIL_FROM ?? DEFAULT_FROM;
}

/**
 * Where a reply to a lifecycle email goes. LIFECYCLE_EMAIL_FROM can point at
 * a sending-only subdomain (updates.mcpemails.com) that has no mailbox, so
 * every lifecycle send sets this explicitly instead of letting replies follow
 * the From address and bounce.
 */
export function lifecycleReplyTo(): string {
  return process.env.LIFECYCLE_EMAIL_REPLY_TO ?? DEFAULT_FROM;
}

/**
 * The opt-out URL for one person.
 *
 * The token is a random uuid stored on the user row, never the user id: a link
 * that leaks out of a forwarded email must not also disclose a primary key, and
 * it must not be guessable from an address someone already knows.
 */
export function unsubscribeUrl(token: string, category: LifecycleCategory): string {
  return `${appUrl()}/api/email/unsubscribe?token=${encodeURIComponent(token)}&c=${encodeURIComponent(category)}`;
}

// ---------------------------------------------------------------------------
// Suppression
// ---------------------------------------------------------------------------

/**
 * Has this person asked us not to send this kind of email?
 *
 * ONE STORE, DELIBERATELY. An earlier version also queried an address-keyed
 * `email_suppressions` table. That table is never created: the migration that
 * would have added it says so at length, because two opt-out systems is worse
 * than either alone, and a reader who unsubscribes from one kind of email and
 * then receives the other has not been given a broken link, they have been
 * given a broken promise. The query was therefore guaranteed to fail with
 * PGRST205 on every single send, which the code then tolerated and ignored: a
 * wasted round trip on the one path that must not be slow, and a live
 * dependency on the exact error code a missing table happens to produce. It is
 * gone. `users.unsubscribed_at` / `unsubscribed_categories` is the opt-out, and
 * /api/email/unsubscribe is what writes it. /api/webhooks/resend also sets
 * `unsubscribed_at` on a spam complaint or a permanent bounce (see
 * resend-webhook.ts), so those stop lifecycle mail through this same check.
 *
 * FAILS CLOSED. If the preference row cannot be read for any reason, this
 * returns true and the send is skipped. Mailing somebody because a query
 * errored is not a mistake that can be taken back.
 */
export async function isSuppressed(
  supabase: SupabaseClient<Database>,
  userId: string,
  category: LifecycleCategory,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('users')
    .select('unsubscribed_at, unsubscribed_categories')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) {
    console.error(
      `[lifecycle] could not read preferences for ${userId}; treating as opted out`,
    );
    return true;
  }

  if (data.unsubscribed_at) return true;
  return (data.unsubscribed_categories ?? []).includes(category);
}
