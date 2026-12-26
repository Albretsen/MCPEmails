import { AccountAccessLost } from './accountTransport.ts';
import { AuthError, type Session } from './api.ts';
import { openFixture, type FixtureAccess, type Options } from './fixtureClient.ts';
import { createSession, type Saved } from './session.ts';

// Use the normal restore, foreground, expiry and logout state machine. No saved
// provider account is accessed. The helper's grant lives only in the transport.
export function developmentLogin(transport: typeof fetch, verify: () => Promise<boolean>, connectFixture = openFixture) {
  let grant: FixtureAccess | null = null;
  let saved: Saved | null = null;
  let generation = 0;
  async function connect(): Promise<Session> {
    const next = await connectFixture(transport, () => {});
    if (saved && saved.id !== next.userId) {
      next.signOut();
      throw new Error('Account changed');
    }
    grant?.signOut();
    grant = next;
    return { id: next.userId, email: 'mobile@fixture.invalid', expiresAt: next.expiresAt,
      access: String(++generation), refresh: 'development' };
  }
  const controller = createSession({
    async authenticate() { throw new AuthError('Sign in manually to change accounts.'); },
    refresh: connect,
    async revoke() { grant?.signOut(); grant = null; },
  }, {
    async load() { return saved; },
    async save(value) { saved = value; },
    async remove() { saved = null; grant?.signOut(); grant = null; },
    verify,
  }, undefined, connect);
  return {
    controller,
    publishApproval(userId: string, workspaceId: string, write: (token: string) => boolean) {
      // The synthetic session access field is a generation counter, never a JWT.
      return controller.publishApproval(userId, workspaceId, version =>
        version === String(generation) && grant?.userId === userId &&
        grant.publishApproval?.(workspaceId, write) === true);
    },
    async request<T>(path: string, options?: Options) {
      return controller.account(async (id, version) => {
        const active = grant;
        if (!active || id !== active.userId || version !== String(generation)) throw new Error('Session changed');
        try {
          return await active.request<T>(path, options);
        } catch (error) {
          // Never replay a write after a lost response. A new read reconciles it.
          if (active === grant && !options?.signal?.aborted) {
            if (error instanceof AccountAccessLost) void controller.signOut();
            else if ((error as { status?: number }).status === 401) void controller.retry();
          }
          throw error;
        }
      }, options?.decidedBy);
    },
  };
}
