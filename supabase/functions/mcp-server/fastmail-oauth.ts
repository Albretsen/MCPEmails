/**
 * fastmail-oauth.ts — Fastmail inboxes connected with "Sign in with Fastmail".
 *
 * Design (apps/web/src/lib/email-providers/fastmail-oauth.ts is the web half):
 *
 *  - The row is an ordinary IMAP inbox: provider 'imap', service 'fastmail',
 *    imap.fastmail.com / smtp.fastmail.com, and NO imap_password. The OAuth
 *    tokens sit in oauth_access_token / oauth_refresh_token, AES-GCM encrypted
 *    exactly like Outlook's and Zoho's.
 *  - Reading, organising AND sending are the existing IMAP and SMTP code,
 *    signed in with SASL XOAUTH2 (imap-xoauth2.ts). Fastmail advertises
 *    AUTH=XOAUTH2 on imap.fastmail.com:993 and smtp.fastmail.com:465 (probed
 *    2026-12-09), and Fastmail confirmed OAuth over IMAP and SMTP for our
 *    client (2026-12-11). The token carries the one scope
 *    urn:ietf:params:oauth:scope:mail (mail and submission over any protocol).
 *  - Fastmail is a public OAuth client: PKCE, no client secret.
 *
 * REFRESH TOKENS ROTATE. Every refresh returns a new refresh token, and
 * presenting an old one again REVOKES THE WHOLE GRANT
 * (https://www.fastmail.com/dev/#oauth-at-fastmail). Two workers that read the
 * same row and both refresh would therefore disconnect the inbox. So a refresh
 * is done only by the worker that wins a short database lease on the row
 * (`inboxes.oauth_refresh_lock_until`, claimed with a conditional UPDATE that
 * also checks the stored refresh token is the one it read). Everyone else
 * waits for the winner's new access token to land in the row. The new tokens
 * are written with the same compare-and-set on the old refresh token.
 */

export const FASTMAIL_IMAP_HOST = "imap.fastmail.com";
export const FASTMAIL_SMTP_HOST = "smtp.fastmail.com";
export const FASTMAIL_TOKEN_ENDPOINT = "https://api.fastmail.com/oauth/refresh";

/** How long a refresh lease lasts. A refresh is one HTTPS round trip. */
export const FASTMAIL_REFRESH_LEASE_MS = 30_000;
/** How long a worker that lost the lease waits for the winner's token. */
const WAIT_FOR_OTHER_REFRESH_MS = 15_000;
const WAIT_POLL_MS = 400;

/** The fields this module reads off an inbox row. */
export interface FastmailInboxRow {
  id: string;
  provider: string;
  email_address: string;
  imap_host: string | null;
  imap_password: string | null;
  oauth_access_token: string | null;
  oauth_refresh_token: string | null;
  oauth_token_expires_at: string | null;
}

/**
 * Is this a Fastmail inbox that signs in with OAuth? An IMAP row on
 * imap.fastmail.com with a refresh token and no password. A Fastmail row
 * connected with an app password keeps its password and never matches.
 */
export function isFastmailOAuthInbox(row: FastmailInboxRow): boolean {
  return row.provider === "imap" &&
    !row.imap_password &&
    !!row.oauth_refresh_token &&
    (row.imap_host ?? "").trim().toLowerCase() === FASTMAIL_IMAP_HOST;
}

// ─── Token endpoint ───────────────────────────────────────────────────────────

export type FastmailRefreshOutcome =
  | { ok: true; accessToken: string; refreshToken: string; expiresIn: number }
  | { ok: false; reason: "revoked" | "temporary" | "failed"; detail: string };

/** POST grant_type=refresh_token to Fastmail. Never logs a token. */
export async function refreshFastmailTokens(input: {
  clientId: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<FastmailRefreshOutcome> {
  const fetchImpl = input.fetchImpl ?? fetch;
  let resp: Response;
  try {
    resp = await fetchImpl(FASTMAIL_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
      body: new URLSearchParams({
        client_id: input.clientId,
        grant_type: "refresh_token",
        refresh_token: input.refreshToken,
      }).toString(),
    });
  } catch (err) {
    return { ok: false, reason: "failed", detail: err instanceof Error ? err.message : String(err) };
  }
  let body: Record<string, unknown> = {};
  try {
    body = await resp.json();
  } catch { /* a gateway page is not JSON */ }
  return classifyFastmailTokenResponse(resp.status, body);
}

/**
 * Pure half of {@link refreshFastmailTokens}. `invalid_grant` is permanent
 * unless Fastmail marks it `temporary: true` (an admin lock that may lift).
 * A success without a new refresh token is treated as a failure: storing
 * nothing would leave the row on a token Fastmail has already retired.
 */
export function classifyFastmailTokenResponse(
  status: number,
  body: Record<string, unknown>,
): FastmailRefreshOutcome {
  const error = typeof body.error === "string" ? body.error : null;
  if (error) {
    const detail = typeof body.error_description === "string" ? `${error}: ${body.error_description}` : error;
    if (error === "invalid_grant") {
      return { ok: false, reason: body.temporary === true ? "temporary" : "revoked", detail };
    }
    if (error === "invalid_client" || error === "unauthorized_client") {
      return { ok: false, reason: "revoked", detail };
    }
    return { ok: false, reason: "failed", detail };
  }
  if (status < 200 || status >= 300) return { ok: false, reason: "failed", detail: `HTTP ${status}` };
  const accessToken = typeof body.access_token === "string" ? body.access_token : "";
  const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token : "";
  if (!accessToken || !refreshToken) {
    return { ok: false, reason: "failed", detail: "token response without access_token or refresh_token" };
  }
  const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
  return { ok: true, accessToken, refreshToken, expiresIn };
}

// ─── Access token with a rotation lease ───────────────────────────────────────

export interface FastmailTokenPatch {
  oauth_access_token: string;
  oauth_refresh_token: string;
  oauth_token_expires_at: string;
}

/** The token columns of the row as stored now. */
export interface FastmailStoredTokens {
  oauth_access_token: string | null;
  oauth_refresh_token: string | null;
  oauth_token_expires_at: string | null;
}

export interface FastmailTokenDeps {
  clientId: string | undefined;
  /** Refresh when the stored token expires within this many ms. */
  refreshThresholdMs: number;
  decrypt: (ciphertext: string) => Promise<string>;
  encrypt: (plaintext: string) => Promise<string>;
  /**
   * Take the refresh lease: set the lock until `untilIso` only where the row
   * still holds `expectedRefreshCipher` and no unexpired lock. True if taken.
   */
  claim: (id: string, expectedRefreshCipher: string, untilIso: string, nowIso: string) => Promise<boolean>;
  /**
   * Store the new tokens and clear the lock, only where the row still holds
   * `expectedRefreshCipher`. True if a row was written.
   */
  commit: (id: string, expectedRefreshCipher: string, patch: FastmailTokenPatch) => Promise<boolean>;
  /** Clear the lock without changing tokens (a refresh that failed). */
  release: (id: string, expectedRefreshCipher: string) => Promise<void>;
  /** Read the token columns as stored now. */
  reload: (id: string) => Promise<FastmailStoredTokens | null>;
  markRevoked: (id: string) => Promise<void>;
  log?: (event: string, detail: Record<string, unknown>) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
}

/** One refresh in flight per inbox per isolate. */
const inFlight = new Map<string, Promise<string>>();

function freshEnough(tokens: FastmailStoredTokens, now: number, thresholdMs: number): boolean {
  const expiresAt = tokens.oauth_token_expires_at ? Date.parse(tokens.oauth_token_expires_at) : NaN;
  return !!tokens.oauth_access_token && Number.isFinite(expiresAt) && expiresAt - now > thresholdMs;
}

function adopt(row: FastmailInboxRow, tokens: FastmailStoredTokens): void {
  row.oauth_access_token = tokens.oauth_access_token;
  row.oauth_refresh_token = tokens.oauth_refresh_token;
  row.oauth_token_expires_at = tokens.oauth_token_expires_at;
}

/**
 * A usable access token for a Fastmail OAuth inbox, refreshing under the lease
 * when the stored one is missing or about to expire. Updates the in-memory row.
 *
 * Throws "imap_auth_failed" when Fastmail no longer accepts the grant: the
 * sentinel every IMAP path already maps to "reconnect this inbox".
 */
export async function fastmailAccessToken(row: FastmailInboxRow, deps: FastmailTokenDeps): Promise<string> {
  const now = (deps.now ?? Date.now)();
  if (freshEnough(row, now, deps.refreshThresholdMs)) return await deps.decrypt(row.oauth_access_token!);
  const pending = inFlight.get(row.id);
  if (pending) return await pending;
  const run = refreshUnderLease(row, deps).finally(() => inFlight.delete(row.id));
  inFlight.set(row.id, run);
  return await run;
}

async function refreshUnderLease(row: FastmailInboxRow, deps: FastmailTokenDeps): Promise<string> {
  if (!deps.clientId) throw new Error("FASTMAIL_CLIENT_ID is not configured in Edge Function secrets.");
  const nowFn = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  // Two attempts: a lease left by a worker that died expires, then we take it.
  for (let attempt = 0; attempt < 2; attempt++) {
    const stored = await deps.reload(row.id);
    if (!stored?.oauth_refresh_token) throw new Error("imap_auth_failed");
    adopt(row, stored);
    // Another worker may have refreshed since this row was read.
    if (freshEnough(stored, nowFn(), deps.refreshThresholdMs)) return await deps.decrypt(stored.oauth_access_token!);

    const expected = stored.oauth_refresh_token;
    const nowMs = nowFn();
    const claimed = await deps.claim(
      row.id,
      expected,
      new Date(nowMs + FASTMAIL_REFRESH_LEASE_MS).toISOString(),
      new Date(nowMs).toISOString(),
    );
    if (claimed) return await refreshAndCommit(row, expected, deps);

    // Someone else holds the lease: wait for their token to land.
    const deadline = nowFn() + WAIT_FOR_OTHER_REFRESH_MS;
    while (nowFn() < deadline) {
      await sleep(WAIT_POLL_MS);
      const latest = await deps.reload(row.id);
      if (latest && latest.oauth_refresh_token !== expected && freshEnough(latest, nowFn(), 0)) {
        adopt(row, latest);
        return await deps.decrypt(latest.oauth_access_token!);
      }
    }
    deps.log?.("fastmail_token_wait_timeout", { inbox_id: row.id, attempt });
  }
  throw new Error("Fastmail token refresh is busy; try again in a moment.");
}

async function refreshAndCommit(
  row: FastmailInboxRow,
  expectedCipher: string,
  deps: FastmailTokenDeps,
): Promise<string> {
  const outcome = await refreshFastmailTokens({
    clientId: deps.clientId!,
    refreshToken: await deps.decrypt(expectedCipher),
    fetchImpl: deps.fetchImpl,
  });
  if (!outcome.ok) {
    deps.log?.("fastmail_token_refresh_failed", { inbox_id: row.id, reason: outcome.reason });
    await deps.release(row.id, expectedCipher).catch(() => {});
    if (outcome.reason === "revoked") {
      try {
        await deps.markRevoked(row.id);
      } catch (e) {
        deps.log?.("fastmail_token_revoked_mark_failed", {
          inbox_id: row.id,
          error: e instanceof Error ? e.message : String(e),
        });
      }
      throw new Error("imap_auth_failed");
    }
    throw new Error(`Fastmail token refresh failed (${outcome.reason})`);
  }
  const patch: FastmailTokenPatch = {
    oauth_access_token: await deps.encrypt(outcome.accessToken),
    oauth_refresh_token: await deps.encrypt(outcome.refreshToken),
    oauth_token_expires_at: new Date((deps.now ?? Date.now)() + outcome.expiresIn * 1000).toISOString(),
  };
  // The old refresh token is already retired at Fastmail: losing this write
  // would strand the inbox, so it is retried before giving up.
  let written = false;
  let lastError: unknown = null;
  for (let i = 0; i < 3 && !written; i++) {
    try {
      written = await deps.commit(row.id, expectedCipher, patch);
      if (!written) break; // the row moved under us: nothing to retry
    } catch (err) {
      lastError = err;
    }
  }
  if (!written) {
    deps.log?.("fastmail_token_commit_failed", {
      inbox_id: row.id,
      error: lastError instanceof Error ? lastError.message : lastError ? String(lastError) : "row changed",
    });
  } else {
    adopt(row, patch);
  }
  // The access token is valid either way, so this call can still proceed.
  return outcome.accessToken;
}
