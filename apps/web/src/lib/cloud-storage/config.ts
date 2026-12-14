/**
 * Cloud storage connections (MCPE-33): Google Drive and OneDrive grants that
 * let the MCP tool `email_save_to_cloud` copy an attachment or a .eml into the
 * person's own drive, server side.
 *
 * A connection is separate from any mailbox, so an IMAP or Yahoo user can
 * connect Drive too, and a Gmail inbox's own consent is never widened.
 *
 * ── Which OAuth client ──────────────────────────────────────────────────────
 * `CLOUD_STORAGE_GOOGLE_CLIENT_ID/_SECRET` and
 * `CLOUD_STORAGE_MICROSOFT_CLIENT_ID/_SECRET` name a dedicated client when set.
 * Unset, the mail client of the same provider is used (GMAIL_CLIENT_*,
 * OUTLOOK_CLIENT_*), which is what staging does. The mcp-server refreshes
 * tokens with the same fallback, so both sides always agree.
 *
 * Production note: the Gmail client is unverified and capped at 100 lifetime
 * users. A Drive grant on that client would spend a slot, so production should
 * set the CLOUD_STORAGE_GOOGLE_* pair to a client without the cap before this
 * ships to customers.
 *
 * ── Redirect URIs ───────────────────────────────────────────────────────────
 * The flow reuses the mail callbacks' redirect URIs (/auth/gmail/callback and
 * /auth/outlook/callback), so no console needs a new redirect registered. The
 * state nonce starts with CLOUD_STATE_PREFIX, and each callback hands such a
 * state to `handleCloudStorageCallback` before reading anything else, the same
 * way the Outlook callback routes tenant admin consent away by its `ac.`
 * prefix. Gmail mailbox states start with a 43-character base64url nonce,
 * even when a reconnect digest follows it. They cannot start with cs.
 */

export const CLOUD_PROVIDERS = ['google_drive', 'onedrive'] as const;
export type CloudProvider = (typeof CLOUD_PROVIDERS)[number];

/** URL slug <-> stored provider. */
export const CLOUD_PROVIDER_SLUGS: Record<string, CloudProvider> = {
  'google-drive': 'google_drive',
  onedrive: 'onedrive',
};

export function cloudProviderFromSlug(slug: string | null | undefined): CloudProvider | null {
  if (!slug) return null;
  return Object.hasOwn(CLOUD_PROVIDER_SLUGS, slug) ? CLOUD_PROVIDER_SLUGS[slug] : (CLOUD_PROVIDERS.includes(slug as CloudProvider) ? (slug as CloudProvider) : null);
}

export const CLOUD_STATE_PREFIX = 'cs.';

export function isCloudStorageState(state: string | null | undefined): boolean {
  return typeof state === 'string' && state.startsWith(CLOUD_STATE_PREFIX);
}

/** Non-sensitive: only files this app creates. No CASA, no restricted-scope review. */
export const GOOGLE_DRIVE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/drive.file'] as const;

/** Must match MICROSOFT_STORAGE_SCOPES in supabase/functions/mcp-server/cloud-save.ts. */
export const ONEDRIVE_SCOPES = ['Files.ReadWrite', 'User.Read', 'offline_access'] as const;

export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

/**
 * The Microsoft authority for OneDrive. Always `common` unless
 * CLOUD_STORAGE_MICROSOFT_TENANT says otherwise, so personal Microsoft
 * accounts (OneDrive personal) and work accounts can both connect. It
 * deliberately does NOT follow OUTLOOK_TENANT_ID: that one decides who may
 * connect a MAILBOX and may name a single tenant (staging pins the
 * mcpemails.com tenant), which would lock personal OneDrive out and, for a
 * grant made under `common`, break every refresh. Must match
 * cloudMicrosoftTenant in supabase/functions/mcp-server/cloud-save.ts.
 */
export function microsoftTenant(raw: string | undefined = process.env.CLOUD_STORAGE_MICROSOFT_TENANT): string {
  const t = raw?.trim();
  return t ? t : 'common';
}

export interface CloudOAuthClient {
  clientId: string;
  clientSecret: string;
}

export function cloudOAuthClient(provider: CloudProvider, env: Record<string, string | undefined> = process.env): CloudOAuthClient | null {
  const clientId = provider === 'google_drive'
    ? env.CLOUD_STORAGE_GOOGLE_CLIENT_ID || env.GMAIL_CLIENT_ID
    : env.CLOUD_STORAGE_MICROSOFT_CLIENT_ID || env.OUTLOOK_CLIENT_ID;
  const clientSecret = provider === 'google_drive'
    ? env.CLOUD_STORAGE_GOOGLE_CLIENT_SECRET || env.GMAIL_CLIENT_SECRET
    : env.CLOUD_STORAGE_MICROSOFT_CLIENT_SECRET || env.OUTLOOK_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** The registered redirect URI the provider sends the person back to. */
export function cloudRedirectUri(provider: CloudProvider, appUrl: string = process.env.NEXT_PUBLIC_APP_URL ?? ''): string {
  return `${appUrl}${provider === 'google_drive' ? '/auth/gmail/callback' : '/auth/outlook/callback'}`;
}

/** Where the person lands afterwards: Settings, on the card. */
export function cloudSettingsUrl(
  appUrl: string,
  outcome: { connected?: CloudProvider; error?: string; setup?: CloudProvider },
): string {
  const url = new URL('/dashboard/settings', appUrl);
  if (outcome.connected) url.searchParams.set('cloud_connected', outcome.connected);
  if (outcome.setup) url.searchParams.set('cloud_setup', outcome.setup);
  if (outcome.error) url.searchParams.set('cloud_error', outcome.error);
  url.hash = 'cloud-storage';
  return url.toString();
}

/** The authorization URL for one connect attempt. */
export function cloudAuthorizeUrl(provider: CloudProvider, input: { clientId: string; redirectUri: string; state: string }): string {
  if (provider === 'google_drive') {
    const params = new URLSearchParams({
      client_id: input.clientId,
      redirect_uri: input.redirectUri,
      response_type: 'code',
      scope: GOOGLE_DRIVE_SCOPES.join(' '),
      access_type: 'offline',
      // A refresh token on every connect, also for an account that granted before.
      prompt: 'consent select_account',
      state: input.state,
    });
    return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
  }
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    response_mode: 'query',
    scope: ONEDRIVE_SCOPES.join(' '),
    // The picker only; consent is asked when it is needed (see outlook-oauth.ts
    // on why forcing it hurts work accounts).
    prompt: 'select_account',
    state: input.state,
  });
  return `https://login.microsoftonline.com/${microsoftTenant()}/oauth2/v2.0/authorize?${params.toString()}`;
}

export function cloudTokenEndpoint(provider: CloudProvider): string {
  return provider === 'google_drive'
    ? GOOGLE_TOKEN_ENDPOINT
    : `https://login.microsoftonline.com/${microsoftTenant()}/oauth2/v2.0/token`;
}
