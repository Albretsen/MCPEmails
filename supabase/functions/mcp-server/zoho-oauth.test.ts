import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ImapClient } from "./imap-client.ts";
import { saslXoauth2Token, xoauth2AccessToken, xoauth2Credential } from "./imap-xoauth2.ts";
import {
  addressesOf,
  baseSubject,
  classifyZohoTokenResponse,
  isZohoOAuthInbox,
  normalizeMsgId,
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

// -- Replies and the real Message-ID ---------------------------------------------

const REPLY_MIME = [
  "From: Me <me@example.com>",
  "To: Ann <ann@example.org>",
  'Subject: Re: "Plan" for Q1',
  "Message-ID: <ours-1@mcpemails.com>",
  "In-Reply-To: <orig-1@example.org>",
  "References: <older@example.org> <orig-1@example.org>",
  "MIME-Version: 1.0",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Sounds good.",
  "",
].join("\r\n");

const ZOHO_SENT_ID = "<1a23b416b1a.cc7cd152114230.2601663989927506696@example.com>";

/** A Zoho stub: one account, search hits, per-message headers, and a send answer. */
function zohoStub(opts: {
  hits?: { messageId: string; folderId: string }[];
  headers?: Record<string, string>;
  replyStatus?: number;
  sendAnswer?: Record<string, unknown>;
  folders?: Record<string, unknown>[];
}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = ((url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const answer = opts.sendAnswer ?? { messageId: "555", mailId: ZOHO_SENT_ID };
    if (url.endsWith("/api/accounts")) {
      return Promise.resolve(Response.json({ data: [{ accountId: "77", primaryEmailAddress: "me@example.com" }] }));
    }
    if (url.includes("/attachments?")) {
      return Promise.resolve(Response.json({ data: { storeName: "s", attachmentPath: "p", attachmentName: "a.txt" } }));
    }
    if (url.includes("/messages/search?")) {
      return Promise.resolve(Response.json({ data: opts.hits ?? [] }));
    }
    const header = url.match(/\/folders\/([^/]+)\/messages\/([^/]+)\/header\?raw=false$/);
    if (header) {
      const id = opts.headers?.[header[2]];
      if (!id) return Promise.resolve(new Response("{}", { status: 404 }));
      return Promise.resolve(
        Response.json({ data: { headerContent: { "Message-Id": [id], Subject: ["x"] }, messageId: header[2] } }),
      );
    }
    if (url.endsWith("/api/accounts/77/folders")) {
      return Promise.resolve(Response.json({ data: opts.folders ?? [] }));
    }
    if (/\/messages\/\d+$/.test(url)) {
      const status = opts.replyStatus ?? 200;
      return Promise.resolve(
        status === 200
          ? Response.json({ status: { code: 200 }, data: answer })
          : Response.json({ status: { code: status, description: "Invalid message" } }, { status }),
      );
    }
    if (url.endsWith("/api/accounts/77/messages")) {
      return Promise.resolve(Response.json({ status: { code: 200 }, data: answer }));
    }
    return Promise.resolve(new Response("{}", { status: 500 }));
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

Deno.test("the outgoing fields carry the MIME's In-Reply-To; subjects lose their reply prefixes", () => {
  assertEquals(zohoOutgoingFromMime(REPLY_MIME, ["ann@example.org"]).inReplyTo, "<orig-1@example.org>");
  assertEquals(zohoOutgoingFromMime(MIME, ["ann@example.org"]).inReplyTo, null);
  assertEquals(baseSubject("Re: AW: Fwd: Plan"), "Plan");
  assertEquals(baseSubject("RE[2]: Plan: phase 1"), "Plan: phase 1");
  assertEquals(normalizeMsgId("abc@x.io"), "<abc@x.io>");
  assertEquals(normalizeMsgId(" <abc@x.io> "), "<abc@x.io>");
  assertEquals(normalizeMsgId("no id"), null);
  assertEquals(normalizeMsgId(42), null);
});

Deno.test("a reply finds Zoho's id of the original by Message-ID and goes to the reply endpoint", async () => {
  const { calls, fetchImpl } = zohoStub({
    hits: [{ messageId: "901", folderId: "10" }, { messageId: "902", folderId: "11" }],
    headers: { "901": "<other@example.org>", "902": "<ORIG-1@example.org>" },
  });
  const out = await zohoRestSend(row({ id: "reply-1" }), "tok", REPLY_MIME, ["ann@example.org"], {
    fetchImpl,
    now: () => 1_700_000_000_000,
  });
  assertEquals(out, { messageId: ZOHO_SENT_ID, zohoMessageId: "555", inReplyTo: "<orig-1@example.org>", threaded: true });
  const search = new URL(calls[1].url);
  assertEquals(search.pathname, "/api/accounts/77/messages/search");
  assertEquals(search.searchParams.get("searchKey"), 'subject:"Plan for Q1"');
  assertEquals(search.searchParams.get("receivedTime"), "1700000060000");
  assertEquals(calls.map((c) => c.url).slice(2), [
    "https://mail.zoho.eu/api/accounts/77/folders/10/messages/901/header?raw=false",
    "https://mail.zoho.eu/api/accounts/77/folders/11/messages/902/header?raw=false",
    "https://mail.zoho.eu/api/accounts/77/messages/902",
  ]);
  const payload = JSON.parse(String(calls[4].init.body));
  assertEquals(payload.action, "reply");
  assertEquals(payload.toAddress, "ann@example.org");
  assertEquals(payload.subject, 'Re: "Plan" for Q1');
});

Deno.test("a reply whose original Zoho cannot find goes out as a plain send, marked unthreaded", async () => {
  const events: string[] = [];
  const { calls, fetchImpl } = zohoStub({ hits: [{ messageId: "901", folderId: "10" }], headers: { "901": "<other@x>" } });
  const out = await zohoRestSend(row({ id: "reply-2" }), "tok", REPLY_MIME, ["ann@example.org"], {
    fetchImpl,
    log: (e) => events.push(e),
  });
  assertEquals(out.threaded, false);
  assertEquals(out.messageId, ZOHO_SENT_ID);
  assertEquals(calls.at(-1)!.url, "https://mail.zoho.eu/api/accounts/77/messages");
  assertEquals(JSON.parse(String(calls.at(-1)!.init.body)).action, undefined);
  assertEquals(events, ["zoho_reply_original_not_found"]);
});

Deno.test("a 4xx from the reply endpoint falls back to a plain send; a 5xx does not send twice", async () => {
  const found = { hits: [{ messageId: "902", folderId: "11" }], headers: { "902": "<orig-1@example.org>" } };
  const refused = zohoStub({ ...found, replyStatus: 400 });
  const out = await zohoRestSend(row({ id: "reply-3" }), "tok", REPLY_MIME, ["ann@example.org"], {
    fetchImpl: refused.fetchImpl,
  });
  assertEquals(out.threaded, false);
  assertEquals(refused.calls.slice(-2).map((c) => c.url), [
    "https://mail.zoho.eu/api/accounts/77/messages/902",
    "https://mail.zoho.eu/api/accounts/77/messages",
  ]);

  const broken = zohoStub({ ...found, replyStatus: 502 });
  await assertRejects(
    () => zohoRestSend(row({ id: "reply-4" }), "tok", REPLY_MIME, ["ann@example.org"], { fetchImpl: broken.fetchImpl }),
    Error,
    "Zoho Mail refused the reply",
  );
  assert(!broken.calls.some((c) => c.url.endsWith("/api/accounts/77/messages")), "no second, plain send");
});

Deno.test("a new message is a plain send and returns the Message-ID Zoho stamped", async () => {
  const { calls, fetchImpl } = zohoStub({ sendAnswer: { messageId: 555, mailId: ZOHO_SENT_ID.slice(1, -1) } });
  const out = await zohoRestSend(row({ id: "send-3" }), "tok", MIME, ["ann@example.org"], { fetchImpl });
  assertEquals(out, { messageId: ZOHO_SENT_ID, zohoMessageId: "555", inReplyTo: null, threaded: null });
  assert(!calls.some((c) => c.url.includes("/search?")), "no original lookup for a new message");
});

Deno.test("without mailId in the answer, the Message-ID is read from the Sent copy's headers", async () => {
  const { calls, fetchImpl } = zohoStub({
    sendAnswer: { messageId: "555" },
    folders: [{ folderId: "1", folderType: "Inbox" }, { folderId: "2", folderType: "Sent" }],
    headers: { "555": ZOHO_SENT_ID },
  });
  const out = await zohoRestSend(row({ id: "send-4" }), "tok", MIME, ["ann@example.org"], { fetchImpl });
  assertEquals(out.messageId, ZOHO_SENT_ID);
  assertEquals(calls.at(-1)!.url, "https://mail.zoho.eu/api/accounts/77/folders/2/messages/555/header?raw=false");

  const blind = zohoStub({ sendAnswer: {} });
  const unknown = await zohoRestSend(row({ id: "send-5" }), "tok", MIME, ["ann@example.org"], {
    fetchImpl: blind.fetchImpl,
  });
  assertEquals(unknown.messageId, null);
});
