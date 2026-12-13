/**
 * Finishes an account erasure after the database part is done.
 *
 * _erase_account() (migration 20261208150000) queues one row in
 * public.account_erasure_notices per erased account, with the address, the
 * language and every Stripe customer id the account had. For each row this:
 *
 *   1. Stripe. A customer that never had a paid charge or paid invoice is
 *      deleted. One that paid is kept: Norwegian bookkeeping law
 *      (bokforingsloven) requires the payment records for 5 years. An already
 *      deleted customer counts as deleted.
 *   2. Sends the "your account data is erased" email (lib/email/account-erased).
 *   3. Blanks the address and the customer ids. The row keeps only dates,
 *      source and outcomes.
 *
 * A Stripe or send failure leaves the row pending for the next run (claimed
 * again after 10 minutes). After MAX_ATTEMPTS the row is closed as 'failed'
 * and blanked anyway, so no address is kept forever. A Stripe failure on the
 * last attempt still sends the email, without the Stripe sentence.
 *
 * Called by /api/internal/account-erasure-notices/dispatch (pg_cron, every 15
 * minutes) and by scripts/erase-account.ts right after a support erasure.
 */
import { createHash } from 'node:crypto';
import type { AccountErasedEmail } from '@/lib/email/account-erased';
import { accountDeletedLocale } from '@/lib/email/account-deleted';
import { buildAccountErasedEmail, type StripeLine } from '@/lib/email/account-erased';

export const MAX_ATTEMPTS = 5;

export interface ErasureNoticeRow {
  id: number;
  email: string | null;
  locale: string | null;
  source: string;
  deleted_at: string;
  erased_at: string;
  stripe_customer_ids: string[] | null;
  /** Set by an earlier attempt; a settled outcome is reused, never redone. */
  stripe_outcome?: string | null;
  attempts: number;
}

export interface ErasureNoticeStore {
  claim(limit: number): Promise<ErasureNoticeRow[]>;
  /** Terminal: status set, email and customer ids blanked. */
  close(id: number, fields: { status: 'sent' | 'failed' | 'skipped'; stripe_outcome: string | null; last_error: string | null }): Promise<void>;
  /** Not terminal: stays pending, keeps the address for the next attempt. */
  retry(id: number, fields: { stripe_outcome: string | null; last_error: string }): Promise<void>;
}

export interface StripeOps {
  /** True when the customer has a succeeded charge or a paid invoice with money in it. */
  hasPaid(customerId: string): Promise<boolean>;
  /** Deletes the customer. Resolves when it is gone already. */
  deleteCustomer(customerId: string): Promise<void>;
}

export type SendResult = { ok: true; id: string | null } | { ok: false; reason: string };
export type Sender = (email: AccountErasedEmail & { to: string; idempotencyKey: string }) => Promise<SendResult>;

export interface RunReport {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
  stripe: { deleted: number; kept_paid: number; none: number; error: number };
}

function code(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/[^a-z0-9_.:\- ]/gi, '').slice(0, 120) || 'unexpected_error';
}

/** 'deleted' | 'kept_paid' | 'none', or throws with the first Stripe error. */
export async function settleStripe(ops: StripeOps, customerIds: string[]): Promise<'deleted' | 'kept_paid' | 'none'> {
  const ids = [...new Set(customerIds.filter((c) => typeof c === 'string' && c.startsWith('cus_')))];
  if (ids.length === 0) return 'none';
  let kept = false;
  for (const id of ids) {
    if (await ops.hasPaid(id)) {
      kept = true;
      continue;
    }
    await ops.deleteCustomer(id);
  }
  return kept ? 'kept_paid' : 'deleted';
}

export async function runErasureNotices(params: {
  store: ErasureNoticeStore;
  stripe: StripeOps;
  send: Sender;
  limit?: number;
  support?: string;
  /** Awaited between two sends. Resend allows 2 requests per second. */
  pause?: () => Promise<void>;
}): Promise<RunReport> {
  const report: RunReport = {
    claimed: 0,
    sent: 0,
    retried: 0,
    failed: 0,
    skipped: 0,
    stripe: { deleted: 0, kept_paid: 0, none: 0, error: 0 },
  };
  const rows = await params.store.claim(params.limit ?? 20);
  report.claimed = rows.length;

  let sentBefore = false;
  for (const row of rows) {
    const last = row.attempts >= MAX_ATTEMPTS;

    let outcome: 'deleted' | 'kept_paid' | 'none' | null = null;
    let stripeError: string | null = null;
    const settled = row.stripe_outcome;
    try {
      outcome =
        settled === 'deleted' || settled === 'kept_paid' || settled === 'none'
          ? settled
          : await settleStripe(params.stripe, row.stripe_customer_ids ?? []);
      report.stripe[outcome] += 1;
    } catch (err) {
      stripeError = code(err);
      report.stripe.error += 1;
      if (!last) {
        await params.store.retry(row.id, { stripe_outcome: `error:${stripeError}`, last_error: `stripe: ${stripeError}` });
        report.retried += 1;
        continue;
      }
    }
    const stripeOutcome = outcome ?? `error:${stripeError}`;

    if (!row.email) {
      await params.store.close(row.id, { status: 'skipped', stripe_outcome: stripeOutcome, last_error: null });
      report.skipped += 1;
      continue;
    }

    const stripeLine: StripeLine = outcome === 'deleted' ? 'deleted' : outcome === 'kept_paid' ? 'kept' : 'none';
    const email = buildAccountErasedEmail({
      email: row.email,
      deletedAt: new Date(row.deleted_at),
      erasedAt: new Date(row.erased_at),
      locale: accountDeletedLocale(row.locale) ?? 'en',
      stripe: stripeLine,
      support: params.support,
    });
    if (sentBefore && params.pause) await params.pause();
    sentBefore = true;
    const result = await params.send({ ...email, to: row.email, idempotencyKey: erasureIdempotencyKey(row.id, row.email) });
    if (result.ok) {
      await params.store.close(row.id, { status: 'sent', stripe_outcome: stripeOutcome, last_error: null });
      report.sent += 1;
    } else if (last) {
      await params.store.close(row.id, { status: 'failed', stripe_outcome: stripeOutcome, last_error: `send: ${result.reason}` });
      report.failed += 1;
    } else {
      await params.store.retry(row.id, { stripe_outcome: stripeOutcome, last_error: `send: ${result.reason}` });
      report.retried += 1;
    }
  }
  return report;
}

/**
 * Staging and production share one Resend team, and both number their notices
 * from 1, so `account-erased-<id>` alone collided: Resend refused the prod send
 * as invalid_idempotent_request for 24 hours after staging used the same key.
 * The recipient hash makes the key unique per environment and stable per row.
 */
export function erasureIdempotencyKey(id: number, email: string): string {
  const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 16);
  return `account-erased-${id}-${hash}`;
}
