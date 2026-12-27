/**
 * The emails about rule forwards: one when a rule queues them, one before they
 * expire, one when an approved or unattended forward fails, and a receipt for what
 * a no-approval rule sent. Sent to the workspace's owners and admins, the only
 * people who can approve.
 *
 * TWO OPT-OUTS. Receipts have their own category. Everything else shares one, so
 * stopping receipts can never stop the emails saying a forward waits or failed.
 *
 * WHAT DECIDES A NOTICE EXISTS. supabase/migrations/20261031220000_forward_approval_notices.sql:
 * pg_cron stamps the approvals and writes one notice per rule, then posts to
 * app/api/internal/forward-notices/dispatch, which calls dispatchForwardNotices.
 * The rule run knows nothing about any of this, so nothing here can stop a run.
 *
 * Email carries only a generic status and a dashboard link. The live counts
 * determine whether to notify and stay in the internal event log. All rule,
 * message and delivery details stay behind sign-in.
 *
 * WHY NOT system-notify. It mails one fixed operator address through an inbox
 * connection. These go to customers, through the same Resend setup and sender as
 * the other account notices. A refused send still reaches the operator through
 * createResend's failure alert, which does go through system-notify. Every
 * finished notice writes a system_events row directly, already processed, so it
 * does not also mail the operator.
 *
 * LOCALE. English only, like the other server-sent account notices: no interface
 * language reaches the server. See src/lib/email/billing-lifecycle.ts.
 *
 * Never throws: a failure is recorded on the notice and retried by the next tick,
 * up to the 5 attempts the claim allows.
 */

import { createHash } from 'node:crypto';
import { shell, p } from '@/lib/email/billing-lifecycle';
import { appUrl, unsubscribeUrl } from '@/lib/email/lifecycle';
import { SKIPPED_ID_PREFIX } from '@/lib/email/resend';
import { APPROVAL_NOTICES_CATEGORY, NOTICE_LOOP_GUARD_HEADER } from './notice-shared';

export { NOTICE_LOOP_GUARD_HEADER };

export const NOTICE_BATCH = 25;
export const NOTICE_MAX_ATTEMPTS = 5;
export const APPROVAL_RECEIPTS_CATEGORY = 'approval_receipts' as const;
/**
 * A reminder covers every forward within this long of its deadline, the same 48
 * hours the database stamps (enqueue_forward_approval_notices), so each forward is
 * counted as expiring soon in the one reminder it ever gets.
 */
export const EXPIRES_SOON_MS = 48 * 60 * 60 * 1000;

export type NoticeKind = 'queued' | 'reminder' | 'receipt' | 'coverage_paused' | 'failed';

// Keep the templates independent of the claimed row. In particular, even URLs
// in the email must not include rule IDs, destinations or approval identifiers.
const NOTICE_COPY = {
  queued: {
    subject: 'Forwarding approval needed',
    body: 'Review pending forwards in the dashboard. Only approved forwards will be sent.',
    page: 'approvals',
  },
  reminder: {
    subject: 'Forwarding approval expires soon',
    body: 'Please review pending forwards in the dashboard before they expire.',
    page: 'approvals',
  },
  failed: {
    subject: 'Forwarding needs your attention',
    body: 'MCPEmails could not confirm delivery. Check Approvals and your Sent folder before sending again.',
    page: 'approvals',
  },
  receipt: {
    subject: 'Forwarding receipt',
    body: 'An automation forwarded mail without manual approval. Open the run log on the Automations page for details.',
    page: 'automations',
  },
  coverage_paused: {
    subject: 'A no-approval rule has been paused',
    body: 'Repeated delivery failures paused a rule. New forwards covered by it now wait for approval. To resume the rule, switch it off and on again on the Automations page.',
    page: 'automations',
  },
} as const satisfies Record<NoticeKind, { subject: string; body: string; page: 'approvals' | 'automations' }>;

function noticeCategory(kind: NoticeKind) {
  return kind === 'receipt' ? APPROVAL_RECEIPTS_CATEGORY : APPROVAL_NOTICES_CATEGORY;
}

export function composeForwardNotice(kind: NoticeKind, unsubscribeToken: string) {
  const { subject, body, page } = NOTICE_COPY[kind];
  const link = `${appUrl()}/dashboard/${page}`;
  const unsubscribe = unsubscribeUrl(unsubscribeToken, noticeCategory(kind));
  const label = page === 'approvals' ? 'Open Approvals' : 'Open Automations';
  const stop = kind === 'receipt' ? 'Stop these receipts' : 'Stop these emails';
  const note = kind === 'receipt'
    ? 'If you stop receipts, you will still hear when forwards wait or fail. The run log remains available.'
    : 'If you stop these emails, check Approvals for pending, expiring or failed forwards.';
  return {
    subject,
    text: [body, '', link, '', note, `${stop}: ${unsubscribe}`, '', 'MCPEmails'].join('\n'),
    html: shell({
      title: subject,
      html: p(body),
      ctaUrl: link,
      ctaLabel: label,
      footerNote: `${note} <a href="${unsubscribe.replace(/&/g, '&amp;')}" style="color:#64748b;text-decoration:underline;">${stop}</a>.`,
    }),
    unsubscribe,
  };
}

// ---------------------------------------------------------------------------
// The dispatcher
// ---------------------------------------------------------------------------

export interface ClaimedNotice {
  id: string;
  workspace_id: string;
  triage_rule_id: string | null;
  no_approval_rule_id?: string | null;
  kind: NoticeKind;
  attempts: number;
}

export interface NoticeRecipient {
  userId: string;
  email: string;
  unsubscribeToken: string;
}

export interface WaitingForwards {
  count: number;
  /** How many are within EXPIRES_SOON_MS of their deadline. */
  expiringSoon: number;
}

export type NoticeFinish =
  | { status: 'pending'; error: string }
  | { status: 'sent' }
  | { status: 'failed'; error: string }
  | { status: 'cancelled'; error: string };

export interface NoticeStore {
  claim(limit: number): Promise<ClaimedNotice[]>;
  ruleExists(ruleId: string): Promise<boolean>;
  waiting(ruleId: string): Promise<WaitingForwards | null>;
  receiptCount(noticeId: string): Promise<number>;
  noApprovalRuleExists(ruleId: string): Promise<boolean>;
  failedCount(noticeId: string): Promise<number>;
  /**
   * Who hears about this rule's forwards, among those who have not opted out of
   * this category. Owners and admins of a live workspace; when the rule runs on
   * a personal mailbox, its owner alone (MCPE-4, src/lib/approvals/access.ts).
   */
  recipients(workspaceId: string, category: string, ruleId?: string | null): Promise<NoticeRecipient[]>;
  finish(id: string, outcome: NoticeFinish): Promise<void>;
  logEvent(event: {
    status: 'sent' | 'failed';
    error: string | null;
    payload: Record<string, unknown>;
  }): Promise<void>;
}

export type NoticeSender = (email: {
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribe: string;
  idempotencyKey: string;
}) => Promise<{ ok: true; id: string | null } | { ok: false; reason: string }>;

export interface DispatchSummary {
  claimed: number;
  sent: number;
  cancelled: number;
  retried: number;
  failed: number;
}

/** Check live state to cancel stale notifications before sending. */
async function noticeStatus(notice: ClaimedNotice, store: NoticeStore): Promise<{ cancel: string } | { count: number }> {
  if (notice.kind === 'coverage_paused') {
    return notice.no_approval_rule_id && await store.noApprovalRuleExists(notice.no_approval_rule_id)
      ? { count: 0 }
      : { cancel: 'rule_gone' };
  }
  const ruleId = notice.triage_rule_id;
  if (!ruleId || !await store.ruleExists(ruleId)) return { cancel: 'rule_gone' };
  if (notice.kind === 'receipt') {
    const count = await store.receiptCount(notice.id);
    return count ? { count } : { cancel: 'nothing_sent' };
  }
  if (notice.kind === 'failed') {
    const count = await store.failedCount(notice.id);
    return count ? { count } : { cancel: 'nothing_failed' };
  }
  const waiting = await store.waiting(ruleId);
  if (!waiting || waiting.count === 0) return { cancel: 'nothing_waiting' };
  if (notice.kind === 'reminder' && waiting.expiringSoon === 0) return { cancel: 'nothing_expiring' };
  return { count: waiting.count };
}

async function dispatchOne(notice: ClaimedNotice, store: NoticeStore, send: NoticeSender): Promise<keyof Omit<DispatchSummary, 'claimed'>> {
  const content = await noticeStatus(notice, store);
  if ('cancel' in content) {
    await store.finish(notice.id, { status: 'cancelled', error: content.cancel });
    return 'cancelled';
  }
  const category = noticeCategory(notice.kind);
  const recipients = await store.recipients(notice.workspace_id, category, notice.triage_rule_id);
  if (recipients.length === 0) {
    await store.finish(notice.id, { status: 'cancelled', error: 'no_recipients' });
    return 'cancelled';
  }

  let delivered = 0;
  let skipped = 0;
  let failedCount = 0;
  let lastReason = '';
  for (const recipient of recipients) {
    const composed = composeForwardNotice(notice.kind, recipient.unsubscribeToken);
    const result = await send({
      to: recipient.email,
      subject: composed.subject,
      text: composed.text,
      html: composed.html,
      unsubscribe: composed.unsubscribe,
      // Per notice and per person: a retry after a partial failure or a crash
      // cannot reach anyone twice.
      idempotencyKey: `forward-notice-${createHash('sha256').update(`${notice.id}:${recipient.userId}`).digest('hex')}`,
    });
    if (!result.ok) {
      failedCount += 1;
      lastReason = result.reason;
    } else if (result.id?.startsWith(SKIPPED_ID_PREFIX)) {
      skipped += 1;
    } else {
      delivered += 1;
    }
  }

  if (failedCount > 0 && notice.attempts < NOTICE_MAX_ATTEMPTS) {
    await store.finish(notice.id, { status: 'pending', error: lastReason });
    return 'retried';
  }

  const payload = {
    notice_id: notice.id,
    workspace_id: notice.workspace_id,
    rule_id: notice.triage_rule_id,
    no_approval_rule_id: notice.no_approval_rule_id ?? null,
    kind: notice.kind,
    waiting: content.count,
    recipients: recipients.length,
    delivered,
    skipped,
    failed: failedCount,
  };

  if (failedCount === recipients.length) {
    await store.finish(notice.id, { status: 'failed', error: lastReason });
    await store.logEvent({ status: 'failed', error: lastReason, payload });
    return 'failed';
  }
  await store.finish(notice.id, { status: 'sent' });
  await store.logEvent({ status: 'sent', error: null, payload });
  return 'sent';
}

export async function dispatchForwardNotices(store: NoticeStore, send: NoticeSender): Promise<DispatchSummary> {
  const summary: DispatchSummary = { claimed: 0, sent: 0, cancelled: 0, retried: 0, failed: 0 };
  let notices: ClaimedNotice[];
  try {
    notices = await store.claim(NOTICE_BATCH);
  } catch (error) {
    console.error('[forward-notices] claim failed:', error instanceof Error ? error.message : 'unknown');
    return summary;
  }
  summary.claimed = notices.length;
  for (const notice of notices) {
    try {
      summary[await dispatchOne(notice, store, send)] += 1;
    } catch (error) {
      // Left in 'sending': the lease runs out and the next tick retries it.
      console.error('[forward-notices] notice failed:', {
        notice: notice.id,
        error: error instanceof Error ? error.message : 'unknown',
      });
      summary.retried += 1;
    }
  }
  return summary;
}
