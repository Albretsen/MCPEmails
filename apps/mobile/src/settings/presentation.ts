import { t } from '../i18n/index.ts';
import type { Topic } from '../help/form.ts';
import type { PendingNotifications } from './notificationWriter.ts';
import { isRecord } from './contract.ts';
import type { AppData, Mailbox, NotificationPreferences, Policy } from './contract.ts';

export const rules = {
  dashboard: [t('Dashboard approval'), t('Review each send on your phone or in the dashboard.')],
  inline: [t('Review card in chat'), t('Show a card in your AI app. Open the secure review page to decide.')],
  chat: [t('Confirm in chat'), t('Your assistant asks first. No separate approval request is created.')],
  off: [t('No approval'), t('Your assistant can send without asking first.')],
} satisfies Record<Policy, [string, string]>;

export function groupedRules({ data, stale }: Pick<Store, 'data' | 'stale'>, platform: string) {
  const flags = data.sendingRuleV2;
  return !stale && isRecord(flags) && typeof flags.ios === 'boolean' && typeof flags.android === 'boolean'
    && (platform === 'ios' || platform === 'android') && flags[platform] === true;
}

export function ruleText(policy: Policy, grouped: boolean, chatEnabled: boolean) {
  if (!grouped) return rules[policy];
  switch (policy) {
    case 'dashboard': return [t('Review before sending'), t('Approve or reject requests on your phone or in the dashboard.')];
    case 'inline': return [t('Review before sending'), t('Also show a review card in supported chats.')];
    case 'chat': return chatEnabled
      ? [t('Confirm in chat'), t('Your assistant asks first. No separate approval is required.')]
      : [t('Confirm in chat (inactive)'), t('Your workspace paused confirmation. Mail may send without asking.')];
    case 'off': return [t('Send automatically'), t('Your assistant can send without asking. Safety checks still apply.')];
  }
}

export function displayedRule(store: Store, box: Mailbox) {
  return store.pendingRule?.id === box.id ? store.pendingRule.policy : box.policy;
}

export function relaxesRule(store: Store, box: Mailbox, to: Policy) {
  const pending = store.pendingRule;
  // Coalescing can skip an optimistic selection. Compare all states that
  // could be authoritative by the time the next request reaches the server.
  const sources = pending?.id === box.id ? [box.policy, pending.policy, pending.inFlight] : [box.policy];
  return sources.some(from => (to === 'off' && from !== 'off') ||
    (to === 'chat' && (from === 'dashboard' || from === 'inline')));
}

export function policyLabel(store: Store, box: Mailbox, platform: string) {
  return ruleText(displayedRule(store, box), groupedRules(store, platform), store.data.chatEnabled)[0];
}

export function ruleOptions(current: Policy, grouped: boolean, chatEnabled: boolean): Policy[] {
  if (!grouped) return Object.keys(rules) as Policy[];
  return chatEnabled || current === 'chat' ? ['dashboard', 'chat', 'off'] : ['dashboard', 'off'];
}

export function choice(policy: Policy, grouped: boolean) {
  return grouped && policy === 'inline' ? 'dashboard' : policy;
}

export type PreferencePage =
  | { name: 'Mailboxes' | 'Approvals' | 'Notifications' | 'No-approval rules' | 'Workspace' }
  | { name: 'Help'; article?: string }
  | { name: 'Send us a message'; topic?: Topic }
  | { name: 'Mailbox' | 'Sending rule' | 'New mail'; mailboxId: string };

export function health(status: string) {
  switch (status) {
    case 'active': return t('Connected');
    case 'disconnected': case 'expired': return t('Reconnect needed');
    case 'error': return t('Connection issue');
    case 'paused': return t('Paused');
    case 'pending': return t('Connection pending');
    default: return t('Check connection');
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

type RuleChange = { policy: Policy; expectedPolicy: Policy };
export type Update = RuleChange | { notifications: NotificationPreferences };
export type Selection = RuleChange | { notifications: Partial<NotificationPreferences> };

export function displayedNotifications(store: Store, box: Mailbox) {
  return store.pendingNotifications?.id === box.id ? store.pendingNotifications.next : box.notifications;
}

export type PendingRule = { id: string; policy: Policy; inFlight: Policy };
export type Store = {
  data: AppData;
  save: (id: string, change: Selection) => Promise<boolean>;
  saving: boolean;
  pendingNotifications?: PendingNotifications;
  refresh?: () => void;
  pendingRule?: PendingRule;
  stale: boolean;
  preview?: boolean;
};
