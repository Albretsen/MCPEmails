import { t, dateLocale } from '../i18n/index.ts';
import { dayName } from '../activity/timeline.ts';
import type { Automation, Cause, Detail, Filter, Item, Run } from './contract.ts';
import { needsFix, type Problem } from './store.ts';

export const clock = (at: string) => new Date(at).toLocaleTimeString(dateLocale, { hour: 'numeric', minute: '2-digit' });
const midnight = (at: string | Date) => new Date(at).setHours(0, 0, 0, 0);
export const moment = (at: string, now = new Date()) => dayName(midnight(at), now) + ', ' + clock(at);
/** Today by the clock, anything older by its day. */
const brief = (at: string, now: Date) => midnight(at) === midnight(now) ? clock(at) : dayName(midnight(at), now);
const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ');

const reasons = (row: Automation): Record<Cause, string> => ({
  mailbox: row.mailbox.state === 'ok' ? t('Inbox connected again') : t('Inbox disconnected'),
  connection_ended: t('Assistant connection ended'), key_revoked: t('API key stopped working'),
  permission: t('Missing permission'), mailbox_access: t('No access to this inbox'), search: t('Couldn’t search the inbox'),
  folder: t('Folder not found'), settings: t('Settings need a change'), interrupted: t('Runs were interrupted'),
  plan: t('Paused by your plan'), unknown: t('Runs kept failing'),
});

/** A pause by the plan ends by itself and a stop never does, so one is not given as the reason for the other. */
const whyStopped = (row: Automation) => row.state === 'stopped' && row.cause === 'plan' ? 'unknown' : row.cause;

export function reason(row: Automation) {
  if (row.mailbox.state === 'unavailable') return t('Mailbox unavailable');
  if (row.mailbox.state === 'reconnect_required') return t('Inbox disconnected');
  return reasons(row)[whyStopped(row) ?? 'unknown'];
}

/** What one run did, from its own record. The automation may do something else by now. */
export function runTitle(run: Run): string {
  if (run.status === 'running') return t('Checking now…');
  const parts: string[] = [];
  const { action, done, failed, queued, forwards } = run;
  const count = done;
  if (action === 'forward' || queued || forwards) {
    if (forwards) {
      if (forwards.waiting) parts.push(t('{count} waiting for approval', { count: forwards.waiting }));
      if (forwards.sent) parts.push(t('{count} sent', { count: forwards.sent }));
      if (forwards.sending) parts.push(t('{count} sending', { count: forwards.sending }));
      if (forwards.rejected) parts.push(t('{count} rejected', { count: forwards.rejected }));
      if (forwards.expired) parts.push(t('{count} expired', { count: forwards.expired }));
      if (forwards.failed + failed) parts.push(t('{count} failed', { count: forwards.failed + failed }));
      return parts.join(', ');
    }
    // The approvals are no longer on record. Finding mail is all that is known.
    const found = done + queued;
    if (found) parts.push(found === 1 ? t('Found {count} email', { count: found }) : t('Found {count} emails', { count: found }));
  } else if (done) {
    parts.push(action === 'move' ? done === 1 ? t('Moved {count} email', { count }) : t('Moved {count} emails', { count })
      : action === 'label' ? done === 1 ? t('Labeled {count} email', { count }) : t('Labeled {count} emails', { count })
        : action === 'mark_read' ? t('Marked {count} read', { count })
          : action === 'draft_reply' ? done === 1 ? t('Drafted {count} reply', { count }) : t('Drafted {count} replies', { count })
            : done === 1 ? t('Handled {count} email', { count }) : t('Handled {count} emails', { count }));
  }
  if (failed) parts.push(t('{count} failed', { count: failed }));
  return parts.join(', ') || (run.status === 'failed' ? t('Failed run') : t('Nothing to do'));
}

export type Line = { text: string; tone: 'muted' | 'amber' };

/** The one line under each name. */
export function rowLine(row: Automation, now = new Date()): Line {
  const amber = (text: string): Line => ({ text, tone: 'amber' });
  const muted = (text: string): Line => ({ text, tone: 'muted' });
  if (row.state === 'stopped') return amber(join(t('Stopped'), reason(row)));
  if (needsFix(row)) return amber(reason(row));
  const waiting = row.waiting > 0 && t('{count} to approve', { count: row.waiting });
  if (row.state === 'off') return muted(join(t('Paused'), waiting ||
    (row.lastCheckAt ? t('Last checked {date}', { date: brief(row.lastCheckAt, now) }) : t('Hasn’t checked yet'))));
  if (row.paused) return amber(pausedText(row, now));
  if (waiting) return muted(join(waiting, row.result?.forwards?.waiting ? brief(row.result.at, now) : null));
  if (row.failing) return amber(join(t('Last run failed'), row.cause && row.cause !== 'unknown' ? reason(row) : null));
  if (row.result) return muted(join(runTitle(row.result), brief(row.result.at, now)));
  return muted(row.lastCheckAt ? t('No matching mail lately') : t('Waiting for its first check'));
}

export function pausedText(row: Automation, now = new Date()) {
  return row.paused?.reason === 'parked' ? t('Paused with its inbox')
    : row.paused?.until ? t('Paused by your plan until {date}', { date: brief(row.paused.until, now) }) : t('Paused by your plan');
}

export function stateDetail(row: Automation, now = new Date()): string | undefined {
  if (row.state !== 'on') return row.lastCheckAt ? t('Last checked {date}', { date: moment(row.lastCheckAt, now) }) : t('Hasn’t checked yet');
  if (row.paused) return pausedText(row, now);
  if (row.running) return t('Checking now…');
  return row.nextCheckAt ? t('Next check: {time}', { time: moment(row.nextCheckAt, now) }) : t('Checking soon');
}

/** Said before the switch is moved, never after. */
export const catchUp = (row: Automation) => row.catchUp === 'new' ? t('It will handle mail that arrives after you turn it on.')
  : row.catchUp === 'all' ? t('Turning it on also handles mail that arrived while it was off, and older matching mail still in the inbox.')
    : t('Turning it on also handles mail that arrived while it was off.');

/** What to ask before turning one on, or null when the screen already says it all.
 * Forwards that leave with nobody asked are always said, wherever the switch is. */
export function beforeTurningOn(row: Automation, onList: boolean): string | null {
  const address = row.targets.join(', ');
  const forward = row.action !== 'forward' ? null
    : row.withoutApproval ? t('Most matching emails are forwarded to {address} right away, and nobody is asked to approve them first. Some can still wait for approval, for example when the sender can’t be verified.', { address }) : row.withoutApproval === null ? t('Matching emails are forwarded to {address}. We couldn’t check whether each one waits for approval first.', { address }) : t('Matching emails are forwarded to {address} only after you approve each one.', { address });
  if (onList) return forward ? forward + ' ' + catchUp(row) : row.catchUp === 'new' ? null : catchUp(row);
  return forward && row.withoutApproval !== false ? forward + ' ' + catchUp(row) : null;
}

/** Why it is not running, as a sentence. One that stopped never starts again by itself. */
export function explain(row: Automation): string {
  const { email, state } = row.mailbox;
  const why = state === 'unavailable' ? t('There is no mailbox behind {email} anymore.', { email })
    : state === 'reconnect_required' ? t('{email} is disconnected.', { email })
      : row.cause === 'mailbox' ? t('{email} is connected again. The automation stays off until you turn it on.', { email })
        : row.state === 'stopped' && row.cause === 'search' ? t('It couldn’t search {email}. Turn it on to try again.', { email })
          : row.state === 'stopped' && row.cause === 'interrupted' ? t('Its runs were cut short. Turn it on to try again.')
            : explainCause(whyStopped(row), email);
  return row.state === 'stopped' && row.failures > 1 ? t('{count} runs in a row failed.', { count: row.failures }) + ' ' + why : why;
}

export function explainCause(cause: Cause | null, email: string): string {
  switch (cause) {
    case 'mailbox': return t('It couldn’t use {email}.', { email });
    case 'connection_ended': return t('The assistant connection it used has ended. Choose another API key on the web.');
    case 'key_revoked': return t('Its API key no longer works. Choose another one on the web.');
    case 'permission': return t('Its API key is missing a permission it needs. Change that on the web.');
    case 'mailbox_access': return t('Its API key has no access to {email}. Change that on the web.', { email });
    case 'search': return t('It couldn’t search {email}. This can clear up by itself.', { email });
    case 'folder': return t('It couldn’t find a folder it needs. Choose another one on the web.');
    case 'settings': return t('Its settings don’t work with this inbox. Edit it on the web.');
    case 'interrupted': return t('Its runs were cut short. This can clear up by itself.');
    case 'plan': return t('It was paused by your plan.');
    default: return t('The reason isn’t known. If it happens again, check its settings on the web.');
  }
}

/** What has to happen first. Nothing here is guessed: with no known remedy the
 * person can simply turn it on again. */
export function remedy(row: Automation): 'reconnect' | 'ask' | 'reconnected' | 'web' | 'none' {
  if (row.mailbox.state === 'unavailable') return 'web';
  if (row.mailbox.state === 'reconnect_required') return row.mailbox.canReconnect ? 'reconnect' : 'ask';
  if (row.cause === 'mailbox') return 'reconnected';
  return row.cause === 'search' || row.cause === 'interrupted' || row.cause === 'plan' || row.cause === 'unknown' || !row.cause ? 'none' : 'web';
}

export function finds(filter: Filter[]): string {
  const day = (value: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T12:00:00' : value)
    .toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' });
  const lines = filter.map(({ field, value }) => {
    if (typeof value === 'boolean') return field === 'unread' ? value ? t('Unread') : t('Already read')
      : field === 'has_attachment' ? value ? t('With an attachment') : t('Without an attachment')
        : field === 'flagged' ? value ? t('Flagged') : t('Not flagged') : '';
    switch (field) {
      case 'from': return t('From {value}', { value });
      case 'to': return t('To {value}', { value });
      case 'cc': return t('Cc {value}', { value });
      case 'subject': return t('“{value}” in the subject', { value });
      case 'body': return t('“{value}” in the message', { value });
      case 'text': return t('“{value}” anywhere', { value });
      case 'since': return t('Received since {date}', { date: day(value) });
      case 'before': return t('Received before {date}', { date: day(value) });
      default: return '';
    }
  });
  // A condition this version can't name is never dropped silently.
  return lines.every(Boolean) && lines.length ? lines.join('\n') : [...lines.filter(Boolean), t('See the web for all conditions')].join('\n');
}

export function then(row: Detail): string {
  const target = row.targets.join(', ');
  switch (row.action) {
    case 'move': return t('Move to {folder}', { folder: target });
    case 'label': return t('Label as {label}', { label: target });
    case 'mark_read': return t('Mark as read');
    case 'forward': return t('Forward to {address}', { address: target });
    case 'draft_reply': return t('Draft a reply');
    default: return t('See it on the web');
  }
}

export function checks(minutes: number) {
  return minutes === 60 ? t('Every hour') : minutes === 1440 ? t('Once a day')
    : minutes % 60 ? t('Every {count} minutes', { count: minutes }) : t('Every {count} hours', { count: minutes / 60 });
}

export type Group = { id: string; runs: Run[]; title: string; time: string };
/** Runs newest first. Failures in a row on one day, for one reason, are one line. */
export function groupRuns(runs: Run[], now = new Date()): Group[] {
  const plain = (run: Run) => run.status === 'failed' && !run.done && !run.queued && !run.failed;
  const groups: Run[][] = [];
  for (const run of runs) {
    const group = groups[groups.length - 1];
    if (group && plain(run) && plain(group[0]) && run.cause === group[0].cause && midnight(run.at) === midnight(group[0].at)) group.push(run);
    else groups.push([run]);
  }
  return groups.map(group => {
    const [first, last] = [group[0], group[group.length - 1]];
    return { id: first.id, runs: group,
      title: group.length > 1 ? t('{count} failed runs', { count: group.length }) : runTitle(first),
      time: group.length > 1 ? t('{day}, {start} to {end}', { day: dayName(midnight(first.at), now), start: clock(last.at), end: clock(first.at) })
        : moment(first.at, now) };
  });
}

export function itemState(item: Item): { text: string; tone: 'green' | 'amber' | 'error' | 'muted' } {
  if (item.outcome === 'failed' || item.forward === 'failed') return { text: t('Failed'), tone: 'error' };
  if (item.outcome === 'skipped') return { text: t('Skipped'), tone: 'muted' };
  const { action } = item;
  if (item.outcome === 'queued' || action === 'forward') {
    switch (item.forward) {
      case 'waiting': return { text: t('Waiting for approval'), tone: 'amber' };
      case 'sending': return { text: t('Sending'), tone: 'muted' };
      case 'sent': return { text: item.withoutApproval ? t('Sent without approval') : t('Sent'), tone: 'green' };
      case 'rejected': return { text: t('Rejected'), tone: 'muted' };
      case 'expired': return { text: t('Expired'), tone: 'muted' };
      default: return { text: t('Outcome no longer on record'), tone: 'muted' };
    }
  }
  return { tone: 'green', text: action === 'move' ? t('Moved') : action === 'label' ? t('Labeled')
    : action === 'mark_read' ? t('Marked as read') : action === 'draft_reply' ? t('Reply drafted') : t('Done') };
}

export function problemText({ kind }: Problem) {
  switch (kind) {
    case 'running': return t('It’s checking mail right now. Try again in a moment.');
    case 'key_missing_scope': return t('Its API key is missing a permission it needs. Change that on the web.');
    case 'invalid': return t('Its settings don’t work with this inbox. Edit it on the web.');
    case 'changed': return t('It was just changed somewhere else. This is how it is now.');
    case 'gone': return t('This automation is no longer available.');
    default: return t('Couldn’t confirm the change. Check your connection and try again.');
  }
}
