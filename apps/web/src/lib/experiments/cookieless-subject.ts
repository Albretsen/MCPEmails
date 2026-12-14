/**
 * The experiments subject id without a cookie (decided 2026-12-14: the site
 * stores nothing on a visitor's device for analytics or tests, so it needs no
 * consent banner).
 *
 * The id is an HMAC of the visitor's IP address and user agent, keyed with a
 * server secret and the current UTC date. Nothing is stored in the browser.
 * The raw IP and user agent are never kept: only the 32-hex digest is, and
 * without the secret it cannot be turned back into an IP. Because the date is
 * part of the input, the same browser gets a new id every UTC day, so ids
 * cannot follow a visitor across days.
 *
 * Pure Web Crypto, no Node or Supabase imports: the proxy runs this.
 */

const HEX = '0123456789abcdef';

/** The client IP as Vercel reports it: the first x-forwarded-for entry. */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  const real = headers.get('x-real-ip')?.trim();
  return real || null;
}

/** YYYY-MM-DD in UTC. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * 32 lowercase hex characters, or null when there is no secret (local dev,
 * CI, previews) or no IP. Null means "no subject": the visitor sees the
 * experiment's default variant and is not counted.
 */
export async function cookielessSubjectId(
  headers: Headers,
  secret: string | undefined,
  now: Date = new Date(),
): Promise<string | null> {
  if (!secret) return null;
  const ip = clientIp(headers);
  if (!ip) return null;
  const userAgent = headers.get('user-agent') ?? '';

  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = new Uint8Array(
    await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(`${utcDay(now)}\n${ip}\n${userAgent}`)),
  );
  let out = '';
  for (const byte of digest.subarray(0, 16)) out += HEX[byte >> 4] + HEX[byte & 15];
  return out;
}

/** Set-Cookie value that deletes the old mx_subject cookie from a browser. */
export function expireLegacySubjectCookie(name: string, isSecure: boolean): string {
  const parts = [`${name}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', 'SameSite=Lax'];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}
