import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ImapClient } from "./imap-client.ts";
import { saslXoauth2Token, xoauth2AccessToken, xoauth2Credential } from "./imap-xoauth2.ts";
import {
  addressesOf,
  classifyZohoTokenResponse,
  isZohoOAuthInbox,
  pickZohoAccountId,
  ZOHO_DATA_CENTERS,
  zohoAccessToken,
  zohoDataCenterForImapHost,
  zohoOutgoingFromMime,
  type ZohoInboxRow,
  zohoRestSend,
  type ZohoTokenDeps,
} from "./zoho-oauth.ts";

const UTF8 = new TextEncoder();
const LATIN1 = new TextDecoder("latin1");

// -- Data centers ----------------------------------------------------------------

Deno.test("every data center's IMAP hosts map back to it, and nothing else does", () => {
  for (const dc of ZOHO_DATA_CENTERS) {
    assertEquals(zohoDataCenterForImapHost(dc.imapHost)?.location, dc.location);
    assertEquals(zohoDataCenterForImapHost(dc.imapProHost.toUpperCase())?.location, dc.location);
  }
  assertEquals(zohoDataCenterForImapHost("imap.zoho.com.evil.example"), null);
  assertEquals(zohoDataCenterForImapHost("imap.gmail.com"), null);
  assertEquals(zohoDataCenterForImapHost(null), null);
  assertEquals(zohoDataCenterForImapHost("imap.zoho.eu")?.accounts, "https://accounts.zoho.eu");
  assertEquals(zohoDataCenterForImapHost("imap.zohocloud.ca")?.mailApi, "https://mail.zohocloud.ca");
  assertEquals(zohoDataCenterForImapHost("imappro.zoho.com.au")?.accounts, "https://accounts.zoho.com.au");
});

Deno.test("the data-center table matches the web app's copy", async () => {
  const web = await Deno.readTextFile(
    new URL("../../../apps/web/src/lib/email-providers/zoho-oauth.ts", import.meta.url),
  );
  for (const dc of ZOHO_DATA_CENTERS) {
    const tld = dc.imapHost.replace(/^imap\.zoho(cloud)?\./, "");
    assert(web.includes(`'${dc.location}'`), `web table lacks location ${dc.location}`);
    assert(web.includes(`'${tld}'`), `web table lacks ${tld}`);
  }
});

const row = (over: Partial<ZohoInboxRow> = {}): ZohoInboxRow => ({
  id: "inbox-1",
  provider: "imap",
  email_address: "me@example.com",
  imap_host: "imappro.zoho.eu",
  imap_password: null,
  oauth_access_token: "enc:old",
  oauth_refresh_token: "enc:refresh",
  oauth_token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
  ...over,
});

Deno.test("a Zoho OAuth inbox is an IMAP row on a Zoho host with a refresh token and no password", () => {
  assert(isZohoOAuthInbox(row()));
  assert(!isZohoOAuthInbox(row({ imap_password: "enc:pw" })), "an app-password Zoho row stays a password row");
  assert(!isZohoOAuthInbox(row({ oauth_refresh_token: null })));
  assert(!isZohoOAuthInbox(row({ imap_host: "imap.example.com" })));
  assert(!isZohoOAuthInbox(row({ provider: "outlook" })));
});

// -- Token refresh ---------------------------------------------------------------

Deno.test("Zoho's HTTP 200 invalid_code is a revoked grant, Access Denied is a rate limit", () => {
  assertEquals(classifyZohoTokenResponse(200, { error: "invalid_code" }), {
    ok: false,
    reason: "revoked",
    detail: "invalid_code",
  });
  assertEquals(
    classifyZohoTokenResponse(400, { error: "Access Denied", error_description: "You have made too many requests" }).ok,
    false,
  );
  assertEquals(
    (classifyZohoTokenResponse(400, { error: "Access Denied", error_description: "too many requests" }) as {
      reason: string;
    }).reason,
    "rate_limited",
  );
  assertEquals(classifyZohoTokenResponse(200, { access_token: "1000.abc", expires_in: 3600 }), {
    ok: true,
    accessToken: "1000.abc",
    expiresIn: 3600,
  });
  assertEquals((classifyZohoTokenResponse(502, {}) as { reason: string }).reason, "failed");
});

function tokenDeps(fetchImpl: typeof fetch, store: { patches: unknown[]; revoked: string[] }): ZohoTokenDeps {
  return {
    clientId: "cid",
    clientSecret: "secret",
    refreshThresholdMs: 5 * 60_000,
    decrypt: (c) => Promise.resolve(c.replace(/^enc:/, "")),
    encrypt: (p) => Promise.resolve(`enc:${p}`),
    persist: (_id, patch) => {
      store.patches.push(patch);
      return Promise.resolve();
    },
    markRevoked: (id) => {
      store.revoked.push(id);
      return Promise.resolve();
    },
    fetchImpl,
  };
}

Deno.test("a token with time left is used as is, with no refresh", async () => {
  const store = { patches: [] as unknown[], revoked: [] as string[] };
  const token = await zohoAccessToken(row(), tokenDeps(() => Promise.reject(new Error("no fetch")), store));
  assertEquals(token, "old");
  assertEquals(store.patches.length, 0);
});

Deno.test("an expiring token is refreshed at the row's data center, persisted, and shared by concurrent calls", async () => {
  const store = { patches: [] as unknown[], revoked: [] as string[] };
  const calls: { url: string; body: string }[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body) });
    return Promise.resolve(Response.json({ access_token: "1000.new", expires_in: 3600, api_domain: "https://www.zohoapis.eu" }));
  }) as unknown as typeof fetch;
  const r = row({ id: "inbox-2", oauth_token_expires_at: new Date(Date.now() + 60_000).toISOString() });
  const deps = tokenDeps(fetchImpl, store);
  const [a, b] = await Promise.all([zohoAccessToken(r, deps), zohoAccessToken(r, deps)]);
  assertEquals([a, b], ["1000.new", "1000.new"]);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, "https://accounts.zoho.eu/oauth/v2/token");
  const body = new URLSearchParams(calls[0].body);
  assertEquals(body.get("grant_type"), "refresh_token");
  assertEquals(body.get("refresh_token"), "refresh");
  assertEquals(body.get("client_id"), "cid");
  assertEquals(store.patches.length, 1);
  assertEquals(r.oauth_access_token, "enc:1000.new");
  assert(Date.parse(r.oauth_token_expires_at!) > Date.now() + 3000_000);
});

Deno.test("a revoked refresh token marks the inbox and throws the reconnect sentinel", async () => {
  const store = { patches: [] as unknown[], revoked: [] as string[] };
  const fetchImpl = (() => Promise.resolve(Response.json({ error: "invalid_code" }))) as unknown as typeof fetch;
  await assertRejects(
    () => zohoAccessToken(row({ id: "inbox-3", oauth_access_token: null }), tokenDeps(fetchImpl, store)),
    Error,
    "imap_auth_failed",
  );
  assertEquals(store.revoked, ["inbox-3"]);
});

Deno.test("a rate-limited refresh does not mark the inbox", async () => {
  const store = { patches: [] as unknown[], revoked: [] as string[] };
  const fetchImpl = (() =>
    Promise.resolve(Response.json({ error: "Access Denied", error_description: "too many requests" }, { status: 400 }))) as unknown as typeof fetch;
  await assertRejects(() => zohoAccessToken(row({ id: "inbox-4", oauth_access_token: null }), tokenDeps(fetchImpl, store)));
  assertEquals(store.revoked, []);
});

// -- SASL XOAUTH2 ----------------------------------------------------------------

Deno.test("the wrapped credential round-trips and never reads as a password", () => {
  assertEquals(xoauth2AccessToken(xoauth2Credential("1000.tok")), "1000.tok");
  assertEquals(xoauth2AccessToken("an ordinary app password"), null);
  assertEquals(xoauth2AccessToken(xoauth2Credential("")), null);
  assertEquals(
    atob(saslXoauth2Token("me@example.com", "1000.tok")),
    "user=me@example.com\x01auth=Bearer 1000.tok\x01\x01",
  );
});

/** A fake server: chunks the client writes go to `respond`, replies are queued. */
class ScriptedConn {
  readonly written: string[] = [];
  #inbound: number[] = [];
  #wake: (() => void) | null = null;
  #closed = false;
  constructor(private readonly respond: (chunk: string) => string | undefined) {}
  write(p: Uint8Array): Promise<number> {
    const chunk = LATIN1.decode(p);
    this.written.push(chunk);
    const reply = this.respond(chunk);
    if (reply) {
      for (const b of UTF8.encode(reply)) this.#inbound.push(b);
      const wake = this.#wake;
      this.#wake = null;
      wake?.();
    }
    return Promise.resolve(p.length);
  }
  async read(p: Uint8Array): Promise<number | null> {
    while (this.#inbound.length === 0) {
      if (this.#closed) return null;
      await new Promise<void>((resolve) => (this.#wake = resolve));
    }
    const n = Math.min(p.length, this.#inbound.length);
    for (let i = 0; i < n; i++) p[i] = this.#inbound[i];
    this.#inbound.splice(0, n);
    return n;
  }
  close(): void {
    this.#closed = true;
    this.#wake?.();
  }
}

type LoginResult = { resp: { status: string; text: string }; sent: string; mechanism: string };

function loginOn(conn: ScriptedConn, username: string, password: string): Promise<LoginResult> {
  const ctor = ImapClient as unknown as { new (conn: unknown): unknown };
  const client = new ctor(conn) as { login(g: string | null, u: string, p: string): Promise<LoginResult> };
  return client.login("* OK [CAPABILITY IMAP4rev1 SASL-IR AUTH=PLAIN AUTH=XOAUTH2] Zoho", username, password);
}

const tagOf = (chunk: string) => chunk.split(" ")[0];

Deno.test("a wrapped token signs in with AUTHENTICATE XOAUTH2 inline, nothing else", async () => {
  const conn = new ScriptedConn((chunk) =>
    `* CAPABILITY IMAP4rev1 IDLE MOVE\r\n${tagOf(chunk)} OK Success\r\n`
  );
  const result = await loginOn(conn, "me@example.com", xoauth2Credential("1000.tok"));
  assertEquals(result.mechanism, "XOAUTH2");
  assertEquals(result.resp.status, "OK");
  assertEquals(conn.written, [
    `${tagOf(conn.written[0])} AUTHENTICATE XOAUTH2 ${saslXoauth2Token("me@example.com", "1000.tok")}\r\n`,
  ]);
});

Deno.test("a refused token: the error challenge gets an empty line, then the tagged NO", async () => {
  const conn: ScriptedConn = new ScriptedConn((chunk) => {
    if (chunk.includes("AUTHENTICATE XOAUTH2")) return `+ ${btoa('{"status":"401"}')}\r\n`;
    if (chunk === "\r\n") return `${tagOf(conn.written[0])} NO [AUTHENTICATIONFAILED] Invalid credentials(Failure)\r\n`;
    return undefined;
  });
  const result = await loginOn(conn, "me@example.com", xoauth2Credential("1000.bad"));
  assertEquals(result.resp.status, "NO");
  assertEquals(conn.written.length, 2);
  assertEquals(conn.written[1], "\r\n");
});

Deno.test("a password is untouched by the XOAUTH2 path", async () => {
  const conn = new ScriptedConn((chunk) => `${tagOf(chunk)} OK Logged in\r\n`);
  const result = await loginOn(conn, "me@example.com", "pw");
  assertEquals(result.mechanism, "PLAIN");
});

// -- REST send ---------------------------------------------------------------------

const MIME = [
  "From: Me <me@example.com>",
  "To: Ann <ann@example.org>, bob@example.net",
  "Cc: Cy <cy@example.org>",
  "Subject: =?UTF-8?B?SGVpIGJsw6Viw6ZyIQ==?=",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="b1"',
  "",
  "--b1",
  "Content-Type: text/html; charset=utf-8",
  "",
  "<p>Hello</p>",
  "--b1",
  'Content-Type: text/plain; name="a.txt"',
  'Content-Disposition: attachment; filename="a.txt"',
  "Content-Transfer-Encoding: base64",
  "",
  btoa("file body"),
  "--b1--",
  "",
].join("\r\n");

Deno.test("the built message turns back into REST fields, Bcc from the envelope", () => {
  assertEquals(addressesOf('"Doe, J" <j@x.io>, k@y.io'), ["j@x.io", "k@y.io"]);
  const out = zohoOutgoingFromMime(MIME, ["ann@example.org", "bob@example.net", "cy@example.org", "hidden@example.com"]);
  assertEquals(out.to, "ann@example.org,bob@example.net");
  assertEquals(out.cc, "cy@example.org");
  assertEquals(out.bcc, "hidden@example.com");
  assertEquals(out.subject, "Hei blåbær!");
  assertEquals(out.mailFormat, "html");
  assertEquals(out.content, "<p>Hello</p>");
  assertEquals(out.attachments.length, 1);
  assertEquals(new TextDecoder().decode(out.attachments[0].content), "file body");
});

Deno.test("pickZohoAccountId prefers the account holding the address, skips external IMAP accounts", () => {
  assertEquals(
    pickZohoAccountId([
      { accountId: "1", type: "IMAP_ACCOUNT", primaryEmailAddress: "me@example.com" },
      { accountId: "2", type: "ZOHO_ACCOUNT", primaryEmailAddress: "other@example.com" },
      { accountId: "3", type: "ZOHO_ACCOUNT", emailAddress: [{ mailId: "ME@example.com" }] },
    ], "me@example.com"),
    "3",
  );
  assertEquals(pickZohoAccountId([], "me@example.com"), null);
});

Deno.test("zohoRestSend uploads the attachment and posts the message to the row's data center", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = ((url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    if (url.endsWith("/api/accounts")) {
      return Promise.resolve(Response.json({ data: [{ accountId: "77", type: "ZOHO_ACCOUNT", primaryEmailAddress: "me@example.com" }] }));
    }
    if (url.includes("/attachments?")) {
      return Promise.resolve(Response.json({ data: { storeName: "s", attachmentPath: "p", attachmentName: "a.txt" } }));
    }
    return Promise.resolve(Response.json({ status: { code: 200 } }));
  }) as unknown as typeof fetch;
  await zohoRestSend(row({ id: "send-1" }), "1000.tok", MIME, ["ann@example.org", "bob@example.net", "cy@example.org"], { fetchImpl });
  assertEquals(calls.map((c) => c.url), [
    "https://mail.zoho.eu/api/accounts",
    "https://mail.zoho.eu/api/accounts/77/messages/attachments?fileName=a.txt",
    "https://mail.zoho.eu/api/accounts/77/messages",
  ]);
  assertEquals((calls[2].init.headers as Record<string, string>).Authorization, "Zoho-oauthtoken 1000.tok");
  const payload = JSON.parse(String(calls[2].init.body));
  assertEquals(payload.fromAddress, "me@example.com");
  assertEquals(payload.toAddress, "ann@example.org,bob@example.net");
  assertEquals(payload.ccAddress, "cy@example.org");
  assertEquals(payload.bccAddress, undefined);
  assertEquals(payload.attachments, [{ storeName: "s", attachmentPath: "p", attachmentName: "a.txt" }]);
});

Deno.test("zohoRestSend maps a 401 to the reconnect sentinel", async () => {
  const fetchImpl = (() => Promise.resolve(new Response("{}", { status: 401 }))) as unknown as typeof fetch;
  await assertRejects(
    () => zohoRestSend(row({ id: "send-2" }), "1000.tok", MIME, ["ann@example.org"], { fetchImpl }),
    Error,
    "imap_auth_failed",
  );
});
