import { consumeEvents } from './events.ts';
import { AuthError, type Session } from './api.ts';
import { openFixture, paths, type FixtureAccess, type Options } from './fixtureClient.ts';
import { createSession, type Saved } from './session.ts';

const base = 'https://staging.mcpemails.com/api/mobile';

function verified(response: Response, url: string, status: number) {
  return response.status === status && !response.redirected && response.url === url &&
    response.headers.get('x-mcpemails-mobile') === 'settings-v1' &&
    response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === 'application/json';
}

const secure = { credentials: 'omit', redirect: 'error', cache: 'no-store' } as const;
export async function deployed(transport: typeof fetch, signal?: AbortSignal) {
  const url = base + '/settings';
  const response = await transport(url, { ...secure, signal });
  return !signal?.aborted && verified(response, url, 401);
}

const confirmed = new WeakMap<typeof fetch, number>();

export class AccountAccessLost extends Error {
  readonly status?: number;
  constructor(status?: number) {
    super(status === 401 ? 'Session expired' : 'Account changed');
    this.status = status;
  }
}

export async function hosted<T>(transport: typeof fetch, id: string, token: string, current: () => boolean,
  path: string, options?: Options, onAccessLost?: () => void): Promise<T> {
  const method = options?.method ?? 'GET';
  const signal = options?.signal;
  const valid = () => current() && !signal?.aborted;
  const devices = path === '/devices' && (method === 'POST' || method === 'DELETE');
  const recovery = method === 'PATCH' && path === '/settings';
  const attachment = method === 'POST' && path === '/settings/attachment';
  const stream = method === 'GET' && path === '/events' && !!options?.onEvent;
  if (!id || !token || !(devices || recovery || attachment || stream || paths.has(method + ' ' + path)) || !valid())
    throw new Error('Account unavailable');
  if ((confirmed.get(transport) ?? 0) <= Date.now()) {
    if (!await deployed(transport, signal) || !valid()) throw new Error('Account unavailable');
    confirmed.set(transport, Date.now() + 30000);
  }
  const url = base + path;
  const response = await transport(url, {
    ...secure, signal, method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: method !== 'GET' ? JSON.stringify(options?.body) : undefined,
  });
  if (stream && options?.onEvent && valid() && response.ok && response.url === url &&
      !response.redirected && response.headers.get('x-mcpemails-mobile') === 'settings-v1' &&
      response.headers.get('content-type')?.split(';')[0] === 'text/event-stream' && response.body) {
    await consumeEvents(response.body, valid, options.onEvent);
    return undefined as T;
  }
  // A forbidden mutation concerns one operation. Only an account-wide denial
  // or expired bearer invalidates the displayed account.
  if (valid() && (response.status === 401 || (method === 'GET' && response.status === 403)) &&
      verified(response, url, response.status)) {
    onAccessLost?.();
    throw new AccountAccessLost(response.status);
  }
  if (!valid() || !verified(response, url, 200)) throw new Error('Request failed');
  const data = await response.json();
  if (!valid()) throw new Error('Account changed');
  if (!attachment && data?.user?.id !== id) {
    onAccessLost?.();
    throw new AccountAccessLost();
  }
  return data as T;
}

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
      });
    },
  };
}
