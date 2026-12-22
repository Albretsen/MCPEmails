import { t } from '../i18n/index.ts';
export function showPullRefresh(focused: boolean, pulled: boolean, refreshing: boolean) {
  return focused && pulled && refreshing;
}

export function emptyFeed(mailboxes: readonly { status: string }[]) {
  if (mailboxes.some(box => box.status === 'active')) {
    return { connected: true, title: t('You’re all caught up'), icon: { ios: 'checkmark.circle', android: 'check_circle' } } as const;
  }
  return {
    connected: false,
    title: t('No connected inbox'),
    icon: { ios: 'tray', android: 'inbox' },
  } as const;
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
export function attentionSubject(item: Pick<import('./contract.ts').AttentionItem, 'kind' | 'subject'>) {
  if (item.kind === 'disconnected') return item.subject === 'Mailbox unavailable'
    ? t('Mailbox unavailable') : t('Mailbox disconnected');
  if (item.kind === 'failed') return item.subject === 'Check send status'
    ? t('Check send status') : t('Scheduled send failed');
  return item.subject;
}
