import { AccountAccessLost } from '../auth/accountTransport.ts';
import { namedOnce } from '../files/server.ts';
import { groups, readResults, type BatchChange, type Results } from './batch.ts';
import { isAppData, type RecoveryCommand, type AppData, type ApprovalChange, type NotificationPreferences, type Policy } from './contract.ts';

type Request = <T>(path: string, options?: {
  method?: 'GET' | 'PATCH'; body?: unknown; signal?: AbortSignal; files?: readonly Uint8Array[];
}) => Promise<T>;

/** How long an edit may take. New files get 20 KB a second, or a slow connection would start all over again for ever. */
export const editTime = ({ draft }: ApprovalChange) =>
  (draft?.attachments ?? []).reduce((ms, file) => 'id' in file ? ms : ms + file.bytes.length / 20, 35_000);

/** Also for a transport that ignores the signal. */
export async function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const late = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('No answer'))));
  try { return await Promise.race([run(controller.signal), late]); } finally { clearTimeout(timer); }
}

export function createSettingsClient(request: Request) {
  let user: string | undefined;
  let workspace: string | undefined;
  async function read(path: string, signal?: AbortSignal, body?: unknown, { report, files }: {
    report?: (results: Results) => void; files?: readonly Uint8Array[];
  } = {}): Promise<AppData> {
    const answer = await request<unknown>(path, { signal, method: body ? 'PATCH' : 'GET', body, ...(files?.length ? { files } : {}) });
    if (signal?.aborted || !isAppData(answer)) throw new Error('Settings unavailable');
    const result = { ...answer, attention: answer.attention.map(namedOnce) };
    if (user && user !== result.user.id) throw new AccountAccessLost();
    user = result.user.id;
    if (workspace && workspace !== result.workspaceId) {
      // Unmount the old workspace before accepting a fresh snapshot.
      workspace = undefined;
      throw new AccountAccessLost();
    }
    workspace = result.workspaceId;
    if (!report) return result;
    const { results, ...data } = result as AppData & { results?: unknown };
    report(readResults(results));
    return data;
  }
  return {
    load: (signal?: AbortSignal) => read('/settings', signal),
    recover: (command: RecoveryCommand, signal?: AbortSignal) => read('/settings', signal, command),
    changeApproval(change: ApprovalChange, signal?: AbortSignal) {
      // What is in new files goes beside the change, which only says how large they are.
      const files: Uint8Array[] = [];
      const attachments = change.draft?.attachments?.map(file => {
        if ('id' in file) return file;
        const { bytes, ...named } = file;
        files.push(bytes);
        return { ...named, size: bytes.length };
      });
      return read('/settings/approval', signal, attachments ? { ...change, draft: { ...change.draft, attachments } } : change, { files });
    },
    // Reports each group as it lands, so a later lost answer can't hide an earlier one.
    async decideAll(change: BatchChange, report: (results: Results) => void, signal?: AbortSignal) {
      let data: AppData | undefined;
      for (const group of groups(change)) data = await read('/settings/approvals', signal, group, { report });
      if (!data) throw new Error('Nothing selected');
      return data;
    },
    setPolicy: (mailboxId: string, policy: Policy, expectedPolicy: Policy, signal?: AbortSignal) =>
      read('/settings/policy', signal, { mailboxId, policy, expectedPolicy }),
    setNotifications: (mailboxId: string, preferences: NotificationPreferences, signal?: AbortSignal) =>
      read('/settings/notifications', signal, { mailboxId, preferences }),
  };
}
