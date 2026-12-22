/**
 * mail-oauth.ts: OAuth access tokens for IMAP/SMTP mailboxes connected with
 * "Sign in with Yahoo" (Yahoo and AOL, MCPE-20).
 *
 * These inboxes stay `provider = 'imap'`: the IMAP engine, folders, drafts and
 * SMTP send are exactly the app-password ones. Only the login differs: SASL
 * XOAUTH2 with an access token, the same credential path as Sign in with Zoho
 * (imap-xoauth2.ts, imapLoginSecret in index.ts). Yahoo and AOL advertise
 * AUTH=XOAUTH2 on IMAP and SMTP (probed 2026-12-10). The row is told apart by
 * shape, not by a new column: an `imap` row on a Yahoo/AOL host with an OAuth
 * refresh token and no app password. INBOX_SELECT_COLUMNS already selects all
 * of those.
 *
 * Yahoo access tokens last one hour. They are refreshed on demand, once per
 * inbox per isolate (same single-flight rule as the Outlook refresh in
 * outlook-graph.ts), and the refreshed values are persisted before use.
 * Yahoo may rotate the refresh token; whatever comes back is stored.
 *
 * Endpoints are from each provider's OpenID discovery document
 * (/.well-known/openid-configuration, read 2026-12-02). Neither publishes a
 * revocation endpoint: disconnecting drops our tokens, and the user removes
 * the app grant in their Yahoo/AOL account settings.
 */

export type MailOAuthProvider = "yahoo" | "aol";

export const MAIL_OAUTH_TOKEN_URL: Record<MailOAuthProvider, string> = {
  yahoo: "https://api.login.yahoo.com/oauth2/get_token",
  aol: "https://api.login.aol.com/oauth2/get_token",
};

/** The redirect URI registered on the Yahoo developer app (2026-12-02). */
export const MAIL_OAUTH_DEFAULT_REDIRECT_URI = "https://mcpemails.com/auth/mail-oauth/callback";

/** The four inbox columns a refresh reads and writes, plus what identifies the row. */
export interface MailOAuthTokenRow {
  id: string;
  provider?: string | null;
  imap_host?: string | null;
  imap_password?: string | null;
  oauth_access_token: string | null;
  oauth_refresh_token: string | null;
  oauth_token_expires_at: string | null;
}

/**
 * True for a Yahoo/AOL IMAP inbox that signs in with OAuth instead of an app
 * password. A Yahoo row connected with an app password keeps its password and
 * never matches; neither does an OAuth row on any other host (Zoho, Fastmail).
 */
export function isYahooOAuthInbox(row: {
  provider?: string | null;
  imap_host?: string | null;
  imap_password?: string | null;
  oauth_refresh_token?: string | null;
}): boolean {
  return row.provider === "imap" && !row.imap_password && !!row.oauth_refresh_token &&
    mailOAuthProviderForHost(row.imap_host) !== null;
}

/** Which OAuth provider issued the tokens for an IMAP host, or null. */
export function mailOAuthProviderForHost(host: string | null | undefined): MailOAuthProvider | null {
  const h = (host ?? "").trim().toLowerCase();
  if (h === "imap.mail.yahoo.com" || h === "smtp.mail.yahoo.com") return "yahoo";
  if (h === "imap.aol.com" || h === "smtp.aol.com") return "aol";
  return null;
}

export interface MailOAuthCredentials {
  clientId: string | undefined;
  clientSecret: string | undefined;
}

export interface MailOAuthDeps {
  credentials(provider: MailOAuthProvider): MailOAuthCredentials;
  redirectUri?: string;
  decrypt(stored: string): Promise<string>;
  encrypt(plain: string): Promise<string>;
  /** Write the refreshed columns. Awaited: a rotated refresh token must be kept. */
  persist(id: string, patch: Partial<MailOAuthTokenRow>): Promise<void>;
  /** Mark the inbox as needing a reconnect (invalid_grant). */
  markRevoked(id: string): Promise<void>;
  /** Refresh when the token expires sooner than this. */
  refreshThresholdMs: number;
  now?: () => number;
  fetchImpl?: typeof fetch;
  log?: (event: string, detail: Record<string, unknown>) => void;
}

interface RefreshOutcome {
  accessToken: string;
  patch: Partial<MailOAuthTokenRow>;
}

const inflightRefresh = new Map<string, Promise<RefreshOutcome>>();

/** Test seam. */
export function resetMailOAuthStateForTests(): void {
  inflightRefresh.clear();
}

/**
 * A usable access token for `row`, refreshed when it is within
 * `refreshThresholdMs` of expiry. Refreshed values are also written onto `row`
 * so later logins in the same request reuse them.
 *
 * @throws Error("imap_auth_failed"), the sentinel every IMAP path reports as a
 *   refused login, when the row has no tokens or the grant was revoked (after
 *   marking the inbox for reconnect). Same contract as zohoAccessToken.
 */
export async function freshMailOAuthAccessToken(
  row: MailOAuthTokenRow,
  deps: MailOAuthDeps,
): Promise<string> {
  if (!row.oauth_refresh_token) throw new Error("imap_auth_failed");
  const now = (deps.now ?? Date.now)();
  const expiresAt = row.oauth_token_expires_at ? new Date(row.oauth_token_expires_at).getTime() : 0;
  if (row.oauth_access_token && expiresAt > now + deps.refreshThresholdMs) {
    return await deps.decrypt(row.oauth_access_token);
  }
  let pending = inflightRefresh.get(row.id);
  if (!pending) {
    pending = refreshOnce(row, deps).finally(() => inflightRefresh.delete(row.id));
    inflightRefresh.set(row.id, pending);
  }
  const outcome = await pending;
  Object.assign(row, outcome.patch);
  return outcome.accessToken;
}

async function refreshOnce(row: MailOAuthTokenRow, deps: MailOAuthDeps): Promise<RefreshOutcome> {
  const provider = mailOAuthProviderForHost(row.imap_host);
  if (!provider) throw new Error(`No OAuth provider is known for IMAP host ${row.imap_host ?? "(none)"}`);
  const { clientId, clientSecret } = deps.credentials(provider);
  if (!clientId || !clientSecret) {
    throw new Error(`${provider.toUpperCase()}_CLIENT_ID or ${provider.toUpperCase()}_CLIENT_SECRET is not configured.`);
  }
  const refreshToken = await deps.decrypt(row.oauth_refresh_token as string);
  const resp = await (deps.fetchImpl ?? fetch)(MAIL_OAUTH_TOKEN_URL[provider], {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      redirect_uri: deps.redirectUri ?? MAIL_OAUTH_DEFAULT_REDIRECT_URI,
    }).toString(),
  });

  if (!resp.ok) {
    let error: string | undefined;
    try {
      error = ((await resp.json()) as { error?: string }).error;
    } catch { /* non-JSON error body */ }
    if (error === "invalid_grant" || error === "invalid_token" || resp.status === 401) {
      try {
        await deps.markRevoked(row.id);
      } catch (e) {
        deps.log?.("mail_oauth_revoked_mark_failed", {
          inbox_id: row.id,
          error: e instanceof Error ? e.message : String(e),
        });
      }
      throw new Error("imap_auth_failed");
    }
    throw new Error(`${provider} token refresh failed: ${error ?? resp.status}`);
  }

  const tokens = (await resp.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  const nowMs = (deps.now ?? Date.now)();
  const patch: Partial<MailOAuthTokenRow> = {
    oauth_access_token: await deps.encrypt(tokens.access_token),
    oauth_token_expires_at: new Date(nowMs + (tokens.expires_in ?? 3600) * 1_000).toISOString(),
  };
  if (tokens.refresh_token) patch.oauth_refresh_token = await deps.encrypt(tokens.refresh_token);
  try {
    await deps.persist(row.id, patch);
  } catch (e) {
    deps.log?.("mail_oauth_persist_failed", {
      inbox_id: row.id,
      error: e instanceof Error ? e.message : String(e),
    });
  }
  return { accessToken: tokens.access_token, patch };
}
