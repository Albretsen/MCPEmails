/**
 * What happened to an invite email, in the shape `workspace_invites` stores it
 * (20261201160000_invite_delivery_and_tombstones.sql).
 *
 * WHY. The invite routes used to report `emailDelivered: true` whenever
 * sendInviteEmail() did not throw. Off production, createResend() drops every
 * recipient outside EMAIL_RECIPIENT_ALLOWLIST and answers like an accepted
 * send (id `skipped-not-allowlisted-...`, no error), so on staging an invite
 * to an unlisted address said "Invite sent" and no email ever left. The answer
 * is now read for what it is, and the outcome is stored on the row so the
 * Members page can show it after a reload too.
 */
import { INVALID_RECIPIENT_ERROR, SKIPPED_ID_PREFIX } from '@/lib/email/resend';

/** Values of `workspace_invites.email_status`. NULL on rows older than the column. */
export type InviteEmailStatus = 'sent' | 'failed' | 'skipped' | 'bounced' | 'link';

/** Values of `workspace_invites.email_error`. Short codes, never a provider message. */
export type InviteEmailError =
  | 'provider_error'
  | 'invalid_recipient'
  | 'not_allowlisted'
  | 'not_configured'
  | 'hard_bounce';

export interface InviteDeliveryOutcome {
  status: 'sent' | 'failed' | 'skipped';
  error: InviteEmailError | null;
  messageId: string | null;
}

interface SendAnswer {
  data?: { id?: string | null } | null;
  error?: { name?: string | null; message?: string | null } | null;
}

/** Reads a Resend `emails.send` answer (after createResend's wrappers). */
export function outcomeFromSendAnswer(answer: SendAnswer | null | undefined): InviteDeliveryOutcome {
  const error = answer?.error ?? null;
  if (error) {
    const invalid = error.name === INVALID_RECIPIENT_ERROR
      || (typeof error.message === 'string' && error.message.startsWith(INVALID_RECIPIENT_ERROR));
    return { status: 'failed', error: invalid ? 'invalid_recipient' : 'provider_error', messageId: null };
  }
  const id = typeof answer?.data?.id === 'string' ? answer.data.id : null;
  if (id && id.startsWith(SKIPPED_ID_PREFIX)) {
    return { status: 'skipped', error: 'not_allowlisted', messageId: null };
  }
  return { status: 'sent', error: null, messageId: id };
}

/** A send that threw before Resend answered (no API key, network failure). */
export function outcomeFromThrow(err: unknown): InviteDeliveryOutcome {
  const message = err instanceof Error ? err.message : String(err);
  return {
    status: 'failed',
    error: message.includes('RESEND_API_KEY') ? 'not_configured' : 'provider_error',
    messageId: null,
  };
}

/** The columns to write after an attempt. */
export function deliveryColumns(outcome: InviteDeliveryOutcome, now: Date = new Date()) {
  return {
    email_status: outcome.status as InviteEmailStatus,
    email_error: outcome.error,
    email_message_id: outcome.messageId,
    email_attempted_at: now.toISOString(),
  };
}

/** The columns to write when the admin takes a fresh link instead of an email. */
export function linkOnlyColumns(now: Date = new Date()) {
  return {
    email_status: 'link' as InviteEmailStatus,
    email_error: null,
    email_message_id: null,
    email_attempted_at: now.toISOString(),
  };
}

/**
 * False only when we know the current link did not reach the person by email.
 * NULL (a row from before the column existed) and `link` are not failures.
 */
export function emailReachedInvitee(status: string | null | undefined): boolean {
  return status !== 'failed' && status !== 'skipped' && status !== 'bounced';
}
