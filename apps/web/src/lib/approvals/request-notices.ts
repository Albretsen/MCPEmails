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
 * CONTENT ONLY FOR "CAN SEND". On a company mailbox, an approver gets the
 * recipients, subject and body only when they can send from that mailbox
 * (inbox_send_allowed, 20261201220000). An owner or admin outside a
 * chosen-people mailbox, or with read access only, still decides, from the
 * metadata alone (mailbox, attachments count, deadline).
 *
 * WHAT IT SAYS. What the review page would show that person: recipients,
 * subject and the plain-text body (clipped), from loadApprovalForReview, so a
 * redacted view stays redacted in the email too. The subject line names the
 * mailbox only: a rule in the approver's own mailbox must not pick the email
 * up by the held message's subject.
 *
 * THE BUTTONS. Approve and Reject open /approvals/link/<token>?d=..., a page
 * where the decision is confirmed with one more tap. Nothing acts on GET, so a
 * mail scanner that opens links decides nothing. See request-links.ts.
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

import { shell, p } from '@/lib/email/billing-lifecycle';
import { appUrl, unsubscribeUrl } from '@/lib/email/lifecycle';
import { SKIPPED_ID_PREFIX } from '@/lib/email/resend';
import { isStaging, limitedStagingFeatures } from '../env/app-env.ts';
import { stagingNotice } from '../email/staging-notice.ts';
import { APPROVAL_NOTICES_CATEGORY, formatDeadline } from './notice-shared';
import { linkPath } from './request-links';
import { slackRequestMessage, type SlackPoster } from './slack';
import type { ApprovalReviewModel } from './review';

export const REQUEST_BATCH = 25;
/** Body characters carried in the email. The page shows the rest. */
export const EMAIL_BODY_CHARS = 4000;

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
  mintLink(args: { approvalId: string; workspaceId: string; userId: string | null; channel: 'email' | 'slack'; expiresAt: string }): Promise<string>;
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

/**
 * The review as metadata only: no recipients, subject, attachments or body.
 * What an approver who cannot send from the mailbox gets in the email.
 */
export function withholdContent(review: ApprovalReviewModel): ApprovalReviewModel {
  return {
    ...review,
    recipients: { to: [], cc: [], bcc: [], bcc_count: 0 },
    subject: '',
    attachment_count: 0,
    attachments: [],
    reply_to: [],
    body: { text: null, html: null, truncated: false, unavailable: 'withheld_private' },
  };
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

/** The plain text a reviewer would read first, clipped for an email or a Slack message. */
export function bodyExcerpt(review: ApprovalReviewModel, max = EMAIL_BODY_CHARS): { text: string | null; clipped: boolean } {
  const raw = review.body.text ?? null;
  if (!raw) return { text: null, clipped: false };
  const normalised = raw.replace(/\r\n/g, '\n').trim();
  if (normalised.length <= max) return { text: normalised, clipped: review.body.truncated };
  return { text: `${normalised.slice(0, max)}…`, clipped: true };
}

export interface ComposedRequest {
  subject: string;
  text: string;
  html: string;
  unsubscribe: string;
}

const NOTE_NO_GET = 'Each button opens a page where you confirm. Nothing is sent or rejected from this email alone, and only you can use these links.';

export function composeRequestEmail(
  review: ApprovalReviewModel,
  links: { approve: string; reject: string },
  unsubscribeToken: string,
): ComposedRequest {
  const inbox = inboxLabel(review);
  const unsubscribe = unsubscribeUrl(unsubscribeToken, APPROVAL_NOTICES_CATEGORY);
  const subject = `A send from ${inbox} needs your approval`;
  const redacted = review.body.unavailable === 'withheld_private';
  const deadline = review.expires_at ? formatDeadline(review.expires_at) : null;
  const to = review.recipients.to.map((a) => oneLine(a, 200));
  const cc = review.recipients.cc.map((a) => oneLine(a, 200));
  const bcc = review.recipients.bcc.length
    ? review.recipients.bcc.map((a) => oneLine(a, 200)).join(', ')
    : review.recipients.bcc_count > 0
      ? String(review.recipients.bcc_count)
      : null;
  const subjectLine = redacted ? null : oneLine(review.subject || '(no subject)', 200);
  const attachments = review.attachment_count > 0 ? String(review.attachment_count) : null;
  const excerpt = redacted ? { text: null, clipped: false } : bodyExcerpt(review);

  const rows: Array<[string, string]> = [['From', inbox]];
  if (to.length) rows.push(['To', to.join(', ')]);
  else if (!redacted) rows.push(['To', review.recipientsResolvedAtSend ? 'Resolved when it is sent' : '(none)']);
  if (cc.length) rows.push(['Cc', cc.join(', ')]);
  if (bcc) rows.push(['Bcc', bcc]);
  if (subjectLine) rows.push(['Subject', subjectLine]);
  if (attachments) rows.push(['Attachments', attachments]);
  if (deadline) rows.push(['Decide by', deadline]);

  const lead = redacted
    ? `A send from ${inbox} is waiting for an owner or admin. Its content is shown only to people who can send from this mailbox, so it is not shown here.`
    : `An AI assistant prepared this send from ${inbox}. It is held until you decide.`;
  const when = deadline ? `If nobody decides by ${deadline}, it expires and is not sent.` : null;
  const clippedNote = excerpt.clipped ? 'The message is longer than this. The page shows all of it.' : null;
  const footer = 'You get this because you can approve sends in this workspace. Replies reach support.';
  const stop = 'If you stop these emails, held sends wait on the Approvals page until they expire.';

  const factsHtml = `<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:0 0 20px;">${rows
    .map(([label, value]) => `<tr><td style="padding:10px 14px 0;font-size:13px;color:#64748b;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:10px 14px 0;font-size:14px;color:#0f172a;word-break:break-word;">${escapeHtml(value)}</td></tr>`)
    .join('')}<tr><td colspan="2" style="padding:0 0 10px;"></td></tr></table>`;
  const bodyHtml = excerpt.text
    ? `<div style="margin:0 0 20px;padding:14px;border:1px solid #e2e8f0;border-radius:8px;font-size:14px;color:#334155;line-height:1.55;white-space:pre-wrap;word-break:break-word;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">${escapeHtml(excerpt.text)}</div>`
    : '';
  const rejectHtml = `<p style="margin:-12px 0 24px;font-size:15px;"><a href="${escapeHtml(links.reject)}" style="color:#b91c1c;font-weight:600;text-decoration:underline;">Reject</a></p>`;

  const text = [
    lead,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(excerpt.text ? ['', '----', excerpt.text, '----'] : []),
    ...(clippedNote ? [clippedNote] : []),
    '',
    `Approve: ${links.approve}`,
    `Reject: ${links.reject}`,
    '',
    NOTE_NO_GET,
    ...(when ? [when] : []),
    '',
    footer,
    `${stop} Stop these emails: ${unsubscribe}`,
    '',
    'MCPEmails',
  ].join('\n');

  const html = shell({
    title: redacted ? 'A send waits for approval' : 'A send needs your approval',
    html: p(lead) + factsHtml + bodyHtml + (clippedNote ? p(clippedNote) : ''),
    ctaUrl: escapeHtml(links.approve),
    ctaLabel: 'Approve',
    afterCta: rejectHtml + p(NOTE_NO_GET) + (when ? p(when) : ''),
    footerNote: `${escapeHtml(footer)} ${escapeHtml(stop)} <a href="${escapeHtml(unsubscribe)}" style="color:#64748b;text-decoration:underline;">Stop these emails</a>.`,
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
  const expiresAt = linkExpiry(held);

  let emailed = 0;
  let failed = 0;
  let lastReason = '';
  let slackReview: ApprovalReviewModel | null = null;

  const companyInboxId = held.inbox?.visibility === 'company' ? (held.inbox_id ?? null) : null;

  for (const person of candidates) {
    const loaded = await store.review(held.id, person.userId);
    if (loaded === 'not_found' || !loaded.canDecide || loaded.state !== 'pending') continue;
    // Content only for people who can send from a company mailbox.
    const review = companyInboxId && !(await store.canSend(companyInboxId, person.userId))
      ? withholdContent(loaded)
      : loaded;
    const withheld = review.body.unavailable === 'withheld_private' || review.body.unavailable === 'withheld_role';
    if (!slackReview && !withheld) slackReview = review;
    if (person.userId === held.renewed_by) continue;
    const token = isStaging() ? '' : await store.mintLink({
      approvalId: held.id,
      workspaceId: held.workspace_id,
      userId: person.userId,
      channel: 'email',
      expiresAt,
    });
    const composed = isStaging() ? stagingNotice(true) : composeRequestEmail(
      review,
      { approve: absolute(linkPath(token, 'approve')), reject: absolute(linkPath(token, 'reject')) },
      person.unsubscribeToken,
    );
    const result = await send({
      to: person.email,
      subject: composed.subject,
      text: composed.text,
      html: composed.html,
      unsubscribe: composed.unsubscribe,
      idempotencyKey: `approval-request-${held.id}-${person.userId}`,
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
  if (!limitedStagingFeatures() && slackAllowed(held)) {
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
          expiresAt,
        });
        const excerpt = bodyExcerpt(slackReview, 2500);
        const result = await slack(webhook, slackRequestMessage({
          inbox: inboxLabel(slackReview),
          operation: slackReview.operation,
          to: slackReview.recipients.to,
          cc: slackReview.recipients.cc,
          bccCount: slackReview.recipients.bcc_count,
          subject: slackReview.subject,
          body: excerpt.text,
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
