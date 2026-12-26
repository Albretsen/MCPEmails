import { t } from '../i18n/index.ts';
import type { Topic } from '../help/form.ts';
import type { MailProvider } from '../onboarding/SetupMark';
import type { PendingNotifications } from './notificationWriter.ts';
import { isRecord } from './contract.ts';
import type { AppData, Mailbox, NotificationPreferences, Policy } from './contract.ts';

const policies: Policy[] = ['dashboard', 'inline', 'chat', 'off'];

export function groupedRules({ data, stale }: Pick<Store, 'data' | 'stale'>, platform: string) {
  const flags = data.sendingRuleV2;
  return !stale && isRecord(flags) && typeof flags.ios === 'boolean' && typeof flags.android === 'boolean'
    && (platform === 'ios' || platform === 'android') && flags[platform] === true;
}

/** What happens to an email the assistant wants to send, in a few words and in a sentence. Grouped, the card in the chat is a switch of its own. */
export function ruleText(policy: Policy, grouped: boolean, chatEnabled: boolean): [string, string] {
  switch (policy) {
    case 'inline': if (!grouped) return [t('Asks you first, also in the chat'), t('Each email waits in Attention, and a card in the chat leads to it.')];
    // falls through
    case 'dashboard': return [t('Asks you first'), t('Each email waits in Attention until you approve it.')];
    case 'chat': return chatEnabled
      ? [t('Asks you in chat'), t('Your assistant asks in the chat before it sends. Nothing waits in Attention.')]
      : [t('Asks you in chat (inactive)'), t('This is turned off in your workspace, so emails can go out without asking.')];
    case 'off': return [t('Sends without asking'), t('Emails go out right away. Safety checks still apply.')];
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
  if (!grouped) return policies;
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

/** The title of a page is what the row that opened it says. The names above are only for the code and saved places. */
export function pageTitle(name?: PreferencePage['name']) {
  switch (name) {
    case undefined: return t('Settings');
    case 'Mailboxes': return t('Inboxes');
    case 'Mailbox': return t('Inbox');
    case 'Approvals': case 'Sending rule': return t('Ask me before sending');
    case 'Notifications': case 'New mail': return t('Notifications');
    case 'No-approval rules': return t('Always allowed');
    default: return t(name);
  }
}

export function health(status: string) {
  switch (status) {
    case 'active': return t('Connected');
    case 'disconnected': case 'expired': return t('Reconnect needed');
    case 'error': return t('Connection issue');
    case 'paused': return t('Paused');
    case 'pending': return t('Not finished');
    default: return t('Check connection');
  }
}

export function providerOf({ provider }: Pick<Mailbox, 'provider'>): MailProvider {
  const key = provider.toLowerCase();
  if (/google|gmail/.test(key)) return 'gmail';
  if (/microsoft|outlook/.test(key)) return 'outlook';
  if (/icloud|apple/.test(key)) return 'icloud';
  return 'imap';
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

export function displayedNotifications(store: Pick<Store, 'pendingNotifications'>, box: Pick<Mailbox, 'id' | 'notifications'>) {
  return store.pendingNotifications?.get(box.id) ?? box.notifications;
}

/** Notifications can't be changed now. While they are being saved they can: the last choice counts. */
export const notificationsLocked = ({ data, stale, saving, pendingNotifications }: Store) =>
  !data.canWrite || stale || (saving && !pendingNotifications);

export type PendingRule = { id: string; policy: Policy; inFlight: Policy };
export type Store = {
  data: AppData;
  /** Moves at once. A card says when it couldn't be saved. Several inboxes only for notifications. */
  save: (id: string | readonly string[], change: Selection) => Promise<boolean>;
  saving: boolean;
  pendingNotifications?: PendingNotifications;
  refresh?: () => void;
  pendingRule?: PendingRule;
  stale: boolean;
  preview?: boolean;
};
