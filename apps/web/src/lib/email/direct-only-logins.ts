/**
 * lib/email/direct-only-logins.ts — a per-mailbox opt-out from relay routing
 * and transport guessing.
 *
 * A customer can ask that their mailbox is only ever reached directly from our
 * own servers, over the exact TLS port they typed, and never from another IP.
 * The reason is the provider's login throttle: when it stops us, we should stop
 * too, not retry the same login from the relay or on a guessed port.
 *
 * `MAIL_DIRECT_ONLY_LOGINS` holds the SASL logins (normally email addresses),
 * comma or whitespace separated, compared lower-cased and trimmed. It names
 * customers, so it is a secret that lives in the environment, never in the
 * repo. It is read on every call (no caching), so changing it in Vercel needs
 * no code change. The edge function reads the same name with the same parsing.
 *
 * For a listed login: no relay of any kind (listed, learned, or the one-off
 * retry), no transport autodetect, and no rescue report to the relay learning.
 */

export const DIRECT_ONLY_LOGINS_ENV = 'MAIL_DIRECT_ONLY_LOGINS';

/** The parsed list, lower-cased and trimmed. Read fresh from `env` each call. */
export function directOnlyLogins(env: Record<string, string | undefined> = process.env): Set<string> {
  const out = new Set<string>();
  for (const part of String(env[DIRECT_ONLY_LOGINS_ENV] ?? '').split(/[\s,]+/)) {
    const login = part.trim().toLowerCase();
    if (login) out.add(login);
  }
  return out;
}

/** True when `login` is on the opt-out list. False for a missing login. */
export function directOnlyLogin(
  login: string | null | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  const target = String(login ?? '').trim().toLowerCase();
  if (!target) return false;
  return directOnlyLogins(env).has(target);
}
