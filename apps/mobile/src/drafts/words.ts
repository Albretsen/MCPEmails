import { dayName } from '../activity/timeline.ts';
import { dateLocale, t } from '../i18n/index.ts';
import type { Discarded, Listed, Opened, Refusal, Saving, Sending } from './contract.ts';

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
  mailbox: t('You don’t have permission to send from this inbox.'),
  receive_only: t('This inbox can’t send email yet. Add its outgoing mail settings on the web.'),
  reconnect: t('Not sent. Reconnect this inbox, then try again.'),
  recipients: t('Not sent. Check the recipients and try again.'),
  frozen: t('Not sent. Sending is stopped for this workspace.'),
  paused: t('Not sent. Sending from this inbox is paused for now because your email provider refused recent emails.'),
  limit: t('Not sent. The sending limit is reached. Try again later.'),
  domain: t('Not sent. This workspace doesn’t allow one of the recipients.'),
  provider: t('Not sent. Your email provider refused this email.'),
  unavailable: t('Not sent. Check your connection and try again.'),
});

/** What to say when a send did not end with the email on its way. Null when it did. */
export function sendProblem(result: Sending): string | null {
  switch (result.status) {
    case 'sent': case 'held': return null;
    case 'uncertain': return unsure();
    case 'changed': return t('Not sent. This draft changed in your mailbox. Read the new version, then send it.');
    case 'gone': return gone();
    case 'collision': return collision(result.by);
    case 'refused': return refusals()[result.reason];
  }
}
export const gone = () => t('This draft is no longer in your mailbox. It may have been sent or deleted in another app.');
export const unsure = () => t('We couldn’t confirm whether this email was sent. Check Sent in your mail app before you send it again.');
export const collision = (by: string | null) => by ? t('Not sent. {name} already answered this email.', { name: by })
  : t('Not sent. Someone already answered this email.');

export function saveProblem(result: Exclude<Saving, { status: 'saved' }>): string {
  switch (result.status) {
    case 'changed': return t('This draft changed in your mailbox. Close the editor to read the new version.');
    case 'unsupported': return t('This change would lose part of the email, so nothing was saved.');
    case 'recipients': return t('Check the email addresses.');
    case 'refused': return t('You have read-only access.');
    case 'sent': return t('This draft was already sent.');
    case 'held': return t('This draft is waiting for approval in Attention.');
    case 'gone': return gone();
    case 'failed': return result.reason === 'reconnect' ? t('Reconnect this inbox, then try again.')
      : t('We couldn’t confirm the change. Close the editor to see what was saved.');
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
