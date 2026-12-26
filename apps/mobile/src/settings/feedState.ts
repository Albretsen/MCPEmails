import { t } from '../i18n/index.ts';
import { undo } from '../ui/undo.ts';
import type { AppData, AttentionItem, Mailbox } from './contract.ts';

export function showPullRefresh(focused: boolean, pulled: boolean, refreshing: boolean) {
  return focused && pulled && refreshing;
}

/** Somebody pulled, and there was no answer. Returns what puts the card away. */
export function notChecked() {
  const card = undo.tell({ message: t('Couldn’t refresh. Check your connection and try again.'), failed: true, about: 'updates' });
  return () => { undo.dismiss(card, true); };
}

/** Whether an empty list may have changed since the last answer. One look that fails doesn't take back "All caught up". */
export const outdated = (failures: number, checkedAt: number, now = Date.now()) => failures > 1 && (now < checkedAt || now - checkedAt > 60_000);

export function emptyFeed(mailboxes: readonly { status: string }[]) {
  if (mailboxes.some(box => box.status === 'active')) {
    return { connected: true, title: t('All caught up'), icon: { ios: 'checkmark.circle', android: 'check_circle' } } as const;
  }
  return {
    connected: false,
    title: t('No connected inbox'),
    icon: { ios: 'tray', android: 'inbox' },
  } as const;
}

/** What one inbox needs. Only what Attention lists needs attention. An inbox whose setup was never finished is not a
 * problem but something to finish. */
export function inboxState({ attention }: Pick<AppData, 'attention'>, box: Pick<Mailbox, 'id' | 'status'>) {
  if (attention.some(item => item.kind === 'disconnected' && item.mailboxId === box.id)) return 'attention';
  return box.status === 'active' ? 'connected' : 'unfinished';
}

/** All of them in a few words, the most urgent first. */
export function inboxesState(data: Pick<AppData, 'attention' | 'mailboxes'>) {
  const states = data.mailboxes.map(box => inboxState(data, box));
  const count = (state: typeof states[number]) => states.filter(value => value === state).length;
  const attention = count('attention');
  const unfinished = count('unfinished');
  if (attention) return { state: 'attention',
    text: attention === 1 ? t('{count} needs a fix', { count: attention }) : t('{count} need a fix', { count: attention }) } as const;
  if (unfinished) return { state: 'unfinished', text: t('{count} not finished', { count: unfinished }) } as const;
  return { state: 'connected', text: !states.length ? t('No inboxes') : states.length === 1 ? t('Connected') : t('All connected') } as const;
}

// A missing capability on older servers is unknown. Never infer inbox
// management from permission to save personal notification preferences.
export function inboxAccess(data: { canWrite: boolean; canManageInboxes?: boolean }) {
  if (data.canManageInboxes === undefined) return 'unknown';
  return data.canWrite && data.canManageInboxes ? 'allowed' : 'restricted';
}

export function offerFirstApproval(completed: boolean, activity?: readonly unknown[]) {
  return !completed && activity?.length === 0;
}

// Approval subjects are email data. Only closed-set server status labels are UI copy.
export function attentionSubject(item: Pick<AttentionItem, 'kind' | 'subject'> & { draft?: unknown }) {
  if (item.kind === 'disconnected') return item.subject === 'Mailbox unavailable'
    ? t('Inbox unavailable') : t('Inbox disconnected');
  if (item.kind === 'failed') return item.subject === 'Check send status'
    ? t('Not confirmed as sent') : t('Scheduled email not sent');
  // The server's own words, for a request whose email this person can't see.
  return !item.draft && item.subject === 'Send awaiting approval' ? t('Request') : item.subject;
}
