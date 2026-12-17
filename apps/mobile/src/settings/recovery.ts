import { stillCurrent } from '../activity/timeline.ts';
import type { ActivityEntry, AppData, RecoveryCommand } from './contract.ts';

export type ActivityKey = Pick<ActivityEntry, 'id' | 'mailboxId' | 'kind' | 'createdAt'>;

export function activityEntry(data: AppData, key: ActivityKey) {
  return data.activity?.find(row => row.kind === key.kind && row.id === key.id &&
    row.mailboxId === key.mailboxId && row.createdAt === key.createdAt);
}

export function canRecover(data: AppData, command: RecoveryCommand) {
  if (!data.canWrite) return false;
  if (command.action === 'reconnect') return data.noDelivery === true && data.attention.some(item =>
    item.kind === 'disconnected' && item.mailboxId === command.mailboxId && item.createdAt === command.version);
  const row = activityEntry(data, { ...command, kind: 'send' });
  return stillCurrent(row, command);
}

export function recovered(data: AppData, command: RecoveryCommand) {
  if (command.action === 'reconnect') return data.noDelivery === true &&
    data.mailboxes.some(box => box.id === command.mailboxId && box.status === 'active');
  const row = activityEntry(data, { ...command, kind: 'send' });
  if (!row || row.version === command.version) return false;
  if (command.action === 'cancel') return row.status === 'cancelled';
  if (command.action === 'retry') return ['scheduled', 'sending', 'sent'].includes(row.status);
  return row.status === 'scheduled' && Date.parse(row.sendAt ?? '') === Date.parse(command.sendAt ?? '');
}
