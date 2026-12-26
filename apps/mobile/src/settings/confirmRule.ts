import { t } from '../i18n/index.ts';
import { showAlert } from '../ui/alert';
import type { Mailbox, Policy } from './contract.ts';
import { ruleText, type Store } from './presentation.ts';

/** Asks before a rule lets more emails out. The answer can come late, so `apply` checks itself that it still counts. */
export function confirmRule({ data, preview }: Store, box: Mailbox, policy: Policy, grouped: boolean, apply: () => void) {
  const [title, action] = policy === 'off' ? [t('Let your assistant send without asking?'), t('Send without asking')]
    : [t('Ask only in the chat?'), t('Ask in the chat')];
  showAlert(title, [box.email, ruleText(policy, grouped, data.chatEnabled)[1], preview && t('Only this preview changes.')].filter(Boolean).join('\n\n'), [
    { text: t('Cancel'), style: 'cancel' },
    { text: action, style: 'destructive', onPress: apply },
  ]);
}
