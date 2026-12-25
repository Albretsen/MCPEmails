import { t } from '../i18n/index.ts';
import { showAlert } from '../ui/alert';
import type { Mailbox, Policy } from './contract.ts';
import { ruleText, type Store } from './presentation.ts';

/** Asks before a rule lets more emails out. The answer can come late, so `apply` checks itself that it still counts. */
export function confirmRule({ data, preview }: Store, box: Mailbox, policy: Policy, grouped: boolean, apply: () => void) {
  const [title, detail] = ruleText(policy, grouped, data.chatEnabled);
  showAlert(t('Change the sending rule?'), box.email + '\n\n' + title + '\n' + detail + '\n\n' +
    (preview ? t('Only this preview changes.') : t('This affects future sends from this mailbox.')), [
    { text: t('Cancel'), style: 'cancel' },
    { text: t('Change rule'), style: 'destructive', onPress: apply },
  ]);
}
