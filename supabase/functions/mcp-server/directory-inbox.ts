// Shared by web consent and MCP dispatch. No runtime or secret dependencies.
export const DIRECTORY_CLIENT = "claude-directory-inbox";

type Credentials = {
  provider: string;
  imap_host: string | null;
  imap_password: string | null;
  oauth_refresh_token: string | null;
};

export const FASTMAIL_IMAP_HOST = "imap.fastmail.com";

export interface ZohoDataCenter {
  /** Zoho's `location` code on the OAuth callback. */
  location: string;
  /** The accounts server (authorize, token, refresh). */
  accounts: string;
  /** The Zoho Mail REST API base. */
  mailApi: string;
  /** IMAP host for personal mailboxes. */
  imapHost: string;
  /** IMAP host for organization (custom-domain) mailboxes. */
  imapProHost: string;
  /** Stored for display and consistency; Zoho SMTP has no XOAUTH2. */
  smtpHost: string;
  smtpProHost: string;
}

function dc(location: string, tld: string, zone = "zoho"): ZohoDataCenter {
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

/**
 * Every Zoho data center, from https://www.zoho.com/accounts/protocol/oauth/multi-dc.html
 * (2026-12-02). Canada is the one with its own second-level name.
 */
export const ZOHO_DATA_CENTERS: readonly ZohoDataCenter[] = [
  dc("us", "com"),
  dc("eu", "eu"),
  dc("in", "in"),
  dc("au", "com.au"),
  dc("jp", "jp"),
  dc("ca", "ca", "zohocloud"),
  dc("sa", "sa"),
  dc("uk", "uk"),
];

/** The data center whose IMAP host this is, or null for anything else. */
export function zohoDataCenterForImapHost(host: string | null | undefined): ZohoDataCenter | null {
  const h = (host ?? "").trim().toLowerCase();
  if (!h) return null;
  return ZOHO_DATA_CENTERS.find((d) => d.imapHost === h || d.imapProHost === h) ?? null;
}

/**
 * Is this a Fastmail inbox that signs in with OAuth? An IMAP row on
 * imap.fastmail.com with a refresh token and no password. A Fastmail row
 * connected with an app password keeps its password and never matches.
 */
export function isFastmailOAuthInbox(row: Credentials): boolean {
  return row.provider === "imap" &&
    !row.imap_password &&
    !!row.oauth_refresh_token &&
    (row.imap_host ?? "").trim().toLowerCase() === FASTMAIL_IMAP_HOST;
}

/**
 * Is this a Zoho inbox that signs in with OAuth? An IMAP row on a Zoho host
 * with a refresh token and no password. A Zoho row connected with an app
 * password keeps its password and never matches.
 */
export function isZohoOAuthInbox(row: Credentials): boolean {
  return row.provider === "imap" &&
    !row.imap_password &&
    !!row.oauth_refresh_token &&
    zohoDataCenterForImapHost(row.imap_host) !== null;
}

export function directoryInbox(row: Credentials): boolean {
  return (row.provider === "outlook" && !!row.oauth_refresh_token && !row.imap_password) ||
    isFastmailOAuthInbox(row) || isZohoOAuthInbox(row);
}
