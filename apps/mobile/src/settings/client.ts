import { AccountAccessLost } from '../auth/accountTransport.ts';
import { isAppData, type RecoveryCommand, type AppData, type ApprovalChange, type NotificationPreferences, type Policy } from './contract.ts';

type Request = <T>(path: string, options?: {
  method?: 'GET' | 'PATCH'; body?: unknown; signal?: AbortSignal;
}) => Promise<T>;

export function createSettingsClient(request: Request) {
  let user: string | undefined;
  let workspace: string | undefined;
  async function read(path: string, signal?: AbortSignal, body?: unknown): Promise<AppData> {
    const result = await request<unknown>(path, { signal, method: body ? 'PATCH' : 'GET', body });
    if (signal?.aborted || !isAppData(result)) throw new Error('Settings unavailable');
    if (user && user !== result.user.id) throw new AccountAccessLost();
    user = result.user.id;
    if (workspace && workspace !== result.workspaceId) {
      // Unmount the old workspace before accepting a fresh snapshot.
      workspace = undefined;
      throw new AccountAccessLost();
    }
    workspace = result.workspaceId;
    return result;
  }
  return {
    load: (signal?: AbortSignal) => read('/settings', signal),
    recover: (command: RecoveryCommand, signal?: AbortSignal) => read('/settings', signal, command),
    changeApproval: (change: ApprovalChange, signal?: AbortSignal) =>
      read('/settings/approval', signal, change),
    setPolicy: (mailboxId: string, policy: Policy, expectedPolicy: Policy, signal?: AbortSignal) =>
      read('/settings/policy', signal, { mailboxId, policy, expectedPolicy }),
    setNotifications: (mailboxId: string, preferences: NotificationPreferences, signal?: AbortSignal) =>
      read('/settings/notifications', signal, { mailboxId, preferences }),
  };
}
