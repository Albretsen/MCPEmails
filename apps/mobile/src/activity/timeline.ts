import { moment, startOfDay } from '../i18n/dates.ts';
import { t, within } from '../i18n/index.ts';
import { unsure } from '../drafts/words.ts';
import type { ActivityCommand, ActivityEntry } from '../settings/contract.ts';
import type { MailStatus } from '../ui/MailRow.tsx';

export const filters = ['All', 'Scheduled', 'Decisions', 'Problems'] as const;
export type Filter = typeof filters[number];

/** One email, however many entries it left: asked for, asked for again, approved, sent. */
export type Story = {
  /** Every request for it, oldest first. More than one when it expired and was put up again. */
  requests: ActivityEntry[];
  /** Every attempt to send it, oldest first. */
  sends: ActivityEntry[];
  /** The last of them: where the email is now, and what anything done to it is done to. */
  entry: ActivityEntry;
};

const time = Date.parse;
const keyOf = ({ mailboxId }: ActivityEntry, id: string) => mailboxId + '/' + id;

/** Joins the entries of one email. Every entry is in exactly one story, and one whose partner isn't here stays alone. */
export function stories(rows: ActivityEntry[]): Story[] {
  const requests = new Map(rows.filter(row => row.kind === 'approval').map(row => [keyOf(row, row.id), row]));
  function latest(row: ActivityEntry) {
    const seen = new Set([row]);
    for (;;) {
      const next = row.renewedAs && requests.get(keyOf(row, row.renewedAs));
      if (!next || seen.has(next)) return row;
      seen.add(row = next);
    }
  }
  const found = new Map<ActivityEntry, Pick<Story, 'requests' | 'sends'>>();
  for (const row of rows) {
    const request = row.kind === 'approval' ? row : row.approvalId && requests.get(keyOf(row, row.approvalId));
    const email = request ? latest(request) : row;
    if (!found.has(email)) found.set(email, { requests: [], sends: [] });
    found.get(email)![row.kind === 'approval' ? 'requests' : 'sends'].push(row);
  }
  return Array.from(found.values(), story => {
    story.requests.sort((a, b) => time(a.createdAt) - time(b.createdAt));
    // Two at the same moment are not a second try. Then the one that failed is what a person has to know.
    story.sends.sort((a, b) => time(a.createdAt) - time(b.createdAt) || Number(a.status === 'failed') - Number(b.status === 'failed'));
    return { ...story, entry: story.sends.at(-1) ?? story.requests.at(-1)! };
  });
}

/** The whole story of the email that this entry is part of, whichever of its entries a page was opened with. */
export const storyOf = (rows: ActivityEntry[], { id, kind, mailboxId, createdAt }: ActivityEntry) => stories(rows).find(story =>
  [...story.requests, ...story.sends].some(row => row.id === id && row.kind === kind && row.mailboxId === mailboxId && row.createdAt === createdAt));

/** The email may have been sent. Older builds only know `failed`, so the server says this next to it. */
export const unconfirmed = ({ status, outcomeUnknown }: Pick<ActivityEntry, 'status' | 'outcomeUnknown'>) => status === 'failed' && outcomeUnknown === true;

/** `again`: it expired, and somebody asked again. */
export type State = ActivityEntry['status'] | 'unconfirmed' | 'again';

const minute = 60_000;
/** Whether somebody chose when it goes out. The queue gives a time to every send, also to one that goes out at once. */
const planned = (entry: ActivityEntry, requests: ActivityEntry[]) => requests.length ? !!requests.at(-1)!.sendAt
  : !!entry.sendAt && time(entry.sendAt) - time(entry.createdAt) > minute;

function stateOf(entry: ActivityEntry, requests: ActivityEntry[], now: number): State {
  if (unconfirmed(entry)) return 'unconfirmed';
  if (entry.status === 'expired' && entry.renewedAs) return 'again';
  // Its time is here, or as good as.
  if (entry.status === 'scheduled' && entry.sendAt && time(entry.sendAt) <= now + (planned(entry, requests) ? 0 : minute)) return 'sending';
  return entry.status;
}

const scheduledFor = (at: string, now: Date) => t('Scheduled for {time}', { time: moment(at, now, true) });

/** Where an email ended, or where it is. A failure always says so, whoever approved it. */
export function statusOf({ entry, requests }: Pick<Story, 'entry' | 'requests'>, now = new Date()): MailStatus & { state: State } {
  const state = stateOf(entry, requests, now.getTime());
  switch (state) {
    case 'sent': return { state, text: t('Sent'), tone: 'green' };
    case 'approved': return { state, text: t('Approved'), tone: 'green' };
    case 'scheduled': return { state, text: entry.sendAt ? scheduledFor(entry.sendAt, now) : t('Scheduled'), tone: 'blue' };
    case 'sending': return { state, text: t('Sending…'), tone: 'blue' };
    case 'again': return { state, text: t('Requested again'), tone: 'blue' };
    case 'expired': return { state, text: t('Expired'), tone: 'amber' };
    // Red and "Not sent" would invite sending it again.
    case 'unconfirmed': return { state, text: t('Not confirmed as sent'), tone: 'amber' };
    case 'failed': return { state, text: t('Not sent'), tone: 'error' };
    case 'rejected': return { state, text: t('Rejected'), tone: 'muted' };
    case 'cancelled': return { state, text: t('Cancelled'), tone: 'muted' };
  }
}

/** The server names people itself, and says these two in English. */
const personIn = (name: string) => name === 'You' ? within(t('You')) : name === 'Workspace member' ? within(t('Workspace member')) : name;

export type Step = { state: State | 'asked'; text: string; at?: string };

/** What happened to an email, in order, from the first request to where it is now. */
export function stepsOf({ requests, sends, entry }: Story, now = new Date()): Step[] {
  const steps: Step[] = [];
  requests.forEach((row, index) => {
    steps.push(index ? { state: 'again', text: t('Requested again'), at: row.createdAt }
      : { state: 'asked', text: row.assistant ? t('Asked by {name}', { name: row.assistant }) : t('Asked for approval'), at: row.createdAt });
    const by = row.actor && { name: personIn(row.actor) };
    const at = row.updatedAt;
    if (row.status === 'expired') steps.push({ state: 'expired', text: t('Expired'), at });
    else if (row.status === 'rejected') steps.push({ state: 'rejected', text: by ? t('Rejected by {name}', by) : t('Rejected'), at });
    else if (row.status === 'cancelled') steps.push({ state: 'cancelled', text: t('Cancelled'), at });
    else steps.push({ state: 'approved', text: by ? t('Approved by {name}', by) : t('Approved'), at });
  });
  // The new request is still waiting, or too long ago to be here.
  if (entry.status === 'expired' && entry.renewedAs) steps.push({ state: 'again', text: t('Requested again') });
  for (const row of sends) {
    const { state, text } = statusOf({ entry: row, requests }, now);
    const chosen = planned(row, requests);
    const who = row.assistant ?? row.actor;
    // Nobody had to approve it.
    if (!requests.length && chosen)
      steps.push({ state: 'asked', text: who ? t('Scheduled by {name}', { name: personIn(who) }) : t('Scheduled'), at: row.createdAt });
    if (row.sendAt && (chosen || state === 'scheduled')) steps.push({ state: 'scheduled', text: scheduledFor(row.sendAt, now) });
    if (state === 'scheduled') continue;
    const sender = row.sentBy ?? (requests.length || chosen ? undefined : row.assistant);
    steps.push({ state, text: state === 'sent' && sender ? t('Sent by {name}', { name: personIn(sender) }) : text,
      at: state === 'sending' ? undefined : row.updatedAt });
  }
  return steps;
}

/** The entry that still says what the email was. The latest of them is what was sent. */
export const emailOf = ({ requests, sends, entry }: Story) =>
  [...requests, ...sends].reverse().find(row => row.recipients.length || row.body) ?? entry;

/** The entry to ask for the files of that email. Another part of the story may still have them, when it names the same ones. */
export function filesIn(story: Story) {
  const email = emailOf(story);
  const names = ({ files }: ActivityEntry) => JSON.stringify(files?.map(({ name, bytes }) => [name, bytes]));
  return [...story.requests, ...story.sends].reverse().find(row => row.files?.some(file => file.open) && names(row) === names(email)) ?? email;
}

/** The server never leaves a subject empty. After a week it no longer knows what the email was about. */
export function subjectOf({ subject, recipients, body }: Pick<ActivityEntry, 'subject' | 'recipients' | 'body'>) {
  if (subject === 'No subject') return t('No subject');
  return !recipients.length && !body && (subject === 'Email' || subject === 'Scheduled email') ? t('An email') : subject;
}

/** The server explains in English. The lines it is known to send are said in the app's language. */
export function reasonOf(entry: Pick<ActivityEntry, 'status' | 'outcomeUnknown' | 'reason'>) {
  if (unconfirmed(entry)) return unsure();
  switch (entry.reason) {
    case 'Delivery could not be confirmed. Check Sent before trying again.': return unsure();
    case 'The message could not be sent.': return t('No email was sent.');
    case 'Check the mailbox connection.': return t('Check the inbox connection.');
    case 'A recipient was refused. No email was sent.': return t('A recipient was refused. No email was sent.');
    case 'The sending limit was reached. No email was sent.': return t('The sending limit was reached. No email was sent.');
    case 'The email was too large. No email was sent.': return t('The email was too large. No email was sent.');
    case 'The email provider could not be reached. No email was sent.': return t('The email provider couldn’t be reached. No email was sent.');
    default: return entry.reason;
  }
}

/** The time in the row, and the day it is under. */
export const stamp = ({ entry }: Story, filter: Filter) => filter === 'Scheduled' && entry.sendAt ? entry.sendAt : entry.updatedAt;

/** The emails of one filter by day: the newest first, and what is scheduled in the order it goes out. */
export function timeline(all: Story[], filter: Filter, now = new Date()) {
  const matches = all.filter(story => {
    switch (filter) {
      case 'Scheduled': return statusOf(story, now).state === 'scheduled';
      case 'Decisions': return !!story.requests.length;
      // Failed, and what may have been sent.
      case 'Problems': return story.entry.status === 'failed';
      default: return true;
    }
  });
  const direction = filter === 'Scheduled' ? 1 : -1;
  matches.sort((a, b) => direction * (time(stamp(a, filter)) - time(stamp(b, filter))));
  const days = new Map<number, Story[]>();
  for (const story of matches) {
    const day = startOfDay(stamp(story, filter));
    days.set(day, [...days.get(day) ?? [], story]);
  }
  return Array.from(days, ([day, data]) => ({ day, key: String(day), data }));
}

/** Whether the row goes out of the list it is in once this has been done to the email. */
export const leaves = (filter: Filter, action: ActivityCommand['action']) =>
  filter === 'Scheduled' ? action === 'cancel' : filter === 'Problems' && action === 'retry';

export function scheduleIssue(sendAt: string, original?: string, now = Date.now()) {
  const at = time(sendAt);
  if (!Number.isFinite(at) || at < now + minute) return t('Choose a time at least one minute from now.');
  if (at > now + 365 * 86400000) return t('Choose a time within the next 365 days.');
  if (original && at === time(original)) return t('Choose a different date or time.');
}

export function permitted(row: ActivityEntry, action: ActivityCommand['action']) {
  if (action === 'renew') return row.kind === 'approval' && row.status === 'expired' && row.canRenew === true;
  if (row.kind !== 'send') return false;
  if (action === 'retry') return row.status === 'failed' && !unconfirmed(row) && row.canRetry === true;
  if (!row.canManage) return false;
  return row.status === 'scheduled' || (row.status === 'failed' && action === 'cancel');
}

// Its own time has passed: it must not go out the moment it is approved.
export const needsTime = (row: ActivityEntry) => !!row.sendAt && !!scheduleIssue(row.sendAt);

// The version a person saw when they decided. Checked again when the server is told, also after device authentication.
export function stillCurrent(row: ActivityEntry | undefined, command: ActivityCommand) {
  return !!row && row.id === command.id && row.mailboxId === command.mailboxId &&
    row.version === command.version && row.createdAt === command.createdAt && permitted(row, command.action) &&
    (command.action === 'reschedule' || (command.action === 'renew' && needsTime(row))
      ? !!command.sendAt && !scheduleIssue(command.sendAt, row.sendAt) : !command.sendAt);
}
