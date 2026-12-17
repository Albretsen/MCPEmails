import { hosted } from './accountTransport.ts';
import { isId, isRecord } from '../settings/contract.ts';
import type { FixtureAccess, Options } from './fixtureClient.ts';

const origin = 'https://staging.mcpemails.com';
const unavailable = () => new Error('Account unavailable');
export type Pairing = { userId: string; workspaceId: string; inboxIds: string[]; anonKey: string; refresh: string };

export function pairing(raw: string): Pairing {
  const data = JSON.parse(raw);
  if (!isRecord(data) || Object.keys(data).length !== 5 || !isId(data.userId) || !isId(data.workspaceId) ||
      !Array.isArray(data.inboxIds) || !data.inboxIds.length || !data.inboxIds.every(isId) ||
      typeof data.anonKey !== 'string' || !data.anonKey || typeof data.refresh !== 'string' || !data.refresh) throw unavailable();
  return data as Pairing;
}

// Only the private refresh grant is rotated. The phone never knows the fixture password.
export async function deviceGrant(transport: typeof fetch, pair: Pairing, save: (value: Pairing) => Promise<void>,
  ended: () => void): Promise<FixtureAccess> {
  async function pinned(url: string, options: RequestInit = {}) {
    if (!url.startsWith(origin + '/')) throw unavailable();
    const response = await transport(url, { ...options, redirect: 'error', credentials: 'omit', cache: 'no-store' });
    if (response.redirected || response.url !== url) throw unavailable();
    return response;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const marker = await pinned(origin + '/.well-known/eu-staging', { signal: controller.signal });
    if (!marker.ok || (await marker.text()).trim() !== 'eu-staging:staging.mcpemails.com') throw unavailable();
    const result = await pinned(origin + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', headers: { apikey: pair.anonKey, 'Content-Type': 'application/json' },
      signal: controller.signal, body: JSON.stringify({ refresh_token: pair.refresh }),
    });
    if (!result.ok) throw unavailable();
    const grant = await result.json();
    const expiresAt = Date.now() + (grant.expires_in - 45) * 1000;
    if (grant.user?.id !== pair.userId || grant.user?.email !== 'mobile@fixture.invalid' ||
        grant.user?.app_metadata?.fixture !== 'mobile-v1' || grant.user?.is_anonymous ||
        !Number.isFinite(expiresAt) || expiresAt <= Date.now() || typeof grant.access_token !== 'string' ||
        !grant.access_token || typeof grant.refresh_token !== 'string' || !grant.refresh_token) throw unavailable();
    await save({ ...pair, refresh: grant.refresh_token });
    let token = grant.access_token;
    function signOut() { token = ''; ended(); }
    return {
      userId: pair.userId, expiresAt, signOut,
      publishApproval(workspaceId, write) {
        return !!token && workspaceId === pair.workspaceId && Date.now() < expiresAt && write(token);
      },
      async request<T>(path: string, options?: Options): Promise<T> {
        const current = () => !!token && Date.now() < expiresAt && !options?.signal?.aborted;
        if (!current()) throw unavailable();
        if (options?.method === 'PATCH' && !options.body) throw unavailable();
        const result = await hosted<T>(transport, pair.userId, token, current, path, options);
        if (path.startsWith('/settings') && path !== '/settings/attachment' &&
            (!isRecord(result) || result.workspaceId !== pair.workspaceId || result.noDelivery !== true))
          throw unavailable();
        return result;
      },
    };
  } finally { clearTimeout(timer); }
}
