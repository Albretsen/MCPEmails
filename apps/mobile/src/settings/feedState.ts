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
