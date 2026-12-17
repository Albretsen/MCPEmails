import type { AppData, Mailbox, NotificationPreferences, Policy } from './contract.ts';

export const rules = {
  dashboard: ['Dashboard approval', 'Hold each send for review in the dashboard.'],
  inline: ['Review card in chat', 'Show a card in your AI app. Open the secure review page to decide.'],
  chat: ['Confirm in chat', 'Your assistant asks first. No separate approval request is created.'],
  off: ['No approval', 'Your assistant can send without asking first.'],
} satisfies Record<Policy, [string, string]>;

export type PreferencePage =
  | { name: 'Mailboxes' | 'Approvals' | 'Notifications' }
  | { name: 'Mailbox' | 'Sending rule' | 'New mail'; mailboxId: string };

export function health(status: string) {
  switch (status) {
    case 'active': return 'Connected';
    case 'disconnected': case 'expired': return 'Reconnect needed';
    case 'error': return 'Connection issue';
    case 'paused': return 'Paused';
    case 'pending': return 'Connection pending';
    default: return 'Check connection';
  }
}

export function canSelect(data: AppData, box: Mailbox, policy: Policy) {
  return data.canWrite && box.canEdit && (policy !== 'chat' || data.chatEnabled);
}

export function samePreferences(a: NotificationPreferences, b: NotificationPreferences) {
  return a.enabled === b.enabled && a.payloadMode === b.payloadMode &&
    a.quietStart === b.quietStart && a.quietEnd === b.quietEnd && a.quietTimezone === b.quietTimezone;
}

export function sampleSettings(): AppData {
  const preferences: NotificationPreferences = {
    enabled: false, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null,
  };
  return {
    user: { id: 'sample', email: 'alex@example.com' }, workspaceId: 'sample', attention: [],
    chatEnabled: true, canWrite: true,
    mailboxes: [
      { id: 'personal', displayName: 'Alex', email: 'alex@example.com', provider: 'gmail', status: 'active',
        canEdit: true, policy: 'dashboard', notifications: { ...preferences, enabled: true } },
      { id: 'studio', displayName: 'Studio', email: 'studio@example.org', provider: 'outlook', status: 'disconnected',
        canEdit: false, policy: 'inline', notifications: preferences },
    ],
  };
}

export type Update = { policy: Policy } | { notifications: NotificationPreferences };
export type Store = {
  data: AppData;
  save: (id: string, change: Update) => Promise<boolean>;
  saving: boolean;
  stale: boolean;
  preview?: boolean;
};
