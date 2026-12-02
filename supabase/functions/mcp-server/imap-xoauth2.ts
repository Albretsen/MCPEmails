/**
 * imap-xoauth2.ts — the SASL XOAUTH2 credential for IMAP sessions that sign in
 * with an OAuth access token instead of a password (Zoho Mail sign-in).
 *
 * Every IMAP path in index.ts hands `ImapClient.connect` one string, the
 * decrypted secret, as `password`. Threading a second credential kind through
 * the ~30 call sites (and client-api's session pool, which keys on that same
 * string) would touch every one of them. Instead the access token travels in
 * the same slot, wrapped in a prefix no password can carry: SASL PLAIN uses NUL
 * as its field separator (RFC 4616), so a password containing NUL could never
 * have logged in anywhere. `ImapClient.login` unwraps it and runs
 * `AUTHENTICATE XOAUTH2` instead of choosing a password mechanism.
 *
 * Deliberately NOT in imap-auth.ts: that file has a byte-identical copy in
 * apps/web, enforced by a test, and the web app already has its own XOAUTH2.
 *
 * No function here does I/O, logs, or keeps state.
 */

const XOAUTH2_PREFIX = "\u0000xoauth2\u0000";

/** Wrap an access token so it can ride in `ImapConnectConfig.password`. */
export function xoauth2Credential(accessToken: string): string {
  return `${XOAUTH2_PREFIX}${accessToken}`;
}

/** The access token inside a wrapped credential, or null for a password. */
export function xoauth2AccessToken(credential: string | null | undefined): string | null {
  if (typeof credential !== "string" || !credential.startsWith(XOAUTH2_PREFIX)) return null;
  const token = credential.slice(XOAUTH2_PREFIX.length);
  return token.length > 0 ? token : null;
}

/**
 * The SASL XOAUTH2 initial response: base64 of
 * `user=<user>^Aauth=Bearer <token>^A^A`, as UTF-8 octets. Same format Google,
 * Microsoft and Zoho document
 * (https://www.zoho.com/mail/help/sasl-xoauth2-smtp-imap-pop-protocol-exchange.html).
 */
export function saslXoauth2Token(username: string, accessToken: string): string {
  const bytes = new TextEncoder().encode(`user=${username}\x01auth=Bearer ${accessToken}\x01\x01`);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}
