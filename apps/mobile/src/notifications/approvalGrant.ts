import type { Access } from '../auth/Account';
import type { createSession } from '../auth/session';

type Request = Access['request'];
type Session = Pick<ReturnType<typeof createSession>, 'subscribe' | 'snapshot' | 'publishApproval'>;
type Publisher = Session['publishApproval'];
export type GrantStore = {
  saveApprovalGrant?(userId: string, workspaceId: string, token: string): boolean;
  clearApprovalGrant?(): boolean;
};

// Keep the token in the active session. Only the current, successfully registered
// workspace can ask that session to write directly into the extension keychain.
export function approvalGrants(native: GrantStore | null, foreground: () => boolean) {
  let source: { session: Session; request: Request; publish: Publisher } | undefined;
  let registration: { userId: string; workspaceId: string; request: Request } | undefined;
  function clear() {
    try { native?.clearApprovalGrant?.(); } catch { /* Never interrupt logout. */ }
  }
  function sync() {
    if (!native?.saveApprovalGrant) return;
    const state = source?.session.snapshot();
    if (!source || !registration || source.request !== registration.request ||
        state?.status !== 'signedIn' || state.lockEnabled || state.verifyDecisions || state.userId !== registration.userId) return clear();
    // The extension still needs the last valid grant while the app is backgrounded.
    if (!foreground()) return;
    try {
      const { userId, workspaceId } = registration;
      if (source.publish(userId, workspaceId, token => native.saveApprovalGrant!(userId, workspaceId, token))) return;
    } catch { /* If the keychain is unavailable, keep ordinary Review usable. */ }
    clear();
  }
  function revoke() {
    registration = undefined;
    clear();
  }
  return {
    bind(session: Session, request: Request, publish: Publisher) {
      const current = { session, request, publish };
      source = current;
      const unsubscribe = session.subscribe(sync);
      sync();
      return () => {
        unsubscribe();
        if (source !== current) return;
        source = undefined;
        clear();
      };
    },
    registered(request: Request, userId: string, workspaceId: string) {
      registration = { request, userId, workspaceId };
      sync();
    },
    revoke,
  };
}
