/**
 * Pure decision helpers for "Sign in with Zoho" (Zoho Mail OAuth).
 *
 * Design, verified 2026-12-02:
 *
 *  - Reading and organising mail stays IMAP, signed in with SASL XOAUTH2.
 *    Zoho's IMAP servers advertise AUTH=XOAUTH2 in every data center, and
 *    Zoho documents the IMAP protocol scope ZOHOMAIL.PROTOCOL.IMAP
 *    (https://www.zoho.com/mail/help/sasl-xoauth2-smtp-imap-pop-protocol-exchange.html).
 *    So the whole existing IMAP path serves these inboxes unchanged.
 *  - Sending cannot be SMTP: smtp.zoho.<tld> and smtppro.zoho.<tld> advertise
 *    only AUTH LOGIN PLAIN and refuse AUTH XOAUTH2 ("501 5.5.4 Could not do
 *    Unknown Authentication"). The MCP server sends through the Zoho Mail REST
 *    API instead (ZohoMail.messages.CREATE), see
 *    supabase/functions/mcp-server/zoho-oauth.ts.
 *  - The account lookup (address, accountId, whether IMAP is on) is the REST
 *    API's GET /api/accounts (ZohoMail.accounts.READ).
 *  - Zoho is multi data center. Every user signs in at accounts.zoho.com; the
 *    callback names their data center in `location` and `accounts-server`, and
 *    the code must be redeemed THERE
 *    (https://www.zoho.com/accounts/protocol/oauth/multi-dc.html). The value
 *    arrives on a URL anyone can craft, so it is only ever used through the
 *    allow-list below: a forged accounts-server must never receive our client
 *    secret.
 *  - The data center is not stored on its own. It is read back from the IMAP
 *    host the inbox is saved with, which comes from the same table.
 *
 * A DELIBERATE COPY of the data-center table lives in
 * supabase/functions/mcp-server/zoho-oauth.ts (the edge function bundles only
 * what lives under supabase/functions); zoho-oauth.test.ts there pins the two.
 */

/**
 * Scopes requested at sign-in. Zoho separates scopes with commas.
 *
 *  - ZOHOMAIL.PROTOCOL.IMAP:    sign in to IMAP with the access token (XOAUTH2).
 *  - ZohoMail.messages.CREATE:  send mail and upload its attachments (REST).
 *  - ZohoMail.accounts.READ:    the mailbox address, accountId and IMAP switch.
 */
export const ZOHO_SCOPES = [
  'ZOHOMAIL.PROTOCOL.IMAP',
  'ZohoMail.messages.CREATE',
  'ZohoMail.accounts.READ',
] as const;

export interface ZohoDataCenter {
  /** Zoho's `location` code on the OAuth callback. */
  location: string;
  /** Accounts server: authorize, token, refresh. */
  accounts: string;
  /** Zoho Mail REST API base. */
  mailApi: string;
  imapHost: string;
  imapProHost: string;
  smtpHost: string;
  smtpProHost: string;
}

function dc(location: string, tld: string, zone = 'zoho'): ZohoDataCenter {
  return {
    location,
    accounts: `https://accounts.${zone}.${tld}`,
    mailApi: `https://mail.${zone}.${tld}`,
    imapHost: `imap.${zone}.${tld}`,
    imapProHost: `imappro.${zone}.${tld}`,
    smtpHost: `smtp.${zone}.${tld}`,
    smtpProHost: `smtppro.${zone}.${tld}`,
  };
}

/** Every Zoho data center (multi-dc.html, 2026-12-02). Every host resolves. */
export const ZOHO_DATA_CENTERS: readonly ZohoDataCenter[] = [
  dc('us', 'com'),
  dc('eu', 'eu'),
  dc('in', 'in'),
  dc('au', 'com.au'),
  dc('jp', 'jp'),
  dc('ca', 'ca', 'zohocloud'),
  dc('sa', 'sa'),
  dc('uk', 'uk'),
];

/** Where every sign-in starts. Zoho routes the person to their own data center. */
export const ZOHO_AUTHORIZE_ENDPOINT = 'https://accounts.zoho.com/oauth/v2/auth';

/**
 * The data center named by the callback, or null when it is not one we know.
 *
 * `accounts-server` wins when present; it must be exactly one of the known
 * accounts servers (scheme, host, nothing else). `location` alone is accepted
 * as a fallback. With neither, the sign-in happened at the US data center,
 * which is where it started.
 */
export function zohoDataCenterFromCallback(
  accountsServer: string | null,
  location: string | null,
): ZohoDataCenter | null {
  if (accountsServer) {
    let origin: string;
    try {
      const url = new URL(accountsServer);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      if (url.pathname !== '/' && url.pathname !== '') return null;
      origin = url.origin.toLowerCase();
    } catch {
      return null;
    }
    return ZOHO_DATA_CENTERS.find((d) => d.accounts === origin) ?? null;
  }
  if (location) {
    return ZOHO_DATA_CENTERS.find((d) => d.location === location.trim().toLowerCase()) ?? null;
  }
  return ZOHO_DATA_CENTERS[0];
}

/** The data center whose IMAP host this is, or null for any other host. */
export function zohoDataCenterForImapHost(host: string | null | undefined): ZohoDataCenter | null {
  const h = (host ?? '').trim().toLowerCase();
  if (!h) return null;
  return ZOHO_DATA_CENTERS.find((d) => d.imapHost === h || d.imapProHost === h) ?? null;
}

/**
 * Personal Zoho mailboxes (@zohomail.com, @zoho.com, regional variants) live
 * on imap.zoho.<tld>; organization (custom-domain) mailboxes on
 * imappro.zoho.<tld>. Same split the app-password form makes (zohoHosts in
 * imap-presets.ts).
 */
export function isPersonalZohoAddress(email: string): boolean {
  const domain = email.split('@').pop()?.toLowerCase() ?? '';
  return /^(zoho|zohomail)\.(com|eu|in|com\.au|jp|sa|uk)$/.test(domain) || /^zohomail(cloud)?\.ca$/.test(domain);
}

export function zohoHostsFor(dataCenter: ZohoDataCenter, email: string): { imapHost: string; smtpHost: string } {
  return isPersonalZohoAddress(email)
    ? { imapHost: dataCenter.imapHost, smtpHost: dataCenter.smtpHost }
    : { imapHost: dataCenter.imapProHost, smtpHost: dataCenter.smtpProHost };
}

/** The authorization URL. Offline access and forced consent: both are needed for a refresh token every time. */
export function zohoAuthorizeUrl(input: { clientId: string; redirectUri: string; state: string }): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    scope: ZOHO_SCOPES.join(','),
    redirect_uri: input.redirectUri,
    state: input.state,
    access_type: 'offline',
    prompt: 'consent',
  });
  return `${ZOHO_AUTHORIZE_ENDPOINT}?${params.toString()}`;
}

/** Whether the Zoho button may be shown: both credentials are configured. */
export function zohoOAuthConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.ZOHO_CLIENT_ID?.trim() && env.ZOHO_CLIENT_SECRET?.trim());
}

/** Dashboard error codes a Zoho callback can redirect with. */
export type ZohoCallbackError = 'zoho_cancelled' | 'oauth_error';

/** Classify Zoho's `error` on the callback URL. Null when there is none. */
export function classifyZohoAuthError(error: string | null): ZohoCallbackError | null {
  if (!error) return null;
  return error === 'access_denied' ? 'zoho_cancelled' : 'oauth_error';
}

// ─── Account lookup ───────────────────────────────────────────────────────────

const EMAIL_SHAPE = /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export interface ZohoAccountRecord {
  accountId?: unknown;
  primaryEmailAddress?: unknown;
  mailboxAddress?: unknown;
  incomingUserName?: unknown;
  type?: unknown;
  imapAccessEnabled?: unknown;
  imapBlocked?: unknown;
  enabled?: unknown;
}

export interface ZohoMailbox {
  accountId: string;
  email: string;
  /** False when IMAP access is switched off or blocked (Zoho Free has none). */
  imapAvailable: boolean;
}

/**
 * The person's own Zoho mailbox from GET /api/accounts
 * (https://www.zoho.com/mail/help/api/get-all-users-accounts.html): the first
 * ZOHO_ACCOUNT (external POP/IMAP accounts added inside Zoho are skipped) with
 * a usable address. Null when there is none.
 */
export function selectZohoMailbox(accounts: readonly ZohoAccountRecord[]): ZohoMailbox | null {
  for (const account of accounts) {
    if (account.type !== undefined && account.type !== 'ZOHO_ACCOUNT') continue;
    const id = account.accountId;
    if (typeof id !== 'string' && typeof id !== 'number') continue;
    const email = [account.primaryEmailAddress, account.mailboxAddress]
      .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
      .find((v) => v.length > 0 && v.length <= 254 && EMAIL_SHAPE.test(v));
    if (!email) continue;
    const imapAvailable = account.imapAccessEnabled !== false && account.imapBlocked !== true;
    return { accountId: String(id), email, imapAvailable };
  }
  return null;
}
