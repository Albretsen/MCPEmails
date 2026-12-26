import { permitted, stillCurrent } from '../activity/timeline.ts';
import type { ActivityCommand, ActivityEntry, AppData, RecoveryCommand } from './contract.ts';

export type ActivityKey = Pick<ActivityEntry, 'id' | 'mailboxId' | 'kind' | 'createdAt'>;

export function activityEntry(data: AppData, key: ActivityKey) {
  return data.activity?.find(row => row.kind === key.kind && row.id === key.id &&
    row.mailboxId === key.mailboxId && row.createdAt === key.createdAt);
}

/** What can be done to it here and now: what the app suggests first, what gets rid of it last. */
export function offers(data: AppData, entry: ActivityEntry): ActivityCommand['action'][] {
  // Only a connected inbox can put a request up again.
  const connected = data.mailboxes.some(box => box.id === entry.mailboxId && box.status === 'active');
  return data.canWrite ? (['renew', 'retry', 'reschedule', 'cancel'] as const).filter(action =>
    permitted(entry, action) && (action !== 'renew' || connected)) : [];
}

/** The request that waits in Attention for this email, since the one before it expired. */
export const waitingFor = (data: AppData, { renewedAs, mailboxId }: ActivityEntry) =>
  renewedAs ? data.attention.find(item => item.kind === 'approval' && item.id === renewedAs && item.mailboxId === mailboxId) : undefined;

const kind = (command: ActivityCommand) => command.action === 'renew' ? 'approval' : 'send';

export function canRecover(data: AppData, command: RecoveryCommand) {
  if (!data.canWrite) return false;
  if (command.action === 'reconnect') return data.noDelivery === true && data.attention.some(item =>
    item.kind === 'disconnected' && item.mailboxId === command.mailboxId && item.createdAt === command.version);
  const row = activityEntry(data, { ...command, kind: kind(command) });
  return stillCurrent(row, command);
}

// A foreground check may span a settings refresh, permission change or account switch.
export function canFinishRecovery(before: AppData, latest: AppData, command: ActivityCommand) {
  return before.workspaceId === latest.workspaceId && before.user.id === latest.user.id &&
    before.noDelivery === latest.noDelivery && canRecover(latest, command);
}

export function recovered(data: AppData, command: RecoveryCommand) {
  if (command.action === 'reconnect') return data.noDelivery === true &&
    data.mailboxes.some(box => box.id === command.mailboxId && box.status === 'active');
  const row = activityEntry(data, { ...command, kind: kind(command) });
  // The expired request itself does not have to change, only what replaced it.
  if (command.action === 'renew') return !!row?.renewedAs;
  if (!row || row.version === command.version) return false;
  if (command.action === 'cancel') return row.status === 'cancelled';
  if (command.action === 'retry') return ['scheduled', 'sending', 'sent'].includes(row.status);
  return row.status === 'scheduled' && Date.parse(row.sendAt ?? '') === Date.parse(command.sendAt ?? '');
}

/** Tells the server what a person decided a moment ago, when they may be on another page by now. Every command names the
 * version it was made for, so asking again can never do it twice. False: the account says it didn't happen. Undefined:
 * nobody answered, and somebody is waiting to hear how it went. */
export async function deliver(command: ActivityCommand, { recover, reload, latest }: {
  recover: (command: ActivityCommand) => Promise<boolean>; reload: () => Promise<boolean>; latest: () => AppData | undefined;
}, pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); }), now = Date.now): Promise<boolean | undefined> {
  let refused = 0;
  const since = now();
  for (let tries = 0; tries < 5 && now() - since < 20_000; tries++) {
    if (await recover(command)) return true;
    // No answer is not a no, and only one change goes out at a time. What the account shows now decides.
    const read = await reload();
    const data = latest();
    if (data && recovered(data, command)) return true;
    if (!read) await pause(1500);
    // The connection works, and it still didn't happen.
    else if (!data || !canRecover(data, command) || ++refused > 1) return false;
  }
}
