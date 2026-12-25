import { t, dateLocale } from '../i18n/index.ts';
import { unsure } from '../drafts/words.ts';
import { labelColumn } from '../approval/addressUtils.ts';
import type { ActivityCommand, ActivityEntry } from '../settings/contract.ts';

export const filters = ['All', 'Scheduled', 'Decisions', 'Problems'] as const;
export type Filter = typeof filters[number];

/** How many names fit beside each other: all of them, two or one. Never so many that one breaks inside a word. */
export function filterColumns(labels: string[], width: number, fontScale: number) {
  const each = labels.map(label => labelColumn([label], 14, fontScale) + 10);
  if (each.reduce((sum, one) => sum + one, 0) <= width) return labels.length;
  return Math.max(...each) <= width / 2 ? 2 : 1;
}

/** The server never leaves a subject empty. */
export const subjectOf = ({ subject }: Pick<ActivityEntry, 'subject'>) => !subject || subject === 'No subject' ? t('No subject') : subject;

/** The email may have been sent. Older builds only know `failed`, so the server says this next to it. */
export const unconfirmed = ({ status, outcomeUnknown }: Pick<ActivityEntry, 'status' | 'outcomeUnknown'>) => status === 'failed' && outcomeUnknown === true;

/** The server explains in English. The lines it is known to send are said in the app's language. */
export function reasonOf(entry: Pick<ActivityEntry, 'status' | 'outcomeUnknown' | 'reason'>) {
  if (unconfirmed(entry)) return unsure();
  switch (entry.reason) {
    case 'Delivery could not be confirmed. Check Sent before trying again.': return unsure();
    case 'The message could not be sent.': return t('No email was sent.');
    case 'Check the mailbox connection.': return t('Check the mailbox connection.');
    case 'A recipient was refused. No email was sent.': return t('A recipient was refused. No email was sent.');
    case 'The sending limit was reached. No email was sent.': return t('The sending limit was reached. No email was sent.');
    case 'The email was too large. No email was sent.': return t('The email was too large. No email was sent.');
    case 'The email provider could not be reached. No email was sent.': return t('The email provider couldn’t be reached. No email was sent.');
    default: return entry.reason;
  }
}

/** The decision behind a send that went out right after it. The queue gives such a send a time too, but nobody chose one. */
export function sentOnApproval(entry: ActivityEntry, rows: ActivityEntry[] = []) {
  const decision = entry.kind === 'send' && entry.approvalId
    ? rows.find(row => row.kind === 'approval' && row.id === entry.approvalId && row.mailboxId === entry.mailboxId) : undefined;
  return decision?.sendAt ? undefined : decision;
}

/** The server names people itself, and says these two in English. */
export const personOf = (name: string) => name === 'You' ? t('You') : name === 'Workspace member' ? t('Workspace member') : name;

export function stamp(entry: ActivityEntry, filter: Filter) {
  return filter === 'Scheduled' && entry.sendAt ? entry.sendAt : entry.updatedAt;
}

export function timeline(rows: ActivityEntry[], filter: Filter) {
  const matches = rows.filter(row => {
    switch (filter) {
      case 'Scheduled': return row.status === 'scheduled';
      case 'Decisions': return row.kind === 'approval';
      // Failed, and what may have been sent.
      case 'Problems': return row.status === 'failed';
      default: return true;
    }
  });
  const direction = filter === 'Scheduled' ? 1 : -1;
  matches.sort((a, b) => direction * (Date.parse(stamp(a, filter)) - Date.parse(stamp(b, filter))));
  const days = new Map<number, ActivityEntry[]>();
  for (const row of matches) {
    const day = new Date(stamp(row, filter)).setHours(0, 0, 0, 0);
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(row);
  }
  return Array.from(days, ([day, data]) => ({ day, key: String(day), data }));
}

export function dayName(day: number, now = new Date()) {
  const midnight = new Date(now);
  const date = midnight.getDate();
  if (day === midnight.setHours(0, 0, 0, 0)) return t('Today');
  if (day === midnight.setDate(date - 1)) return t('Yesterday');
  if (day === midnight.setDate(midnight.getDate() + 2)) return t('Tomorrow');
  return new Date(day).toLocaleDateString(dateLocale, {
    weekday: 'short', month: 'short', day: 'numeric',
    year: new Date(day).getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export function scheduleIssue(sendAt: string, original?: string, now = Date.now()) {
  const time = Date.parse(sendAt);
  if (!Number.isFinite(time) || time < now + 60_000) return t('Choose a time at least one minute from now.');
  if (time > now + 365 * 86400000) return t('Choose a time within the next 365 days.');
  if (original && time === Date.parse(original)) return t('Choose a different date or time.');
}

export function permitted(row: ActivityEntry, action: ActivityCommand['action']) {
  if (action === 'renew') return row.kind === 'approval' && row.status === 'expired' && row.canRenew === true;
  if (row.kind !== 'send') return false;
  if (action === 'retry') return row.status === 'failed' && !unconfirmed(row) && row.canRetry === true;
  if (!row.canManage) return false;
  return row.status === 'scheduled' || (row.status === 'failed' && action === 'cancel');
}

// A page left open keeps what it said about a renewal only while that is true.
export const renewalHolds = (row: ActivityEntry, waiting: boolean, failed?: boolean) => failed ? !row.renewedAs : waiting;

// Its own time has passed: it must not go out the moment it is approved.
export const needsTime = (row: ActivityEntry) => !!row.sendAt && !!scheduleIssue(row.sendAt);

// Recheck the version captured when the confirmation opened, including after device authentication.
export function stillCurrent(row: ActivityEntry | undefined, command: ActivityCommand) {
  return !!row && row.id === command.id && row.mailboxId === command.mailboxId &&
    row.version === command.version && row.createdAt === command.createdAt && permitted(row, command.action) &&
    (command.action === 'reschedule' || (command.action === 'renew' && needsTime(row))
      ? !!command.sendAt && !scheduleIssue(command.sendAt, row.sendAt) : !command.sendAt);
}
