import { dayName } from '../activity/timeline.ts';
import { dateLocale, t } from '../i18n/index.ts';
import { unsavedMessage, type Problem } from '../settings/approval.ts';
import type { DraftProblem } from '../approval/fixture.ts';
import type { Cause, Discarded, Listed, Opened, Refusal, Sending } from './contract.ts';
import type { Edited } from './store.ts';

export const clock = (at: string) => new Date(at).toLocaleTimeString(dateLocale, { hour: 'numeric', minute: '2-digit' });
const midnight = (at: string) => new Date(at).setHours(0, 0, 0, 0);
export const moment = (at: string) => dayName(midnight(at)) + ', ' + clock(at);
export const subjectOf = ({ subject }: { subject: string }) => subject.trim() || t('No subject');

export function byDay(rows: Listed[]) {
  const days = new Map<number, Listed[]>();
  for (const row of rows) {
    const day = midnight(row.writtenAt);
    days.set(day, [...days.get(day) ?? [], row]);
  }
  return [...days].sort(([a], [b]) => b - a).map(([day, data]) => ({ key: String(day), title: dayName(day), data }));
}

export function size(bytes: number) {
  const mega = bytes >= 1024 * 1024;
  const value = mega ? bytes / 1024 / 1024 : Math.max(1, bytes / 1024);
  return value.toLocaleString(dateLocale, { maximumFractionDigits: mega && value < 10 ? 1 : 0 }) + (mega ? ' MB' : ' KB');
}

const refusals = (): Record<Refusal, string> => ({
  role: t('You have read-only access.'),
  mailbox: t('You don’t have permission to send from this mailbox.'),
  receive_only: t('This mailbox can’t send email yet. Add its outgoing mail settings on the web.'),
  reconnect: t('Not sent. Reconnect this mailbox, then try again.'),
  recipients: t('Not sent. Check the recipients and try again.'),
  frozen: t('Not sent. Sending is stopped for this workspace. Contact support to turn it on again.'),
  paused: t('Not sent. Your email provider refused recent emails, so sending from this mailbox is paused. Try again in an hour.'),
  limit: t('Not sent. The sending limit is reached. Try again later.'),
  domain: t('Not sent. This workspace doesn’t allow one of the recipients. Remove that recipient, or ask a workspace owner or admin.'),
  provider: t('Not sent. Your email provider refused this email. Try sending it from your mail app.'),
  unavailable: t('Not sent. Something went wrong on our side. Try again in a few minutes.'),
});

const causes = (address?: string): Partial<Record<Cause, string>> => ({
  recipient_refused: address ? t('Not sent. The mail server didn’t accept {address}. Check the address, or remove it and send again.', { address })
    : t('Not sent. The mail server didn’t accept one of the recipients. Check the addresses and try again.'),
  recipient_not_allowed: address ? t('Not sent. This test server can’t send to {address}. Use a test address instead.', { address }) : undefined,
  sender_refused: address ? t('Not sent. Your email provider doesn’t allow sending from {address}. Check your sender addresses in your email account.', { address }) : undefined,
  too_large: t('Not sent. This email is too large for your email provider. Remove attachments in your mail app, then try again.'),
  content_refused: t('Not sent. Your email provider’s spam filter refused this email. Change the text, then try again.'),
  account_blocked: t('Not sent. Your email provider has blocked sending from this account. Sign in on your provider’s website to see why.'),
  mailbox_full: t('Not sent. Your mailbox is full. Delete some emails, then try again.'),
  connection_refused: t('Not sent. Your email provider is blocking MCPEmails right now. Try again later, or contact support if it continues.'),
  server_unreachable: t('Not sent. We couldn’t reach your email provider. Try again in a few minutes.'),
  server_busy: t('Not sent. Your email provider isn’t accepting email right now. Try again in a few minutes.'),
  offline: t('Not sent. Check your connection and try again.'),
  too_fast: t('Not sent. Too many attempts in a short time. Wait a minute, then try again.'),
  access: t('Not sent. Your access to this workspace may have changed. Go back to Drafts and try again.'),
});

/** What happened, then what to do, then what the provider said about it. */
export function refusal({ reason, detail: { code, address, said } = {} }: Extract<Sending, { status: 'refused' }>) {
  return { reason: code && causes(address)[code] || refusals()[reason],
    ...(said ? { said: t('Your email provider said: “{words}”', { words: said }) } : {}) };
}
/** One recipient was refused: marked where it is until the recipients change. */
export function refusedRecipient(result: Sending | undefined): DraftProblem & { address: string } | undefined {
  if (result?.status !== 'refused' || !result.detail?.address) return;
  const { code, address } = result.detail;
  if (code === 'recipient_refused' || code === 'recipient_not_allowed') return { address, ...refusal(result) };
}

/** What to say when a send did not end with the email on its way. Null when it did. */
export function sendProblem(result: Sending): string | null {
  switch (result.status) {
    case 'sent': case 'held': return null;
    case 'uncertain': return unsure();
    case 'changed': return t('Not sent. This draft changed in your mailbox. Read the new version, then send it.');
    case 'gone': return gone();
    case 'collision': return collision(result.by);
    case 'refused': { const { reason, said } = refusal(result); return said ? reason + '\n\n' + said : reason; }
  }
}
/**
 * What to say about the last send. `again`: another can be confirmed. What certainly
 * happened comes first, until the person asks to look again (`checked`).
 */
export function sendMessage(result: Sending | undefined, { open, checked, again }: { open: boolean; checked: boolean; again: boolean }): string | null {
  if (result && result.status !== 'uncertain' && !(open && checked)) return sendProblem(result);
  if (open) return checked ? stillUnsure(again) : unsure();
  return result ? sendProblem(result) : null;
}
export const gone = () => t('This draft is no longer in your mailbox. It may have been sent or deleted in another app.');
export const unsure = () => t('We couldn’t confirm whether this email was sent. Check Sent in your mail app before you send it again.');
/** Before a discard. The draft may be all that is left to compare with. */
export const unsureDiscard = (count = 1) => count === 1
  ? t('This email may already have been sent. Check Sent in your mail app first.')
  : t('Some of these emails may already have been sent. Check Sent in your mail app first.');
/** Before a discard from the list. Null: every one is known not to have been sent. */
export function discardWarning(doubts: (boolean | null)[]) {
  if (doubts.includes(true)) return unsureDiscard(doubts.length);
  return doubts.includes(null) ? t('We couldn’t check for earlier sends. If you tried to send an email, check Sent in your mail app first.') : null;
}
/** What the row says about sends. A first send that may have gone out outweighs a second that certainly didn’t. */
export function rowStatus(sent: { result?: Sending } | undefined, doubt: boolean | null) {
  if (sent && !sent.result) return t('Sending…');
  if (doubt || sent?.result?.status === 'uncertain') return t('Not confirmed as sent');
  return sent ? t('Not sent') : null;
}
/** After looking again: it is still among the drafts, which proves nothing either way. */
export const stillUnsure = (again: boolean) => again
  ? t('It’s still in Drafts, so we can’t confirm it was sent. Check Sent in your mail app.')
  : t('This email may still be on its way. Check again in a few minutes.');
export const collision = (by: string | null) => by ? t('Not sent. {name} already answered this email.', { name: by })
  : t('Not sent. Someone already answered this email.');

/** Why a change was not saved. The editor stays open, with everything the person typed. */
export function saveProblem(why: Exclude<Edited, { status: 'saved' }>['status']): Problem {
  const kept = t('Your changes weren’t saved. Your text is still here if you want to copy it.');
  switch (why) {
    case 'changed': return [t('This draft changed'), t('It was also changed somewhere else. Your text isn’t saved yet.')];
    case 'replaced': return [t('This draft changed'), t('Your text can’t be added to the other version. Copy it if you need it.')];
    case 'gone': return unsavedMessage('draft_gone');
    case 'sent': return [t('Already sent'), kept];
    case 'held': return [t('Waiting for approval'), kept];
    case 'refused': return [t('Read-only access'), kept];
    case 'unsupported': return [t('This draft can’t be edited here'), t('This change would lose part of the email, so nothing was saved.')];
    case 'recipients': return [t('Check recipients'), t('Check the email addresses.')];
    case 'reconnect': return [t('Mailbox disconnected'), t('Reconnect this mailbox, then try again.')];
    case 'unavailable': return [t('Not saved'), t('Your text is still here. Try again in a moment.')];
  }
}

/** Why something can't be changed or sent here. Null when everything can. */
export function limits(draft: Opened): string | null {
  if (draft.text === null) return t('This email can’t be shown as plain text here. Open it in your mail app to read and send it.');
  if (!draft.canEdit) return t('You have read-only access.');
  if (!draft.edit) return t('This draft can’t be edited here without losing part of it. Edit it in your mail app.');
  if (draft.edit.body === null) return t('The text has formatting that would be lost here. You can change the recipients and the subject.');
  return null;
}

export function discardResult(results: Discarded[]): { message: string; ok: boolean } {
  const [only] = results;
  if (results.length === 1 && only.status === 'sent') return { ok: false, message: t('This draft was already sent.') };
  if (results.length === 1 && only.status === 'held') return { ok: false, message: t('This draft is waiting for approval in Attention.') };
  if (results.length === 1 && only.status === 'changed') return { ok: false, message: t('Not discarded. This draft changed in your mailbox.') };
  const left = results.filter(row => row.status !== 'discarded' && row.status !== 'gone').length;
  const count = results.length - left;
  if (!left) return { ok: true, message: count === 1 ? t('Draft discarded') : t('{count} drafts discarded', { count }) };
  if (!count) return { ok: false, message: left === 1 ? t('Couldn’t discard the draft. Try again.') : t('Couldn’t discard the drafts. Try again.') };
  return { ok: false, message: t('{count} discarded, {left} couldn’t be discarded.', { count, left }) };
}
