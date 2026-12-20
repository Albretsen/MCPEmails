import type { Mailbox } from '../settings/contract.ts';
import type { createPushController } from '../notifications/pushController.ts';
import { connectedAssistant, connectionLabel, type AssistantStatus } from './assistantStatus.ts';

export function assistantCheck(status?: AssistantStatus, unavailable = false) {
  if (unavailable) return { title: 'Check assistant again', action: 'retry' } as const;
  if (!status) return { title: 'Checking assistant…' } as const;
  const name = connectedAssistant(status);
  if (!name) return { title: 'Connect an assistant', action: 'connect' } as const;
  return {
    title: status.connected ? connectionLabel(name) : 'Assistant activity detected',
    action: 'share',
  } as const;
}

type Registration = ReturnType<ReturnType<typeof createPushController>['snapshot']>;
export const alertDetail = {
  on: 'Registered on this phone',
  off: 'Off · Turn on approval alerts',
  busy: 'Checking registration…',
  waiting: 'Waiting for registration',
  denied: 'Blocked in device settings',
  unavailable: 'Unavailable on this device or build',
  error: 'Registration failed · Try again',
  retryOff: 'Couldn’t turn off alerts · Try again',
} satisfies Record<Registration, string>;

export function ruleHint(box: Pick<Mailbox, 'policy' | 'canEdit'>, writable: boolean, grouped: boolean) {
  if ((box.policy === 'dashboard' || box.policy === 'inline') && (!writable || !box.canEdit))
    return 'An authorized reviewer must approve requests for this inbox.';
  if (box.policy === 'dashboard' || box.policy === 'inline')
    return 'When you’re ready to send a real email, ask your assistant to send from this inbox. Open Attention to review it.';
  const rule = grouped ? 'Review before sending' : 'Dashboard approval';
  const change = writable && box.canEdit ? 'Choose' : 'Ask a mailbox manager to choose';
  return 'Mail can send without phone approval. ' + change + ' “' + rule + '” to review it here.';
}
