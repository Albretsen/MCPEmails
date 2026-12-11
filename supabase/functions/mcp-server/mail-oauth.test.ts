import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  freshMailOAuthAccessToken,
  isYahooOAuthInbox,
  type MailOAuthDeps,
  mailOAuthProviderForHost,
  type MailOAuthTokenRow,
  resetMailOAuthStateForTests,
} from "./mail-oauth.ts";

const NOW = Date.parse("2026-12-02T18:00:00Z");

function row(overrides: Partial<MailOAuthTokenRow> = {}): MailOAuthTokenRow {
  return {
    id: "inbox-1",
    provider: "imap",
    imap_host: "imap.mail.yahoo.com",
    imap_password: null,
    oauth_access_token: "enc:old-access",
    oauth_refresh_token: "enc:refresh-1",
    oauth_token_expires_at: new Date(NOW - 60_000).toISOString(),
    ...overrides,
  };
}

function deps(fetchImpl: typeof fetch, calls: { persisted: unknown[]; revoked: string[] }): MailOAuthDeps {
  return {
    credentials: () => ({ clientId: "cid", clientSecret: "secret" }),
    decrypt: (s) => Promise.resolve(s.replace(/^enc:/, "")),
    encrypt: (s) => Promise.resolve(`enc:${s}`),
    persist: (_id, patch) => {
      calls.persisted.push(patch);
      return Promise.resolve();
    },
    markRevoked: (id) => {
      calls.revoked.push(id);
      return Promise.resolve();
    },
    refreshThresholdMs: 5 * 60_000,
    now: () => NOW,
    fetchImpl,
  };
}

Deno.test("isYahooOAuthInbox: Yahoo/AOL imap row with refresh token and no password", () => {
  const y = { provider: "imap", imap_host: "imap.mail.yahoo.com" };
  assertEquals(isYahooOAuthInbox({ ...y, imap_password: null, oauth_refresh_token: "x" }), true);
  assertEquals(isYahooOAuthInbox({ ...y, imap_host: "imap.aol.com", imap_password: null, oauth_refresh_token: "x" }), true);
  assertEquals(isYahooOAuthInbox({ ...y, imap_password: "p", oauth_refresh_token: "x" }), false);
  assertEquals(isYahooOAuthInbox({ ...y, imap_password: null, oauth_refresh_token: null }), false);
  assertEquals(isYahooOAuthInbox({ ...y, provider: "outlook", imap_password: null, oauth_refresh_token: "x" }), false);
  // A Zoho or Fastmail OAuth row is not ours.
  assertEquals(isYahooOAuthInbox({ provider: "imap", imap_host: "imap.zoho.eu", imap_password: null, oauth_refresh_token: "x" }), false);
});

Deno.test("mailOAuthProviderForHost maps Yahoo and AOL hosts only", () => {
  assertEquals(mailOAuthProviderForHost("imap.mail.yahoo.com"), "yahoo");
  assertEquals(mailOAuthProviderForHost("IMAP.AOL.COM"), "aol");
  assertEquals(mailOAuthProviderForHost("imap.gmx.net"), null);
});

Deno.test("a token far from expiry is used without a refresh", async () => {
  resetMailOAuthStateForTests();
  const calls = { persisted: [] as unknown[], revoked: [] as string[] };
  const r = row({ oauth_token_expires_at: new Date(NOW + 30 * 60_000).toISOString() });
  const token = await freshMailOAuthAccessToken(r, deps(() => Promise.reject(new Error("no fetch")), calls));
  assertEquals(token, "old-access");
  assertEquals(calls.persisted.length, 0);
});

Deno.test("an expired token is refreshed with Basic auth, persisted, rotated, and shared", async () => {
  resetMailOAuthStateForTests();
  const calls = { persisted: [] as unknown[], revoked: [] as string[] };
  let fetches = 0;
  const fake: typeof fetch = (input, init) => {
    fetches++;
    assertEquals(String(input), "https://api.login.yahoo.com/oauth2/get_token");
    assertEquals((init?.headers as Record<string, string>).Authorization, `Basic ${btoa("cid:secret")}`);
    const body = new URLSearchParams(String(init?.body));
    assertEquals(body.get("grant_type"), "refresh_token");
    assertEquals(body.get("refresh_token"), "refresh-1");
    assertEquals(body.get("redirect_uri"), "https://mcpemails.com/auth/mail-oauth/callback");
    return Promise.resolve(Response.json({ access_token: "new-access", refresh_token: "refresh-2", expires_in: 3600 }));
  };
  const r = row();
  const d = deps(fake, calls);
  const [a, b] = await Promise.all([freshMailOAuthAccessToken(r, d), freshMailOAuthAccessToken(r, d)]);
  assertEquals([a, b], ["new-access", "new-access"]);
  assertEquals(fetches, 1);
  assertEquals(calls.persisted, [{
    oauth_access_token: "enc:new-access",
    oauth_token_expires_at: new Date(NOW + 3_600_000).toISOString(),
    oauth_refresh_token: "enc:refresh-2",
  }]);
  assertEquals(r.oauth_refresh_token, "enc:refresh-2");
});

Deno.test("invalid_grant marks the inbox for reconnect and throws an auth error", async () => {
  resetMailOAuthStateForTests();
  const calls = { persisted: [] as unknown[], revoked: [] as string[] };
  const fake: typeof fetch = () =>
    Promise.resolve(Response.json({ error: "invalid_grant" }, { status: 400 }));
  await assertRejects(() => freshMailOAuthAccessToken(row(), deps(fake, calls)), Error, "imap_auth_failed");
  assertEquals(calls.revoked, ["inbox-1"]);
});

Deno.test("AOL rows refresh against the AOL token endpoint", async () => {
  resetMailOAuthStateForTests();
  const calls = { persisted: [] as unknown[], revoked: [] as string[] };
  let url = "";
  const fake: typeof fetch = (input) => {
    url = String(input);
    return Promise.resolve(Response.json({ access_token: "a", expires_in: 3600 }));
  };
  await freshMailOAuthAccessToken(row({ imap_host: "imap.aol.com" }), deps(fake, calls));
  assertEquals(url, "https://api.login.aol.com/oauth2/get_token");
});
