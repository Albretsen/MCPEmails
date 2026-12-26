import { paths } from './accountTransport.ts';

// No credentials or hosted tokens in the app. This capability is only valid
// for the Mac helper's fixed, synthetic fixture and these exact operations.
const loopback = 'http://127.0.0.1:55473';

// Simulators and adb reverse load Metro via loopback. A LAN or bundled
// physical-device build should never try to reach a helper on the phone.
export function loopbackBundle(script: unknown) {
  return typeof script === 'string' && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(script);
}

export function canUseFixture(development: boolean, environment: string | undefined, platform: string) {
  return development && environment === 'staging' && (platform === 'ios' || platform === 'android');
}

export type Options = { method?: 'GET' | 'PATCH' | 'POST' | 'DELETE'; body?: unknown; signal?: AbortSignal; workspaceId?: string; onEvent?: (event: 'ready' | 'changed' | 'alive') => void;
  /** This person did it while the app was open. It may be told a moment after the app was left. See `account` in session.ts. */
  decidedBy?: string;
  /** What is in the new files that `body` names, in the same order. They go as they are (packed.ts). */
  files?: readonly Uint8Array[];
  /** Takes a file as it is, piece by piece. The request then answers nothing. `total`: how long it will be, when the server says so. */
  onBytes?: (piece: Uint8Array, total: number | null) => void };
export type FixtureAccess = {
  publishApproval?(workspaceId: string, write: (token: string) => boolean): boolean;
  request<T>(path: string, options?: Options): Promise<T>;
  signOut(): void;
  userId: string;
  expiresAt: number;
};

class FixtureError extends Error {
  status: number;
  constructor(status = 503) {
    super('Staging test account unavailable.');
    this.status = status;
  }
}

async function call(transport: typeof fetch, path: string, method: string, capability?: string, options?: Options) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, method === 'PATCH' ? 35000 : 18000);
  options?.signal?.addEventListener('abort', abort);
  try {
    if (options?.signal?.aborted) throw new FixtureError();
    const response = await transport(loopback + path, {
      method, credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: {
        'X-MCPEmails-Fixture': 'v1',
        ...(capability ? { Authorization: 'Bearer ' + capability } : {}),
        ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options?.body ? JSON.stringify(options.body) : undefined,
    });
    if (response.url !== loopback + path || response.redirected ||
        response.headers.get('x-mcpemails-fixture') !== 'v1' ||
        response.headers.get('content-type') !== 'application/json') throw new FixtureError();
    if (response.status !== 200) throw new FixtureError(response.status);
    return await response.json();
  } catch (error) {
    // Never display a platform error containing request headers or body.
    throw error instanceof FixtureError ? error : new FixtureError();
  } finally {
    clearTimeout(timeout);
    options?.signal?.removeEventListener('abort', abort);
  }
}

export async function openFixture(transport: typeof fetch, ended: () => void): Promise<FixtureAccess> {
  if (typeof __DEV__ !== 'undefined' && (!__DEV__ || process.env.EXPO_PUBLIC_AUTH_ENV !== 'staging')) throw new FixtureError();
  const auth = await call(transport, '/session', 'POST', undefined, { body: {} });
  if (typeof auth?.userId !== 'string' || !/^[a-f0-9-]{36}$/.test(auth.userId) ||
      typeof auth?.capability !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(auth.capability) ||
      !Number.isSafeInteger(auth.expiresAt) || auth.expiresAt <= Date.now()) throw new FixtureError();
  let capability: string | undefined = auth.capability;
  const expiresAt: number = auth.expiresAt;
  function signOut() {
    if (!capability) return;
    const previous = capability;
    capability = undefined;
    ended();
    void call(transport, '/session', 'DELETE', previous).catch(() => {});
  }
  return {
    signOut, expiresAt, userId: auth.userId,
    async request<T>(path: string, options?: Options): Promise<T> {
      const method = options?.method ?? 'GET';
      if (method === 'POST' || !paths.has(method + ' ' + path)) throw new FixtureError(400);
      if (!capability || Date.now() >= expiresAt) {
        signOut();
        throw new FixtureError(401);
      }
      try {
        const result = await call(transport, path, method, capability, options);
        if (!capability || options?.signal?.aborted) throw new FixtureError();
        return result as T;
      } catch (error) {
        if (error instanceof FixtureError && error.status === 401) signOut();
        throw error;
      }
    },
  };
}
