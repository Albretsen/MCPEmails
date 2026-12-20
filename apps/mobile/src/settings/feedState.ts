export function showPullRefresh(focused: boolean, pulled: boolean, refreshing: boolean) {
  return focused && pulled && refreshing;
}

export function emptyFeed(mailboxes: readonly { status: string }[]) {
  if (mailboxes.some(box => box.status === 'active')) {
    return { connected: true, title: 'You’re all caught up', icon: { ios: 'checkmark.circle', android: 'check_circle' } } as const;
  }
  return {
    connected: false,
    title: 'No connected inbox',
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
