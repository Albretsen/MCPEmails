import { t } from '../i18n/index.ts';
import type { Mailbox } from '../settings/contract.ts';
import type { createPushController } from '../notifications/pushController.ts';
import { connectedAssistant, connectionLabel, type AssistantStatus } from './assistantStatus.ts';

export function assistantCheck(status?: AssistantStatus, unavailable = false) {
  if (unavailable) return { title: t('Check assistant again'), action: 'retry' } as const;
  if (!status) return { title: t('Checking assistant…') } as const;
  const name = connectedAssistant(status);
  if (!name) return { title: t('Connect an assistant'), action: 'connect' } as const;
  return {
    title: status.connected ? connectionLabel(name) : t('Assistant activity detected'),
    action: 'share',
  } as const;
}

type Registration = ReturnType<ReturnType<typeof createPushController>['snapshot']>;
export const alertDetail = {
  on: t('Registered on this phone'),
  off: t('Off · Turn on approval alerts'),
  busy: t('Checking registration…'),
  waiting: t('Waiting for registration'),
  denied: t('Blocked in device settings'),
  unavailable: t('Unavailable on this device or build'),
  error: t('Registration failed · Try again'),
  retryOff: t('Couldn’t turn off alerts · Try again'),
} satisfies Record<Registration, string>;

export function ruleHint(box: Pick<Mailbox, 'policy' | 'canEdit'>, writable: boolean, grouped: boolean) {
  if ((box.policy === 'dashboard' || box.policy === 'inline') && (!writable || !box.canEdit))
    return t('An authorized reviewer must approve requests for this inbox.');
  if (box.policy === 'dashboard' || box.policy === 'inline')
    return t('When you’re ready to send a real email, ask your assistant to send from this inbox. Open Attention to review it.');
  const rule = grouped ? t('Review before sending') : t('Dashboard approval');
  return writable && box.canEdit ? t('Mail can send without phone approval. Choose “{rule}” to review it here.', { rule })
    : t('Mail can send without phone approval. Ask a mailbox manager to choose “{rule}” to review it here.', { rule });
}
