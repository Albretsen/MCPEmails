/**
 * Queueing and cancelling billing lifecycle email sequences.
 *
 * This module is the only writer of `public.billing_email_sends`. The webhook
 * calls it to MATERIALISE a whole sequence at trigger time (one row per email,
 * each with its own `send_after`); the dispatcher only ever claims rows that are
 * already due. See the long WHY in
 * supabase/migrations/20260902130000_billing_lifecycle_emails.sql.
 *
 * EVERYTHING HERE IS BEST-EFFORT AND NEVER THROWS.
 *
 * That is a deliberate inversion of the rest of the webhook, where a failed
 * write throws so Stripe retries. These functions are called from inside
 * handlers that also apply the customer's PLAN, and a lifecycle email must
 * never be able to cost somebody their entitlement. A failure to queue means a
 * missed email, which is recoverable by hand; a throw here would roll back the
 * webhook's ledger row and re-run a plan change.
 *
 * IDEMPOTENCY. Every insert is ON CONFLICT DO NOTHING against
 * UNIQUE (stripe_customer_id, template, scope_key). Stripe redelivering
 * `invoice.payment_failed`, or emitting it a second time for the same invoice
 * on a later retry, inserts nothing the second time. That is the layer that
 * catches what the event-id ledger cannot: two DIFFERENT event ids describing
 * the same failed invoice.
 *
 * SENT RIGHT AWAY. A row due now (the cancellation question, the pause
 * receipt, the first dunning email, a card-expiry warning) is dispatched
 * after the current response by dispatch-kick.ts, by id; the five-minute cron
 * sends the scheduled rows and is the fallback for anything the kick missed.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  DUNNING_SCHEDULE,
  WINBACK_SCHEDULE,
  type BillingTemplate,
  type LifecyclePayload,
} from '@/lib/email/billing-lifecycle';
import { scheduledToStop } from '@/lib/analytics/revenue-math';
import { dueIds, kickDueRows } from '@/lib/billing/dispatch-kick';
import type { Database } from '@/types/database.types';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface QueueTarget {
  stripeCustomerId: string;
  userId: string | null;
  recipient: string;
}

interface QueueRow {
  stripe_customer_id: string;
  user_id: string | null;
  recipient: string;
  template: BillingTemplate;
  scope_key: string;
  send_after: string;
  payload: LifecyclePayload;
}

async function insertRows(
  db: SupabaseClient<Database>,
  rows: QueueRow[],
  label: string,
): Promise<number> {
  if (rows.length === 0) return 0;
  try {
    // ignoreDuplicates maps to ON CONFLICT DO NOTHING against the
    // (stripe_customer_id, template, scope_key) unique index.
    const { data, error } = await db
      .from('billing_email_sends')
      .upsert(rows, {
        onConflict: 'stripe_customer_id,template,scope_key',
        ignoreDuplicates: true,
      })
      .select('id, send_after');

    if (error) {
      console.error(`[lifecycle-queue] ${label}: insert failed: ${error.message}`);
      return 0;
    }
    const queued = data?.length ?? 0;
    console.log(
      `[lifecycle-queue] ${label}: queued ${queued} of ${rows.length} (the rest were already queued)`,
    );
    // Only rows THIS call inserted (ON CONFLICT DO NOTHING returns none for a
    // replay) and only those due now; a 3-day reminder waits for the cron.
    await kickDueRows(dueIds(data), label);
    return queued;
  } catch (err) {
    console.error(`[lifecycle-queue] ${label}: unexpected failure, swallowed:`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}

/**
 * Resolve the address a lifecycle email goes to.
 *
 * Prefers the email Stripe has on the CUSTOMER, because that is the address the
 * person entered at checkout and the one their card statement will match, and
 * falls back to the login email in `public.users`. Returns null if neither
 * exists, which is a queue-nothing condition rather than an error: there is no
 * useful email to send.
 */
export async function resolveRecipient(
  db: SupabaseClient<Database>,
  stripeEmail: string | null | undefined,
  userId: string | null,
): Promise<string | null> {
  const fromStripe = stripeEmail?.trim();
  if (fromStripe) return fromStripe.toLowerCase();
  if (!userId) return null;
  try {
    const { data } = await db.from('users').select('email').eq('id', userId).maybeSingle();
    return data?.email?.trim().toLowerCase() ?? null;
  } catch {
    return null;
  }
}

/** Resolve the owner behind a Stripe customer. Null when unknown. */
export async function resolveUserId(
  db: SupabaseClient<Database>,
  stripeCustomerId: string,
  metadataUserId: string | null,
): Promise<string | null> {
  if (metadataUserId) return metadataUserId;
  try {
    const { data } = await db
      .from('user_billing')
      .select('user_id')
      .eq('stripe_customer_id', stripeCustomerId)
      .maybeSingle();
    return data?.user_id ?? null;
  } catch {
    return null;
  }
}

/**
 * Does this user carry the 2026-08-19 repricing grandfather?
 *
 * Read at QUEUE time and frozen into the payload, because it decides whether
 * the email may say "your agent loses inboxes 2 and 3". For a grandfathered
 * user that sentence is false: they keep unlimited inboxes on Free, forever.
 * Defaults to TRUE on any read failure, which is the safe direction: the worst
 * case of a false positive is an email that understates what they lose, and the
 * worst case of a false negative is telling 151 users we are about to take away
 * something we promised them permanently.
 */
export async function isGrandfathered(
  db: SupabaseClient<Database>,
  userId: string | null,
): Promise<boolean> {
  if (!userId) return true;
  try {
    const { data, error } = await db
      .from('user_usage_entitlements')
      .select('unlimited_inboxes')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return true;
    return data?.unlimited_inboxes ?? false;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Dunning
// ---------------------------------------------------------------------------

/**
 * Queue the four-email dunning sequence for one failed invoice.
 *
 * `scope_key` is the INVOICE id, not the subscription id, so a customer whose
 * card fails in September and again in October gets two sequences rather than
 * one silently-deduplicated one. That is correct: they are two separate
 * failures and the second one deserves to be told.
 *
 * The first row is due immediately and is sent right after the webhook
 * responds (dispatch-kick.ts), with the five-minute cron as the fallback. That
 * timing is the single highest-leverage thing in the sequence: the
 * customer's own bank notification is still on their phone, so the email
 * explains a thing they are already looking at instead of introducing one.
 */
export async function queueDunningSequence(options: {
  db: SupabaseClient<Database>;
  target: QueueTarget;
  invoiceId: string;
  payload: LifecyclePayload;
  now?: Date;
}): Promise<number> {
  const { db, target, invoiceId, payload } = options;
  const now = options.now ?? new Date();

  const rows: QueueRow[] = DUNNING_SCHEDULE.map(({ template, dayOffset }) => ({
    stripe_customer_id: target.stripeCustomerId,
    user_id: target.userId,
    recipient: target.recipient,
    template,
    scope_key: invoiceId,
    send_after: new Date(now.getTime() + dayOffset * DAY_MS).toISOString(),
    payload,
  }));

  return insertRows(db, rows, `dunning ${invoiceId}`);
}

// ---------------------------------------------------------------------------
// Cancellation + win-back
// ---------------------------------------------------------------------------

/**
 * Queue the cancellation question now, and the two win-backs relative to the
 * date the paid period actually ends.
 *
 * The win-back offsets are measured from PERIOD END, not from the cancellation,
 * which is the difference between "14 days after you stopped having the
 * product" and "14 days after you clicked cancel". For an annual subscriber
 * cancelling in month two those are ten months apart, and only the first one is
 * a message anybody wants.
 *
 * `scope_key` is the subscription id plus the period end. Adding the period end
 * means a customer who cancels, un-cancels, and cancels again a year later gets
 * a second sequence rather than being permanently deduplicated by the first.
 */
export async function queueCancellationSequence(options: {
  db: SupabaseClient<Database>;
  target: QueueTarget;
  subscriptionId: string;
  /** Unix seconds. The end of the period they have already paid for. */
  periodEndSeconds: number | null;
  payload: LifecyclePayload;
  now?: Date;
  /**
   * False leaves out `cancel_ask` and queues only the win-backs. Used when a
   * card-failure cancel gets the restart email instead: "You cancelled your
   * plan" is not true of a card that ran out of retries, and two emails in
   * the same minute is one too many.
   */
  includeQuestion?: boolean;
}): Promise<number> {
  const { db, target, subscriptionId, periodEndSeconds, payload } = options;
  const now = options.now ?? new Date();
  const periodEnd = periodEndSeconds ? new Date(periodEndSeconds * 1000) : null;
  const scopeKey = periodEnd
    ? `${subscriptionId}:${Math.floor(periodEnd.getTime() / 1000)}`
    : subscriptionId;

  const rows: QueueRow[] =
    options.includeQuestion === false
      ? []
      : [
          {
            stripe_customer_id: target.stripeCustomerId,
            user_id: target.userId,
            recipient: target.recipient,
            template: 'cancel_ask',
            scope_key: scopeKey,
            // Immediately. The reason they cancelled is freshest right now, and this
            // is the one email in the file whose value is entirely in the reply.
            send_after: now.toISOString(),
            payload,
          },
        ];

  // No period end means we cannot honestly schedule "14 days after it ended",
  // so the win-backs are skipped rather than guessed. The question still goes.
  if (periodEnd) {
    for (const { template, dayOffset } of WINBACK_SCHEDULE) {
      rows.push({
        stripe_customer_id: target.stripeCustomerId,
        user_id: target.userId,
        recipient: target.recipient,
        template,
        scope_key: scopeKey,
        send_after: new Date(periodEnd.getTime() + dayOffset * DAY_MS).toISOString(),
        payload,
      });
    }
  }

  return insertRows(db, rows, `cancellation ${subscriptionId}`);
}

/**
 * What a `customer.subscription.updated` means for the cancellation series.
 *
 * TWO SHAPES OF "CANCEL AT PERIOD END". Stripe's dashboard and customer portal
 * now schedule the cancel by setting `cancel_at` to the period end and leaving
 * `cancel_at_period_end` FALSE (verified live 2026-09-23 on both September
 * cancellers). Reading only the boolean meant those customers got no question
 * and no win-back, and worse, the "resumed" branch below read the false boolean
 * as an un-cancel. Either field set means the subscription is on its way out;
 * both clear means it is not, including when a customer resumes and Stripe puts
 * `cancel_at` back to null. Shares `scheduledToStop` with the growth board so
 * the two can never disagree about who is leaving.
 */
export function cancellationAction(subscription: {
  cancel_at_period_end?: boolean | null;
  cancel_at?: number | null;
}): 'queue' | 'cancel_open' {
  return scheduledToStop({
    cancel_at_period_end: subscription.cancel_at_period_end ?? null,
    cancel_at: subscription.cancel_at ?? null,
  })
    ? 'queue'
    : 'cancel_open';
}

/**
 * Has ANY cancellation-series row ever been queued for this subscription?
 *
 * `customer.subscription.updated` with a scheduled cancel (`cancel_at_period_end
 * = true`, or `cancel_at` set; see `cancellationAction`) is the normal trigger for the cancellation question and the win-backs, and it covers
 * a customer who cancels in the portal. It does not cover a subscription that is
 * deleted outright: cancelled immediately from the Stripe dashboard, or closed
 * by Stripe when the retries on a failed card run out. Those customers passed
 * through no scheduled-cancel state at all and, before this,
 * received neither the question nor a win-back. Churn from a dead card is
 * exactly the churn a win-back is for.
 *
 * `customer.subscription.deleted` therefore queues the series too, but only when
 * nothing is there already. The unique index would collapse a genuine duplicate
 * on its own, but only when the scope_key matches to the second, and
 * `current_period_end` is not guaranteed to be identical in the two events. This
 * asks the question the index cannot: has this subscription already been through
 * the cancellation series, under any period end?
 *
 * Fails towards NOT queueing on a read error. A missing win-back costs a
 * marginal recovery; a duplicate "what stopped working for you?" to somebody who
 * already answered it costs the answer.
 */
export async function hasCancellationSeries(
  db: SupabaseClient<Database>,
  stripeCustomerId: string,
  subscriptionId: string,
): Promise<boolean> {
  try {
    const { data, error } = await db
      .from('billing_email_sends')
      .select('id')
      .eq('stripe_customer_id', stripeCustomerId)
      .in('template', ['cancel_ask', 'winback_14', 'winback_30'])
      .like('scope_key', `${subscriptionId}%`)
      .limit(1);
    if (error) {
      console.error(
        `[lifecycle-queue] could not check the cancellation series for ${subscriptionId}: ${error.message}`,
      );
      return true;
    }
    return (data?.length ?? 0) > 0;
  } catch {
    return true;
  }
}

/**
 * Is a cancellation series for this subscription still OPEN (queued, neither
 * sent nor cancelled) under a DIFFERENT period end than `periodEndSeconds`?
 *
 * That is a cancel that MOVED, not a new one. Stripe moves a booked cancel when
 * the subscription's period changes under it: a monthly subscriber with "switch
 * to Free" booked who buys a yearly plan has the cancel carried to the new
 * yearly period end. The plan-change path then clears it a moment later, but
 * the webhook for the moved cancel used to queue a second series keyed on the
 * new period end, with its "what stopped working for you?" due immediately
 * (MCPE-S9BRK6, 2026-12-17: queued and cancelled 0.4 s apart). The customer
 * already has the series for this cancellation, so nothing new is queued.
 *
 * A cancel booked again after an un-cancel is unaffected: the un-cancel
 * cancelled the old series' open rows, so nothing is open elsewhere.
 *
 * Fails towards NOT queueing on a read error, like `hasCancellationSeries`.
 */
export async function hasOpenCancellationSeriesElsewhere(
  db: SupabaseClient<Database>,
  stripeCustomerId: string,
  subscriptionId: string,
  periodEndSeconds: number,
): Promise<boolean> {
  try {
    const { data, error } = await db
      .from('billing_email_sends')
      .select('id')
      .eq('stripe_customer_id', stripeCustomerId)
      .in('template', ['cancel_ask', 'winback_14', 'winback_30'])
      .like('scope_key', `${subscriptionId}:%`)
      .neq('scope_key', `${subscriptionId}:${periodEndSeconds}`)
      .is('sent_at', null)
      .is('cancelled_at', null)
      .limit(1);
    if (error) {
      console.error(
        `[lifecycle-queue] could not check for a moved cancellation on ${subscriptionId}: ${error.message}`,
      );
      return true;
    }
    return (data?.length ?? 0) > 0;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Card expiry
// ---------------------------------------------------------------------------

/**
 * Queue one card-expiry warning.
 *
 * `scope_key` carries the payment method id AND the expiry, so replacing an
 * expiring card with another expiring card still warns about the new one, while
 * re-running the daily sweep over the same card warns once.
 */
export async function queueCardExpiryWarning(options: {
  db: SupabaseClient<Database>;
  target: QueueTarget;
  template: 'card_expiry_30' | 'card_expiry_7';
  paymentMethodId: string;
  expiryKey: string;
  payload: LifecyclePayload;
  now?: Date;
}): Promise<number> {
  const { db, target, template, paymentMethodId, expiryKey, payload } = options;
  const now = options.now ?? new Date();

  return insertRows(
    db,
    [
      {
        stripe_customer_id: target.stripeCustomerId,
        user_id: target.userId,
        recipient: target.recipient,
        template,
        scope_key: `${paymentMethodId}:${expiryKey}`,
        send_after: now.toISOString(),
        payload,
      },
    ],
    `card expiry ${template} ${paymentMethodId}`,
  );
}

// ---------------------------------------------------------------------------
// Restart after a card-failure cancel
// ---------------------------------------------------------------------------

/**
 * Queue `payment_failed_restart`, due now. One per ended subscription:
 * scope_key is the subscription id, so a redelivered deletion inserts
 * nothing. The eligibility decision (reason payment_failed, a successful MCP
 * call in the last 7 days, the flag) is the caller's; see
 * src/lib/billing/payment-restart.ts.
 */
export async function queuePaymentRestart(options: {
  db: SupabaseClient<Database>;
  target: QueueTarget;
  subscriptionId: string;
  payload: LifecyclePayload;
  now?: Date;
}): Promise<number> {
  const { db, target, subscriptionId, payload } = options;
  const now = options.now ?? new Date();
  return insertRows(
    db,
    [
      {
        stripe_customer_id: target.stripeCustomerId,
        user_id: target.userId,
        recipient: target.recipient,
        template: 'payment_failed_restart',
        scope_key: subscriptionId,
        send_after: now.toISOString(),
        payload,
      },
    ],
    `payment restart ${subscriptionId}`,
  );
}

// ---------------------------------------------------------------------------
// Cancelling an in-flight sequence
// ---------------------------------------------------------------------------

export type CancelReason =
  | 'payment_recovered'
  | 'subscription_reactivated'
  | 'subscription_deleted'
  | 'suppressed'
  | 'card_replaced'
  | 'no_longer_due'
  | 'undeliverable'
  | 'manual'
  // 3-month pass notices (pass-notices.ts)
  | 'pass_refunded'
  | 'subscription_started'
  | 'pass_renewed'
  | 'pause_changed';

/**
 * Stop the unsent remainder of a sequence.
 *
 * This is the mechanism behind "an email never lands after the charge already
 * succeeded". `invoice.payment_succeeded` cancels the dunning rows for that
 * invoice the moment the retry works, so the day-3 email is never sent to
 * somebody who paid on day 2.
 *
 * It is not the ONLY mechanism, deliberately. The dispatcher re-reads the
 * invoice from Stripe immediately before every send and cancels the row if it
 * is already paid, which covers the cases this cannot: a webhook we never
 * received, an event Stripe did not send because the endpoint was not
 * subscribed to it, a payment taken by hand in the dashboard. Belt AND braces,
 * because the failure being guarded against here is dunning somebody who has
 * already paid, which is the single worst thing this feature can do.
 *
 * Only ever touches rows that are still pending. A row already `sent_at` stays
 * sent; you cannot un-send an email by writing to a table.
 */
export async function cancelOpenSequence(options: {
  db: SupabaseClient<Database>;
  stripeCustomerId: string;
  /** Restrict to one scope (invoice / subscription). Omit for every open row. */
  scopeKey?: string;
  /** Restrict to specific templates, e.g. only the win-backs. */
  templates?: BillingTemplate[];
  reason: CancelReason;
}): Promise<number> {
  const { db, stripeCustomerId, scopeKey, templates, reason } = options;
  try {
    let query = db
      .from('billing_email_sends')
      .update({ cancelled_at: new Date().toISOString(), cancel_reason: reason })
      .eq('stripe_customer_id', stripeCustomerId)
      .is('sent_at', null)
      .is('cancelled_at', null);

    if (scopeKey) query = query.eq('scope_key', scopeKey);
    if (templates?.length) query = query.in('template', templates);

    const { data, error } = await query.select('id');
    if (error) {
      console.error(`[lifecycle-queue] cancel (${reason}) failed: ${error.message}`);
      return 0;
    }
    const n = data?.length ?? 0;
    if (n > 0) {
      console.log(
        `[lifecycle-queue] cancelled ${n} pending email(s) for ${stripeCustomerId} (${reason})`,
      );
    }
    return n;
  } catch (err) {
    console.error('[lifecycle-queue] cancel: unexpected failure, swallowed:', {
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}

/**
 * The subscription is gone. Close out the dunning sequence honestly.
 *
 * TWO DIFFERENT THINGS HAPPEN TO THE FOUR EMAILS, because they do not all
 * become false at the same moment.
 *
 * dunning_1, _3 and _7 are cancelled. Every one of them says some version of
 * "your plan is still running" and "update the card and this carries on", and
 * once the subscription is deleted there is nothing left to carry on. Sending
 * one after the fact would be telling a customer their access is intact on the
 * day it stopped.
 *
 * dunning_14 is BROUGHT FORWARD instead, with `subscriptionClosed` added to its
 * payload so it says "the retries are finished, so the subscription is
 * closing". Its scheduled day sits in the last week of the retry window
 * (retry-window.ts), and Stripe may close the subscription before then; the
 * closing sentence is true at exactly the moment Stripe closes it, and that
 * moment is this event. Cancelling it, which is what this function used to do, deleted
 * the one email in the sequence written for precisely this and left the
 * customer with no final word at all. Its `send_after` is moved to now and it
 * is dispatched right after the response (the cron is the fallback).
 *
 * The dispatcher still re-reads the invoice before sending it, so a
 * subscription that was deleted because the customer cancelled while an unpaid
 * invoice happened to be open is still checked rather than assumed.
 */
export async function cancelDunningForCustomer(
  db: SupabaseClient<Database>,
  stripeCustomerId: string,
  reason: CancelReason,
  options: {
    /**
     * What happens to an unsent dunning_14. 'bring_forward' (the default) sends
     * it now with `subscriptionClosed` set, so it says the plan has closed.
     * 'cancel' drops it: used when the restart email (payment_failed_restart)
     * is queued for the same deletion and already says everything it would.
     */
    finalNotice?: 'bring_forward' | 'cancel';
  } = {},
): Promise<number> {
  const finalNotice = options.finalNotice ?? 'bring_forward';
  const cancelled = await cancelOpenSequence({
    db,
    stripeCustomerId,
    templates:
      finalNotice === 'cancel'
        ? ['dunning_1', 'dunning_3', 'dunning_7', 'dunning_14']
        : ['dunning_1', 'dunning_3', 'dunning_7'],
    reason,
  });
  if (finalNotice === 'cancel') return cancelled;

  try {
    // Read, then write each row: the payload gains `subscriptionClosed`, which
    // switches dunning_14 from "the retries end in about a week" (its
    // scheduled day, in the last week of the retry window) to "the
    // subscription is closing". Since the window grew to a month, Stripe can
    // close a subscription before that day comes round.
    const { data: pending, error: readError } = await db
      .from('billing_email_sends')
      .select('id, payload')
      .eq('stripe_customer_id', stripeCustomerId)
      .eq('template', 'dunning_14')
      .is('sent_at', null)
      .is('cancelled_at', null);
    if (readError) {
      console.error(
        `[lifecycle-queue] could not bring dunning_14 forward for ${stripeCustomerId}: ${readError.message}`,
      );
      return cancelled;
    }
    const moved: Array<{ id: number; send_after: string }> = [];
    for (const row of (pending ?? []) as Array<{ id: number; payload: LifecyclePayload | null }>) {
      const { data, error } = await db
        .from('billing_email_sends')
        .update({
          send_after: new Date().toISOString(),
          payload: { ...(row.payload ?? {}), subscriptionClosed: true },
        })
        .eq('id', row.id)
        .is('sent_at', null)
        .is('cancelled_at', null)
        .select('id, send_after');
      if (error) {
        console.error(
          `[lifecycle-queue] could not bring dunning_14 forward for ${stripeCustomerId}: ${error.message}`,
        );
        continue;
      }
      moved.push(...((data ?? []) as Array<{ id: number; send_after: string }>));
    }
    await kickDueRows(dueIds(moved), `dunning_14 brought forward ${stripeCustomerId}`);
  } catch (err) {
    console.error('[lifecycle-queue] bringing dunning_14 forward failed, swallowed:', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return cancelled;
}

// ---------------------------------------------------------------------------
// Pause: the receipt and the notice 3 days before billing resumes
// ---------------------------------------------------------------------------

/** The reminder goes this many days before the renewal that bills again. */
export const PAUSE_REMINDER_DAYS = 3;

/** scope_key of both pause emails: `${subscriptionId}:${unix seconds}`. */
export function pauseScopeKey(subscriptionId: string, seconds: number): string {
  return `${subscriptionId}:${Math.floor(seconds)}`;
}

/**
 * Insert one row, or revive the unsent row a change cancelled earlier.
 *
 * The identity index (customer, template, scope_key) also covers cancelled
 * rows, so a customer who pauses, resumes early and pauses again with the same
 * dates would get no receipt and, worse, no reminder before billing restarts
 * (found in the 2026-10-24 production test). A row that was SENT is never
 * revived: a replay still sends nothing twice. Never throws.
 */
async function insertOrRevive(db: SupabaseClient<Database>, row: QueueRow, label: string): Promise<number> {
  const inserted = await insertRows(db, [row], label);
  if (inserted > 0) return inserted;
  try {
    const { data, error } = await db
      .from('billing_email_sends')
      .update({
        cancelled_at: null,
        cancel_reason: null,
        send_after: row.send_after,
        payload: row.payload,
        recipient: row.recipient,
        attempts: 0,
        claimed_at: null,
        last_error: null,
      })
      .eq('stripe_customer_id', row.stripe_customer_id)
      .eq('template', row.template)
      .eq('scope_key', row.scope_key)
      .is('sent_at', null)
      .not('cancelled_at', 'is', null)
      .select('id, send_after');
    if (error) {
      console.error(`[lifecycle-queue] ${label}: revive failed: ${error.message}`);
      return 0;
    }
    const revived = data?.length ?? 0;
    if (revived > 0) {
      console.log(`[lifecycle-queue] ${label}: revived ${revived} cancelled row(s)`);
      await kickDueRows(dueIds(data), label);
    }
    return revived;
  } catch (err) {
    console.error(`[lifecycle-queue] ${label}: revive threw, swallowed:`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}

/**
 * Queue `pause_ending_3` for the renewal at `billsAtSeconds`, after cancelling
 * any reminder still open for this customer (an extension or an early resume
 * moves the date, and the old one must never go out). Skipped when the
 * renewal is less than 3 days away: there is nothing to warn about in time.
 */
export async function queuePauseReminder(options: {
  db: SupabaseClient<Database>;
  target: QueueTarget;
  subscriptionId: string;
  billsAtSeconds: number;
  payload: LifecyclePayload;
  now?: Date;
}): Promise<number> {
  const { db, target, subscriptionId, billsAtSeconds, payload } = options;
  const now = options.now ?? new Date();
  await cancelPauseReminders(db, target.stripeCustomerId, 'pause_changed');
  const sendAfter = billsAtSeconds * 1000 - PAUSE_REMINDER_DAYS * DAY_MS;
  if (sendAfter <= now.getTime()) return 0;
  return insertOrRevive(
    db,
    {
      stripe_customer_id: target.stripeCustomerId,
      user_id: target.userId,
      recipient: target.recipient,
      template: 'pause_ending_3',
      scope_key: pauseScopeKey(subscriptionId, billsAtSeconds),
      send_after: new Date(sendAfter).toISOString(),
      payload,
    },
    `pause reminder ${subscriptionId}`,
  );
}

/**
 * scope_key of the pause receipt: the pause start AND the date billing
 * resumes, so an extension that replaces an unsent receipt can queue a new one
 * (the unique index would refuse a second row on the start alone), while a
 * replay of the same pause still inserts nothing.
 */
export function pauseReceiptScopeKey(subscriptionId: string, pausedFromSeconds: number, billsAtSeconds: number): string {
  return `${pauseScopeKey(subscriptionId, pausedFromSeconds)}:${Math.floor(billsAtSeconds)}`;
}

/**
 * The pause receipt (now) and the reminder. One receipt per pause start and
 * resume date (pauseReceiptScopeKey), so a replay inserts nothing.
 */
export async function queuePauseEmails(options: {
  db: SupabaseClient<Database>;
  target: QueueTarget;
  subscriptionId: string;
  pausedFromSeconds: number;
  billsAtSeconds: number;
  payload: LifecyclePayload;
  now?: Date;
}): Promise<number> {
  const { db, target, subscriptionId, pausedFromSeconds, payload } = options;
  const now = options.now ?? new Date();
  const receipt = await insertOrRevive(
    db,
    {
      stripe_customer_id: target.stripeCustomerId,
      user_id: target.userId,
      recipient: target.recipient,
      template: 'pause_started',
      scope_key: pauseReceiptScopeKey(subscriptionId, pausedFromSeconds, options.billsAtSeconds),
      send_after: now.toISOString(),
      payload,
    },
    `pause receipt ${subscriptionId}`,
  );
  const reminder = await queuePauseReminder({ ...options, now });
  return receipt + reminder;
}

/**
 * Cancel an unsent pause receipt. A pause that is removed or extended before
 * the dispatcher picked the receipt up must not announce the old dates (seen
 * in the 2026-10-24 internal test: "paused" arrived after the resume). Returns
 * how many it cancelled, so an extension knows to queue a fresh receipt.
 * Never throws.
 */
export async function cancelUnsentPauseReceipt(
  db: SupabaseClient<Database>,
  stripeCustomerId: string,
  reason: CancelReason,
): Promise<number> {
  return cancelOpenSequence({ db, stripeCustomerId, templates: ['pause_started'], reason });
}

/** Cancel every unsent pause reminder for this customer. Never throws. */
export async function cancelPauseReminders(
  db: SupabaseClient<Database>,
  stripeCustomerId: string,
  reason: CancelReason,
): Promise<number> {
  return cancelOpenSequence({ db, stripeCustomerId, templates: ['pause_ending_3'], reason });
}

// ---------------------------------------------------------------------------
// "Switch to Free" on the billing card
// ---------------------------------------------------------------------------

/**
 * Subscription metadata written by POST /api/billing/downgrade switch_free,
 * holding the period end (unix seconds) that cancel was set for. Read only
 * for that same period end, so a later cancel from the portal, after an
 * un-cancel, is not mistaken for one from the billing card.
 */
export const SWITCH_FREE_METADATA_KEY = 'mcpe_switch_free';

/** 'billing_switch_free' when the scheduled cancel came from the billing card. */
export function cancellationSource(
  metadata: Record<string, string> | null | undefined,
  periodEndSeconds: number | null,
): 'billing_switch_free' | null {
  const marked = metadata?.[SWITCH_FREE_METADATA_KEY];
  return marked && periodEndSeconds != null && marked === String(periodEndSeconds) ? 'billing_switch_free' : null;
}
