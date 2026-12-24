import { t } from '../i18n/index.ts';
import type { AppData } from './contract.ts';

// Hide My Email addresses can seed both the profile and the default
// workspace name. The relay address is an identifier, not a display name.
export function accountLabels({ user, workspaceName }: Pick<AppData, 'user' | 'workspaceName'>) {
  const relay = /^([^@]+)@(?:privaterelay\.appleid|private\.icloud)\.com$/i.exec(user.email.trim());
  const alias = relay?.[1].toLowerCase();
  function label(value?: string) {
    const text = value?.trim();
    return text && (!alias || !text.toLowerCase().includes(alias)) ? text : undefined;
  }
  const name = label(user.displayName);
  return {
    profile: name ?? (relay ? t('Apple account') : user.email),
    detail: name || relay ? user.email : t('Signed in'),
    workspace: label(workspaceName) ?? (relay ? name ?? t('Personal workspace') : t('Unnamed workspace')),
  };
}
