import { decisionForeground } from '../approval/foreground';
import { AccountAccessLost } from '../auth/accountTransport';
import type { useAuth } from '../auth/useAuth';
import { isId } from '../settings/contract';

// Ephemeral presentation hint only. Never infer a successful connection
// from a count change, a redirect or an already-active mailbox.
let receipt: { account: string; workspace: string; mailboxId: string; expires: number } | undefined;
export function recentInbox(account: string, workspace: string) {
  if (receipt?.account === account && receipt.workspace === workspace && receipt.expires > Date.now())
    return receipt.mailboxId;
}

export async function verifyInboxAttempt(auth: ReturnType<typeof useAuth>, workspaceId: string,
  signal: AbortSignal, until: number, attempt: string, once = false) {
  if (!auth.userId || !workspaceId || !/^[\w-]{43}$/.test(attempt)) return false;
  const active = () => decisionForeground(() => !signal.aborted && Date.now() < until).catch(() => false);
  const body = { workspaceId, attempt, action: 'verify' };
  receipt = undefined;
  let first = true;
  while (!signal.aborted && Date.now() < until) {
    if (!first) {
      if (Date.now() + 4000 >= until) return false;
      await new Promise(resolve => setTimeout(resolve, 4000));
    }
    first = false;
    if (signal.aborted || Date.now() >= until) return false;
    if (once) {
      // Let Android settle after switching activities. Never issue a
      // background request and do not poll a dismissed browser.
      while (!signal.aborted && Date.now() < until && !await active()) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (signal.aborted || Date.now() >= until) return false;
    } else if (!await active()) continue;
    const controller = new AbortController();
    const stop = () => controller.abort();
    const timeout = setTimeout(stop, 8000);
    signal.addEventListener('abort', stop);
    try {
      const result = await auth.request<{ user: { id: string }; workspaceId: string; attempt?: string; mailboxId?: string }>(
        '/mailbox', { signal: controller.signal, method: 'POST', body });
      if (result.user.id !== auth.userId || result.workspaceId !== workspaceId) return false;
      if (isId(result.mailboxId) && result.attempt === attempt && await active() && !signal.aborted &&
          !controller.signal.aborted && Date.now() < until) {
        receipt = { account: auth.userId, workspace: workspaceId, mailboxId: result.mailboxId, expires: Date.now() + 60000 };
        return true;
      }
    } catch (error) {
      if (error instanceof AccountAccessLost) return false;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', stop);
    }
    if (once) return false;
  }
  return false;
}
