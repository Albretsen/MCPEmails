// End-to-end tests of the HTTP handler against an in-memory PostgREST fake.
//   deno test --allow-env --allow-read=../..

import { assert, assertEquals, assertFalse, assertMatch, assertStringIncludes } from "jsr:@std/assert@1";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import type { RestClient } from "./rest.ts";
import { createStore, SEED_WORKSPACE_ID } from "./store.ts";

type Row = Record<string, unknown>;

/** Just enough PostgREST for the admin's queries: eq/is filters, POST, PATCH. */
function fakeRest(tables: Record<string, Row[]>): RestClient & { calls: string[] } {
  const calls: string[] = [];
  const parse = (path: string) => {
    const [table, query = ""] = path.split("?");
    const filters = [...new URLSearchParams(query)].filter(([k]) =>
      !["select", "order", "limit", "offset", "on_conflict"].includes(k)
    );
    const match = (row: Row) =>
      filters.every(([col, cond]) => {
        const [op, ...rest] = cond.split(".");
        const value = rest.join(".");
        if (op === "eq") return String(row[col]) === value;
        if (op === "neq") return String(row[col]) !== value;
        if (op === "is") return value === "null" ? row[col] == null : true;
        return true;
      });
    return { table, rows: tables[table] ??= [], match };
  };
  return {
    calls,
    request<T>(path: string, init: RequestInit = {}): Promise<T> {
      calls.push(`${init.method ?? "GET"} ${path}`);
      const { rows, match } = parse(path);
      const body = init.body ? JSON.parse(String(init.body)) : null;
      if (path.startsWith("rpc/")) return Promise.resolve({} as T);
      if (init.method === "POST") {
        rows.push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), deleted_at: null, ...body });
        return Promise.resolve(null as T);
      }
      if (init.method === "PATCH") {
        const hit = rows.filter(match);
        hit.forEach((r) => Object.assign(r, body));
        return Promise.resolve(hit as T);
      }
      return Promise.resolve(rows.filter(match) as T);
    },
    count: (path) => Promise.resolve(parse(path).rows.filter(parse(path).match).length),
    deleteCounting: () => Promise.resolve(0),
  };
}

const INBOX_ID = "11111111-1111-4111-8111-111111111111";

function setup() {
  const rest = fakeRest({
    inboxes: [{
      id: INBOX_ID,
      workspace_id: SEED_WORKSPACE_ID,
      email_address: "ops@example.com",
      display_name: "Ops <team>",
      service: "generic",
      status: "active",
      imap_host: "imap.example.com",
      imap_port: 993,
      smtp_host: "smtp.example.com",
      smtp_port: 465,
      imap_password: "old-cipher",
      deleted_at: null,
      created_at: "2026-11-30T10:00:00Z",
    }],
    api_keys: [],
    activity_log: [],
    scheduled_sends: [],
  });
  const config = { ...loadConfig(() => undefined), adminPassword: "s3cret", appUrl: "https://mcp.example.com" };
  const app = createApp({
    config,
    store: createStore(rest, (plain) => Promise.resolve(`enc(${plain})`)),
    maintenance: { last: null },
    brand: { logoSvg: "<svg></svg>", faviconUrl: "data:image/svg+xml;base64," },
    readStatic: (p) =>
      Promise.resolve(p === "app.css" ? { body: new TextEncoder().encode("x"), type: "text/css" } : null),
  });
  return { rest, app };
}

const BASE = "https://mcp.example.com/admin";
const SAME = { origin: "https://mcp.example.com", host: "mcp.example.com" };

function post(path: string, fields: Record<string, string | string[]>, cookie = "", headers = SAME) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const one of [v].flat()) body.append(k, one);
  return new Request(BASE + path, { method: "POST", body, headers: { ...headers, cookie } });
}

async function signIn(app: (r: Request) => Promise<Response>): Promise<string> {
  const res = await app(post("/login", { username: "admin", password: "s3cret" }));
  assertEquals(res.status, 303);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

Deno.test("pages need a session; the login form is password-manager friendly", async () => {
  const { app } = setup();
  const res = await app(new Request(BASE + "/"));
  assertEquals([res.status, res.headers.get("location")], [303, "/admin/login"]);
  const login = await (await app(new Request(BASE + "/login"))).text();
  assertStringIncludes(login, 'autocomplete="username"');
  assertStringIncludes(login, 'autocomplete="current-password"');
  assertEquals((await app(post("/login", { username: "admin", password: "bad" }))).status, 401);
});

Deno.test("cookie flags, and the proxy-stripped path works too", async () => {
  const { app } = setup();
  const res = await app(post("/login", { username: "admin", password: "s3cret" }));
  assertMatch(res.headers.get("set-cookie") ?? "", /HttpOnly; Secure; SameSite=Strict/);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  const stripped = await app(new Request("https://mcp.example.com/", { headers: { cookie } }));
  assertEquals(stripped.status, 200);
});

Deno.test("home lists inboxes with escaped data and strict security headers", async () => {
  const { app } = setup();
  const cookie = await signIn(app);
  const res = await app(new Request(BASE + "/", { headers: { cookie } }));
  const body = await res.text();
  assertStringIncludes(body, "ops@example.com");
  assertStringIncludes(body, "Ops &lt;team&gt;");
  assertStringIncludes(res.headers.get("content-security-policy") ?? "", "script-src 'self'");
  assertFalse(body.includes("onsubmit="), "no inline handlers");
});

Deno.test("cross-site POSTs are refused", async () => {
  const { app } = setup();
  const cookie = await signIn(app);
  const res = await app(
    post("/key/create", { name: "x" }, cookie, { origin: "https://evil.example", host: "mcp.example.com" }),
  );
  assertEquals(res.status, 403);
});

Deno.test("a key is created once, shown once, stored hashed, and editable", async () => {
  const { app, rest } = setup();
  const cookie = await signIn(app);
  const res = await app(
    post("/key/create", { name: "ci", scopes: ["read:email", "bogus"], inboxes: INBOX_ID }, cookie),
  );
  const page = await res.text();
  const key = page.match(/mcpe_[0-9a-f]{64}/)?.[0];
  assert(key, "the plain key is on the page");
  const keys = await rest.request<Row[]>("api_keys");
  assertEquals(keys.length, 1);
  assertEquals(keys[0].scopes, ["read:email"]);
  assertEquals(keys[0].inbox_ids, [INBOX_ID]);
  assertFalse(JSON.stringify(keys[0]).includes(key), "only the hash is stored");

  const id = String(keys[0].id);
  const upd = await app(post("/key/update", { id, name: "ci2", expires_on: "2027-01-31" }, cookie));
  assertEquals(upd.status, 303);
  assertEquals(keys[0].name, "ci2");
  assertEquals(
    keys[0].scopes?.toString(),
    "read:email,send:email,manage:folders,delete:email,manage:drafts,manage:contacts,schedule:email",
  );
  assertEquals(keys[0].inbox_ids, null);
  assertEquals(keys[0].expires_at, "2027-01-31T23:59:59.000Z");
});

Deno.test("editing an inbox keeps the password unless a new one is given", async () => {
  const { app, rest } = setup();
  const cookie = await signIn(app);
  const fields = { id: INBOX_ID, imap_host: "imap2.example.com", imap_port: "143", service: "yahoo" };
  await app(post("/inbox/update", fields, cookie));
  const [inbox] = await rest.request<Row[]>("inboxes");
  assertEquals([inbox.imap_host, inbox.imap_port, inbox.service, inbox.imap_password], [
    "imap2.example.com",
    143,
    "yahoo",
    "old-cipher",
  ]);
  await app(post("/inbox/update", { ...fields, password: "new pass " }, cookie));
  assertEquals(inbox.imap_password, "enc(new pass )");
});

Deno.test("disconnecting soft-deletes and erases the stored password", async () => {
  const { app, rest } = setup();
  const cookie = await signIn(app);
  const res = await app(post("/inbox/disconnect", { id: INBOX_ID }, cookie));
  assertStringIncludes(res.headers.get("location") ?? "", "flash=inboxDisconnected");
  const [inbox] = await rest.request<Row[]>("inboxes");
  assert(inbox.deleted_at);
  assertEquals(inbox.imap_password, null);
});

Deno.test("flash messages come from the dictionary, not from the URL", async () => {
  const { app } = setup();
  const cookie = await signIn(app);
  const body = await (await app(new Request(BASE + "/?flash=keyRevoked&v=<b>x</b>", { headers: { cookie } }))).text();
  assertStringIncludes(body, "Key &lt;b&gt;x&lt;/b&gt; revoked.");
  const other = await (await app(new Request(BASE + "/?flash=anything&v=hi", { headers: { cookie } }))).text();
  assertFalse(other.includes('class="flash'));
});

Deno.test("static assets are public and limited to known files", async () => {
  const { app } = setup();
  assertEquals((await app(new Request(BASE + "/static/app.css"))).status, 200);
  assertEquals((await app(new Request(BASE + "/static/main.ts"))).status, 404);
});
