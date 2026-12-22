// No OAuth authority here. The opaque receipt helps the app dismiss the
// browser only after this particular attempt exchanges a code successfully.
// Cache misses and errors leave the browser open for manual dismissal.
import { hkdfSync } from 'node:crypto';
import { getCache } from '@vercel/functions';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { managedMobileReady } from '@/lib/mobile/deployment';
import { identifyStepUpLimitedClient } from '@/lib/oauth/consent-presets';

const lifetime = 300_000;
// Mailbox tasks keep their browser session longer. See the handoff route.
const markerLifetime = 30 * 60_000;
const valid = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{43}$/.test(s);
export const markerCookie = '__Host-mcpe-assistant';
type Marker = { user: string; workspace: string; session: string; source: string; attempt: string; expires: number; web: boolean; safari: boolean };
type Receipt = { attempt: string; client: string; expires: number; session: string };
export function sealMarker(marker: Marker) {
  return encryptToken(JSON.stringify({ ...marker, purpose: 'setup-assistant-v1' }));
}
export function readMarker(raw?: string): Marker | undefined {
  if (!managedMobileReady() || !raw) return;
  try {
    const value = JSON.parse(decryptToken(raw));
    if (value.purpose === 'setup-assistant-v1' && Number.isSafeInteger(value.expires) &&
        value.expires > Date.now() && value.expires <= Date.now() + markerLifetime &&
        valid(value.attempt) && value.user && value.workspace && value.session) return value;
  } catch { /* Ignore expired and malformed markers. */ }
}

function key(...parts: string[]) {
  // Derive a stable pseudonym from the deployment secret and row IDs.
  // No password, OAuth code or API key material is stored in the cache.
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw Error('Missing receipt secret');
  return Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'hex'), 'mobile-attempt-v1',
    JSON.stringify(parts), 32)).toString('base64url');
}
export const connectionId = (user: string, workspace: string, id: string) => key('connection', user, workspace, id);
async function cached(id: string, receipt?: Receipt): Promise<Receipt | undefined> {
  if (!managedMobileReady()) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const cache = getCache({ namespace: 'mobile-attempt-v1', keyHashFunction: id => id });
    const task = receipt ? cache.set(id, receipt, { ttl: lifetime / 1000, name: 'Assistant setup' }) : cache.get(id);
    const row = await Promise.race([task, new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), 300);
    })]) as Receipt | undefined;
    if (row && valid(row.attempt) && valid(row.session) && ['claude', 'chatgpt'].includes(row.client) &&
        row.expires > Date.now() && row.expires <= Date.now() + lifetime) return row;
  } catch { /* Never affect token issuance. */ }
  finally { clearTimeout(timer); }
}

// Invoked only after explicit approval and validation of the registered callback.
export async function approvedAttempt(raw: string | undefined, user: string, workspace: string, codeHash: string,
  redirect: string, scoped: boolean, browserSession: () => Promise<string | undefined>) {
  const marker = readMarker(raw);
  if (!marker || marker.user !== user || marker.workspace !== workspace || marker.web === scoped) return;
  const client = /^https:\/\/claude\.(ai|com)\/api\/mcp\/(?:auth_callback|oauth\/callback)$/.test(redirect)
    ? 'claude' : identifyStepUpLimitedClient({ clientId: null, redirectUri: redirect });
  if (!client || !['claude', 'chatgpt'].includes(client)) return;
  if (await browserSession() !== marker.source) return;
  await cached(key('approval', user, workspace, codeHash), {
    attempt: marker.attempt, expires: marker.expires, client, session: key('session', marker.session),
  });
}

export async function redeemedAttempt(user: string, workspace: string, codeHash: string, id: string) {
  const receipt = await cached(key('approval', user, workspace, codeHash));
  if (receipt) await cached(key('redemption', user, workspace, id), receipt);
}
export async function connectionAttempt(user: string, workspace: string, id: string, session: string) {
  const row = await cached(key('redemption', user, workspace, id));
  return row?.session === key('session', session) ? row : undefined;
}
