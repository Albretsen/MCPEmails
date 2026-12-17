import { AccountAccessLost } from '../auth/accountTransport.ts';
import { AssistantScopeChanged, readAssistantSnapshot, type AssistantResult } from './assistantStatus.ts';

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
    if (signal.aborted) finish();
  });
}

// Only a fresh, authenticated status attributable to this browser handoff
// may close it. An existing key, a successful tool call or a URL cannot.
export async function verifyAssistantAttempt(
  auth: Parameters<typeof readAssistantSnapshot>[0],
  workspaceId: string,
  attempt: string,
  signal: AbortSignal,
  active: () => boolean | Promise<boolean>,
  until: number,
  wait = delay,
  confirmed?: (result: AssistantResult) => void,
) {
  if (!workspaceId || !/^[\w-]{43}$/.test(attempt)) return false;
  for (let i = 0; i < 64 && !signal.aborted && Date.now() < until; i++) {
    await wait(i < 15 ? 4000 : 5000, signal);
    // Autofill and SSO prompts can interrupt Safari without dismissing it.
    // Wait for a fresh foreground read instead of giving up on this attempt.
    if (signal.aborted || Date.now() >= until) return false;
    if (!await active()) continue;
    if (signal.aborted || Date.now() >= until) return false;
    const request = new AbortController();
    const cancel = () => request.abort();
    const timer = setTimeout(cancel, 10000);
    signal.addEventListener('abort', cancel);
    try {
      const result = await readAssistantSnapshot(auth, request.signal);
      if (result.workspaceId !== workspaceId || signal.aborted) return false;
      if (!result.milestone?.completed || result.connection?.attempt !== attempt || request.signal.aborted) continue;
      if (await active() && !signal.aborted && !request.signal.aborted && Date.now() < until) {
        confirmed?.(result);
        return true;
      }
    } catch (error) {
      if (error instanceof AssistantScopeChanged || error instanceof AccountAccessLost) return false;
      // A temporary failure leaves the browser open, including on timeout.
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  }
  return false;
}
