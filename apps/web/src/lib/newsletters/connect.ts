/**
 * The trip to a platform's sign-in page and back, and what follows a change of
 * access. The pending sign-in lives in one encrypted __Host- cookie for ten
 * minutes; encryption is passed in so this stays testable.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { CARD_LISTING_STALE } from '@/lib/mcp/card-listing';

export const SIGNIN_COOKIE = '__Host-newsletter-signin';
export const SIGNIN_SECONDS = 600;
export const signInCookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: SIGNIN_SECONDS } as const;

export interface PendingSignIn {
  platform: string;
  user: string;
  workspace: string;
  canSchedule: boolean;
  browserZone?: string;
  /** "Reconnect" on this account: the sign-in must open the same one. */
  renew?: string;
}

export const redirectUri = (appUrl: string, platform: string) => `${appUrl}/auth/newsletters/${platform}`;

/** An IANA zone name from the browser, or nothing. */
export function zoneName(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value || value.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value;
  } catch {
    return undefined;
  }
}

export function newSignIn(input: PendingSignIn, encrypt: (text: string) => string, now = Date.now()) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  return {
    state,
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    cookie: encrypt(JSON.stringify({ ...input, state, verifier, expires: now + SIGNIN_SECONDS * 1000 })),
  };
}

/** The pending sign-in, only when the cookie is whole, unexpired, for this platform and carries this state. */
export function readSignIn(
  cookie: string | undefined,
  { platform, state, decrypt, now = Date.now() }: { platform: string; state: string | null; decrypt: (text: string) => string; now?: number },
): (PendingSignIn & { verifier: string }) | null {
  if (!cookie || !state) return null;
  try {
    const pending = JSON.parse(decrypt(cookie));
    const expected = Buffer.from(String(pending.state));
    const given = Buffer.from(state);
    if (!(pending.expires > now) || pending.platform !== platform || !pending.verifier) return null;
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    return pending;
  } catch {
    return null;
  }
}

/**
 * The account belongs to the workspace, so every live key of the workspace may
 * now hold the wrong tool list (the predicate of invalidateGrantListings,
 * without the owner). Advisory: access is checked on every call.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function invalidateWorkspaceListings(db: { from(table: string): any }, workspaceId: string): Promise<void> {
  try {
    const { error } = await db.from('api_keys')
      .update({ card_build_notified: CARD_LISTING_STALE })
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .abortSignal(AbortSignal.timeout(1500));
    if (!error) return;
  } catch {
    // A network failure must not turn a saved change into a failed one.
  }
  console.warn('[mcp] Could not invalidate the tool list after a newsletter change');
}
