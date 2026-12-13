import crypto from 'node:crypto';
import { base64urlEncode, sha256hex } from '@/lib/oauth/crypto';

/**
 * Confidential OAuth clients: an admin-registered client_id with a secret.
 *
 * Slack, the Microsoft 365 Agent Store and Copilot Studio are configured with
 * a client ID and secret made ahead of time, not through DCR or CIMD. Such a
 * client is a row in oauth_clients with client_type 'confidential' and one or
 * more live rows in oauth_client_secrets (the hash only; the secret is shown
 * once, when it is made).
 *
 * At the token endpoint a confidential client MUST authenticate, with
 * client_secret_basic or client_secret_post (RFC 6749 §2.3.1), and PKCE is
 * optional for it. A public client is unchanged: no secret is read, and PKCE
 * S256 is required.
 */

export const CONFIDENTIAL_CLIENT_ID_PREFIX = 'mcpc_';
export const CLIENT_SECRET_PREFIX = 'mcps_';

/** A new client_id for a confidential client: `mcpc_` + 16 random bytes. */
export function generateConfidentialClientId(): string {
  return `${CONFIDENTIAL_CLIENT_ID_PREFIX}${base64urlEncode(crypto.randomBytes(16))}`;
}

/** A new client secret: `mcps_` + 32 random bytes, base64url. */
export function generateClientSecret(): { secret: string; hash: string; prefix: string } {
  const secret = `${CLIENT_SECRET_PREFIX}${base64urlEncode(crypto.randomBytes(32))}`;
  return { secret, hash: hashClientSecret(secret), prefix: secret.slice(0, CLIENT_SECRET_PREFIX.length + 6) };
}

export function hashClientSecret(secret: string): string {
  return sha256hex(secret);
}

/** Constant-time check of a presented secret against stored hashes. */
export function secretMatchesAny(presented: string, storedHashes: readonly string[]): boolean {
  if (!presented) return false;
  const presentedHash = Buffer.from(hashClientSecret(presented), 'hex');
  let matched = false;
  for (const stored of storedHashes) {
    const storedBuf = Buffer.from(stored, 'hex');
    if (storedBuf.length === presentedHash.length && crypto.timingSafeEqual(storedBuf, presentedHash)) {
      matched = true;
    }
  }
  return matched;
}

export type PresentedSecret =
  | { kind: 'none' }
  | { kind: 'ok'; secret: string; method: 'client_secret_basic' | 'client_secret_post' }
  | { kind: 'invalid'; description: string };

/**
 * The secret a token request presents, from the Basic header or the body.
 * RFC 6749 §2.3: a client MUST NOT use more than one method in a request.
 */
export function presentedSecret(basicSecret: string | null, bodySecret: string | undefined): PresentedSecret {
  const fromBody = bodySecret ?? '';
  const fromBasic = basicSecret ?? '';
  if (fromBasic && fromBody) {
    return { kind: 'invalid', description: 'Use one client authentication method, not both.' };
  }
  if (fromBasic) return { kind: 'ok', secret: fromBasic, method: 'client_secret_basic' };
  if (fromBody) return { kind: 'ok', secret: fromBody, method: 'client_secret_post' };
  return { kind: 'none' };
}

/** Redirect URIs an admin may register for a confidential client: https only. */
export function validateConfidentialRedirectUris(input: unknown): { ok: true; uris: string[] } | { ok: false; error: string } {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\s,]+/) : [];
  const uris = [...new Set(raw.filter((u): u is string => typeof u === 'string').map((u) => u.trim()).filter(Boolean))];
  if (uris.length === 0) return { ok: false, error: 'At least one redirect URI is required.' };
  if (uris.length > 10) return { ok: false, error: 'At most 10 redirect URIs.' };
  for (const uri of uris) {
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      return { ok: false, error: `Not a URL: ${uri}` };
    }
    if (url.protocol !== 'https:') return { ok: false, error: `Redirect URIs must use https: ${uri}` };
    if (url.hash) return { ok: false, error: `Redirect URIs cannot have a fragment: ${uri}` };
    if (url.username || url.password) return { ok: false, error: `Redirect URIs cannot carry credentials: ${uri}` };
  }
  return { ok: true, uris };
}
