/**
 * "A send waits for your approval": the email (and, when the workspace connected
 * one, the Slack message) sent about a minute after a send is held (MCPE-12).
 *
 * WHAT DECIDES ONE IS SENT. supabase/migrations/20261201190000_approval_request_links.sql:
 * pg_cron posts to app/api/internal/approval-requests/dispatch when a pending
 * send has no request_notice_at; that route calls dispatchApprovalRequests,
 * which claims rows (stamping request_notice_at) and sends. At most once per
 * row: a crash after the claim loses the email, the dashboard still lists it.
 * Rule forwards are left out: forward-notices.ts batches those per rule.
 *
 * WHO IS ASKED. The people the review page lets decide (access.ts), and of
 * them:
 *   - a send from someone's PRIVATE mailbox: that mailbox's owner alone
 *     (MCPE-4), never the admins, even though an admin may decide it blind;
 *   - a send the RECIPIENT RULE held, or one from a company mailbox:
 *     owners and admins.
 * Someone who opted out of approval_notices is skipped.
 *
 * EMAIL. All approvers receive the same generic notice with a link to the
 * signed-in dashboard. No mailbox details, message content or decision links
 * go to the email provider. Keep the composer independent of the review model.
 *
 * SLACK. Only sends every workspace member could read anyway: no mailbox, or a
 * company mailbox shared with everyone. Personal and chosen-people mailboxes
 * get no Slack message at all, not even one without content: the mailbox and
 * the fact that a send waits are not the channel's business
 * (20261201230000_approval_slack_chosen_people, whose trigger also refuses to
 * mint a Slack link for them). One message per held send, with its own link
 * that any signed-in decider may use; the link page shows each person only
 * what the review page would (redacted for an owner or admin without access).
 * See slack.ts.
 *
 * LOCALE. English only, like the other server-sent account notices.
 *
 * Never throws.
 */

import { createHash } from 'node:crypto';
import { shell, p } from '@/lib/email/billing-lifecycle';
import { appUrl, unsubscribeUrl } from '@/lib/email/lifecycle';
import { SKIPPED_ID_PREFIX } from '@/lib/email/resend';
import { APPROVAL_NOTICES_CATEGORY, formatDeadline } from './notice-shared';
import { linkPath } from './request-links';
import { slackRequestMessage, type SlackPoster } from './slack';
import type { ApprovalReviewModel } from './review';

export const REQUEST_BATCH = 25;

export interface ClaimedRequest {
  approval_id: string;
  workspace_id: string;
}

/** The facts about a held send that choose who is asked. */
export interface HeldSend {
  id: string;
  workspace_id: string;
  status: string;
  expires_at: string | null;
  hold_reason: string | null;
  /** Who put an expired request back up for approval. They are not told about it. */
  renewed_by?: string | null;
  /** The held send's mailbox id; null when it has none. */
  inbox_id: string | null;
  /** null: the send has no inbox (role rule only). */
  inbox: { visibility: string | null; owner_user_id: string | null; everyone_access: string | null } | null;
}

export interface Approver {
  userId: string;
  email: string;
  unsubscribeToken: string;
}

export interface RequestStore {
  claim(limit: number): Promise<ClaimedRequest[]>;
  heldSend(approvalId: string): Promise<HeldSend | null>;
  /** Members of a live workspace among `userIds` with these roles (all roles when null), not opted out. */
  approvers(workspaceId: string, filter: { userIds?: string[]; roles?: string[] }): Promise<Approver[]>;
  /** The review page's model for this person, or 'not_found'. */
  review(approvalId: string, userId: string): Promise<ApprovalReviewModel | 'not_found'>;
  /** Whether this person can send from this mailbox (inbox_send_allowed). Fails closed. */
  canSend(inboxId: string, userId: string): Promise<boolean>;
  mintLink(args: { approvalId: string; workspaceId: string; userId: null; channel: 'slack'; expiresAt: string }): Promise<string>;
  slackWebhook(workspaceId: string): Promise<string | null>;
  logEvent(payload: Record<string, unknown>, status: 'sent' | 'failed', error: string | null): Promise<void>;
}

export type RequestSender = (email: {
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribe: string;
  idempotencyKey: string;
}) => Promise<{ ok: true; id: string | null } | { ok: false; reason: string }>;

export interface RequestDispatchSummary {
  claimed: number;
  emailed: number;
  slacked: number;
  skipped: number;
  failed: number;
}

/** A held send with no expiry gets links that last as long as the default window. */
const DEFAULT_LINK_TTL_MS = 24 * 60 * 60 * 1000;

function linkExpiry(held: HeldSend): string {
  return held.expires_at ?? new Date(Date.now() + DEFAULT_LINK_TTL_MS).toISOString();
}

function isPrivateInbox(held: HeldSend): boolean {
  return held.inbox !== null && held.inbox.visibility !== 'company';
}

/**
 * Who is asked, before the per-person access check. A personal mailbox's
 * holds go to its owner alone, recipient-rule holds included: personal means
 * private from owner and admins too (MCPE-4, lib/approvals/access.ts).
 */
export function approverFilter(held: HeldSend): { userIds?: string[]; roles?: string[] } | null {
  if (isPrivateInbox(held)) {
    const owner = held.inbox?.owner_user_id ?? null;
    return owner ? { userIds: [owner] } : null;
  }
  return { roles: ['owner', 'admin'] };
}

/**
 * Slack is a channel: only sends with no mailbox, or from a company mailbox
 * shared with everyone (everyone_access set). A chosen-people mailbox
 * (everyone_access NULL) never posts. Mirrors approval_slack_shareable().
 */
export function slackAllowed(held: HeldSend): boolean {
  if (held.inbox === null) return true;
  return held.inbox.visibility === 'company' && typeof held.inbox.everyone_access === 'string' && held.inbox.everyone_access !== '';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function oneLine(value: string, max = 120): string {
  const flat = value.replace(/[\r\n\t]+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function inboxLabel(review: ApprovalReviewModel): string {
  return oneLine(review.identity.email_address || review.identity.display_name || 'a mailbox', 80);
}

/** Only the optional Slack integration gets an excerpt. */
function slackBody(review: ApprovalReviewModel): string | null {
  const raw = review.body.text;
  if (!raw) return null;
  const text = raw.replace(/\r\n/g, '\n').trim();
  return text.length <= 2500 ? text : `${text.slice(0, 2500)}…`;
}

export interface ComposedRequest {
  subject: string;
  text: string;
  html: string;
  unsubscribe: string;
}

export function composeRequestEmail(unsubscribeToken: string): ComposedRequest {
  const unsubscribe = unsubscribeUrl(unsubscribeToken, APPROVAL_NOTICES_CATEGORY);
  const dashboard = absolute('/dashboard/approvals');
  const subject = 'A message is waiting for approval';
  const lead = 'Sign in to MCPEmails to review the message and approve or reject it. If the request expires, the message will not be sent.';
  const footer = 'You get this email because you can approve messages in MCPEmails.';

  const text = [
    subject,
    '',
    lead,
    dashboard,
    '',
    footer,
    `Stop these emails: ${unsubscribe}`,
    '',
    'MCPEmails',
  ].join('\n');

  const html = shell({
    title: subject,
    html: p(lead),
    ctaUrl: escapeHtml(dashboard),
    ctaLabel: 'Open Approvals',
    footerNote: `${footer} <a href="${escapeHtml(unsubscribe)}" style="color:#64748b;text-decoration:underline;">Stop these emails</a>.`,
  });

  return { subject, text, html, unsubscribe };
}

function absolute(path: string): string {
  return `${appUrl()}${path}`;
}

async function dispatchOne(
  claimed: ClaimedRequest,
  store: RequestStore,
  send: RequestSender,
  slack: SlackPoster,
  summary: RequestDispatchSummary,
): Promise<void> {
  const held = await store.heldSend(claimed.approval_id);
  if (!held || held.status !== 'pending') {
    summary.skipped += 1;
    return;
  }
  const filter = approverFilter(held);
  const candidates = filter ? await store.approvers(held.workspace_id, filter) : [];
  const shareable = slackAllowed(held);

  let emailed = 0;
  let failed = 0;
  let lastReason = '';
  let slackReview: ApprovalReviewModel | null = null;

  const companyInboxId = held.inbox?.visibility === 'company' ? (held.inbox_id ?? null) : null;

  for (const person of candidates) {
    const loaded = await store.review(held.id, person.userId);
    if (loaded === 'not_found' || !loaded.canDecide || loaded.state !== 'pending') continue;
    // The review model is still the source of truth for who can decide.
    // Only a Slack post can include content, and only from a sender's view.
    if (shareable && !slackReview &&
        loaded.body.unavailable !== 'withheld_private' && loaded.body.unavailable !== 'withheld_role' &&
        (!companyInboxId || await store.canSend(companyInboxId, person.userId))) {
      slackReview = loaded;
    }
    if (person.userId === held.renewed_by) continue;
    const composed = composeRequestEmail(person.unsubscribeToken);
    const digest = createHash('sha256').update(`${held.id}:${person.userId}`).digest('hex');
    const result = await send({
      to: person.email,
      subject: composed.subject,
      text: composed.text,
      html: composed.html,
      unsubscribe: composed.unsubscribe,
      idempotencyKey: `approval-request-${digest}`,
    });
    if (!result.ok) {
      failed += 1;
      lastReason = result.reason;
    } else if (!result.id?.startsWith(SKIPPED_ID_PREFIX)) {
      emailed += 1;
    }
  }

  let slacked = false;
  let slackReason: string | null = null;
  if (shareable) {
    const webhook = await store.slackWebhook(held.workspace_id);
    if (webhook) {
      // The content an approver who can send from this everyone-shared
      // mailbox sees. With no such approver, nothing goes to the channel.
      if (slackReview) {
        const token = await store.mintLink({
          approvalId: held.id,
          workspaceId: held.workspace_id,
          userId: null,
          channel: 'slack',
          expiresAt: linkExpiry(held),
        });
        const result = await slack(webhook, slackRequestMessage({
          inbox: inboxLabel(slackReview),
          operation: slackReview.operation,
          to: slackReview.recipients.to,
          cc: slackReview.recipients.cc,
          bccCount: slackReview.recipients.bcc_count,
          subject: slackReview.subject,
          body: slackBody(slackReview),
          deadline: slackReview.expires_at ? formatDeadline(slackReview.expires_at) : null,
          approveUrl: absolute(linkPath(token, 'approve')),
          rejectUrl: absolute(linkPath(token, 'reject')),
        }));
        if (result.ok) slacked = true;
        else slackReason = result.reason;
      }
    }
  }

  summary.emailed += emailed;
  summary.failed += failed + (slackReason ? 1 : 0);
  if (slacked) summary.slacked += 1;

  const payload = {
    approval_id: held.id,
    workspace_id: held.workspace_id,
    approvers: candidates.length,
    emailed,
    failed,
    slack: slacked ? 'sent' : slackReason ?? 'none',
  };
  const anyFailure = failed > 0 || slackReason !== null;
  await store.logEvent(payload, anyFailure ? 'failed' : 'sent', anyFailure ? (slackReason ?? lastReason) : null);
}

export async function dispatchApprovalRequests(
  store: RequestStore,
  send: RequestSender,
  slack: SlackPoster,
): Promise<RequestDispatchSummary> {
  const summary: RequestDispatchSummary = { claimed: 0, emailed: 0, slacked: 0, skipped: 0, failed: 0 };
  let claimed: ClaimedRequest[];
  try {
    claimed = await store.claim(REQUEST_BATCH);
  } catch (error) {
    console.error('[approval-requests] claim failed:', error instanceof Error ? error.message : 'unknown');
    return summary;
  }
  summary.claimed = claimed.length;
  for (const row of claimed) {
    try {
      await dispatchOne(row, store, send, slack, summary);
    } catch (error) {
      console.error('[approval-requests] request failed:', {
        approval: row.approval_id,
        error: error instanceof Error ? error.message : 'unknown',
      });
      summary.failed += 1;
    }
  }
  return summary;
}
