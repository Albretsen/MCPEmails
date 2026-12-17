// Mac only. Never import from the application. No hosted project credentials,
// browser session, or service-role key are part of this transport.
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const origin = 'https://staging.mcpemails.com';
const account = 'mobile@fixture.invalid';
const fixturePath = join(homedir(), '.config/mcpemails-staging/mobile-fixture.json');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const lifetime = 15 * 60_000;

type Credentials = {
  email: string; password: string; anonKey: string; projectRef: string;
  userId: string; workspaceId: string; inboxIds: string[];
};
export type FixtureScope = Pick<Credentials, 'userId' | 'workspaceId' | 'inboxIds'> & { client: SupabaseClient };
export type FixtureSession = {
  scope: FixtureScope;
  expiresAt: number;
  current: () => Promise<boolean>;
  revoke: () => Promise<void>;
};

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Staging fixture unavailable');
}

function readFixture() {
  const file = openSync(fixturePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(file);
    requireValid(stat.isFile() && stat.uid === process.getuid?.() && !(stat.mode & 0o077) && stat.size <= 16384);
    return readFileSync(file, 'utf8');
  } finally { closeSync(file); }
}

function digest(raw: string) {
  return createHash('sha256').update(raw).digest('hex');
}

function claims(value: string) {
  const parts = value.split('.');
  requireValid(parts.length === 3);
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

function parse(raw: string): Credentials {
  const data: Credentials = JSON.parse(raw);
  requireValid(data.projectRef === 'eustaging' && data.email === account &&
    typeof data.password === 'string' && data.password.length >= 16 &&
    uuid.test(data.userId) && uuid.test(data.workspaceId) &&
    Array.isArray(data.inboxIds) && data.inboxIds.length > 0 &&
    data.inboxIds.every(id => typeof id === 'string' && uuid.test(id)) &&
    new Set(data.inboxIds).size === data.inboxIds.length);
  const key = claims(data.anonKey);
  requireValid(key.role === 'anon' && (!key.ref || key.ref === data.projectRef));
  return data;
}

export async function loginFixture(read = readFixture, transport: typeof fetch = fetch): Promise<FixtureSession> {
  const raw = read();
  const version = digest(raw);
  const { userId, workspaceId, inboxIds, password, anonKey } = parse(raw);
  const pinned: typeof fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requireValid(url.origin === origin && !url.username && !url.password &&
      (url.pathname.startsWith('/rest/v1/') || /^\/auth\/v1\/(token|user|logout)$/.test(url.pathname)
       || url.pathname === '/.well-known/eu-staging'));
    const response = await transport(url.href, {
      ...options, cache: 'no-store', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(12000),
    });
    requireValid(!response.redirected && response.url === url.href);
    return response;
  };
  const marker = await pinned(origin + '/.well-known/eu-staging');
  requireValid(marker.ok && (await marker.text()).trim() === 'eu-staging:staging.mcpemails.com');
  const result = await pinned(origin + '/auth/v1/token?grant_type=password', {
    method: 'POST', headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: account, password }),
  });
  requireValid(result.ok);
  const grant = await result.json();
  const token = grant.access_token;
  requireValid(typeof token === 'string');
  const headers = { apikey: anonKey, Authorization: 'Bearer ' + token };
  const revoke = async () => {
    await pinned(origin + '/auth/v1/logout?scope=local', { method: 'POST', headers }).catch(() => {});
  };
  try {
    const jwt = claims(token);
    requireValid(grant.user?.id === userId && grant.user.email === account &&
      jwt.sub === userId && jwt.role === 'authenticated' && !jwt.is_anonymous &&
      typeof jwt.session_id === 'string' && uuid.test(jwt.session_id) && Number.isFinite(jwt.exp));
    const expiresAt = Math.min(Date.now() + lifetime, jwt.exp * 1000 - 30000);
    const client = createClient(origin, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: pinned, headers },
    });
    const current = async () => {
      if (Date.now() >= expiresAt || digest(read()) !== version) return false;
      const identity = await pinned(origin + '/auth/v1/user', { headers });
      if (!identity.ok) return false;
      const user = await identity.json();
      if (user.id !== userId || user.email !== account || user.is_anonymous) return false;
      const sessions = await client.rpc('get_current_user_sessions');
      return !sessions.error && Array.isArray(sessions.data) &&
        sessions.data.some((row: { id: string }) => row.id === jwt.session_id);
    };
    requireValid(await current());
    const membership = await client.from('workspace_members')
      .select('workspace_id, role').eq('user_id', userId).eq('workspace_id', workspaceId).single();
    requireValid(!membership.error && membership.data?.role === 'owner' && membership.data.workspace_id === workspaceId);
    const workspace = await client.from('workspaces')
      .select('id, owner_id').eq('id', workspaceId).eq('owner_id', userId).is('deleted_at', null).single();
    requireValid(!workspace.error && workspace.data?.id === workspaceId && workspace.data.owner_id === userId);
    return { scope: { client, userId, workspaceId, inboxIds }, current, expiresAt, revoke };
  } catch (error) {
    await revoke();
    throw error;
  }
}
