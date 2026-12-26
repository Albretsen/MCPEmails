// Test support: the real mcp-server request handler as mcp-inbox loads it,
// against the fake database of http-harness-fake.ts and a fake Microsoft Graph.
// The surface flag is on this test file's own globalThis, set before index.ts
// is evaluated. Nothing in the function imports this file.

import { encryptForStorage } from "../mcp-server/storage-crypto.ts";
import { loadInboxHandler } from "./app.ts";

const harness = loadInboxHandler(undefined, () => import("../mcp-server/http-harness-fake.ts"));
await harness;
export const { dashboardKey, handleRequest, INBOX, KEY_ID, OWNER, rpc, run, world, WORKSPACE } = await import(
  "../mcp-server/http-harness-fake.ts"
);
type Row = Record<string, unknown>;

export const URL_WEB = "http://edge.example.test/mcp-inbox/web";
export const TOKEN = "mcpi_" + "a".repeat(64);
export const SCOPES = ["read:email", "manage:drafts", "manage:folders", "send:email", "delete:email"];
const ENV = {
  APP_URL: "https://mcpemails.com", ENCRYPTION_KEY: "5a".repeat(32), OUTLOOK_CLIENT_ID: "id", OUTLOOK_CLIENT_SECRET: "x",
};
Deno.env.set("ENCRYPTION_KEY", ENV.ENCRYPTION_KEY);
const token = await encryptForStorage("graph-token");

export const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`;
const mailbox = (n: number, address: string, overrides: Row = {}): Row => ({
  ...world().inboxes[0],
  id: id(n), email_address: address, display_name: address.split("@")[0], provider: "outlook", service: "outlook",
  imap_host: null, imap_password: null, oauth_access_token: token, oauth_refresh_token: token,
  oauth_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(), parked_at: null, signature_enabled: false, ...overrides,
});
const imap = (host: string, password: string | null) => ({ provider: "imap", service: null, imap_host: host, imap_password: password });

/** Granted and signed in on the provider's page: the only three this connection may use. */
export const outlook = mailbox(1, "outlook@example.com");
export const fastmail = mailbox(2, "fastmail@example.com", { ...imap("imap.fastmail.com", null), service: "fastmail" });
export const zoho = mailbox(3, "zoho@example.com", { ...imap("imappro.zoho.eu", null), service: "zoho" });
/** Granted, but connected with a password since. */
export const withPassword = mailbox(4, "stored-password@example.com", imap("imap.fastmail.com", token));
/** Signed in on Microsoft's page, but not part of the grant. */
export const notGranted = mailbox(5, "not-granted@example.com");
/** In the grant, but Gmail: never a mailbox of this endpoint. */
export const gmail = mailbox(6, "gmail@example.com", { provider: "gmail", service: "gmail" });
export const INBOXES = [outlook, fastmail, zoho, withPassword, notGranted, gmail];
export const ALLOWED = [outlook, fastmail, zoho].map((row) => String(row.id));
export const GRANT = [outlook, fastmail, zoho, withPassword, gmail].map((row) => String(row.id));

export const inboxKey = (overrides: Row = {}): Row =>
  dashboardKey({
    name: "OAuth: Claude", key_prefix: "mcpi_aaa", scopes: SCOPES, inbox_ids: GRANT, directory_grant: GRANT, ...overrides,
  });

export type Graph = (path: string, init: { method: string; body: string | null }) => Response | null;
export type Db = (target: string, init: { method: string; query: URLSearchParams }) => Response | null;
let graph: Graph = () => null;
let db: Db = () => null;
export const sent: { method: string; path: string }[] = [];

const database = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url ?? String(input));
  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  if (url.hostname === "graph.microsoft.com" || url.hostname === "login.microsoftonline.com") {
    const path = url.pathname.replace(/^\/v1\.0/, "");
    sent.push({ method, path });
    return Promise.resolve(graph(path, { method, body: typeof init?.body === "string" ? init.body : null }) ??
      Response.json({ error: { code: "generalException", message: "no answer" } }, { status: 500 }));
  }
  if (!url.pathname.startsWith("/rest/v1/")) throw new Error(`unexpected request to ${url.origin}${url.pathname}`);
  const own = db(url.pathname.slice("/rest/v1/".length), { method, query: url.searchParams });
  return own ? Promise.resolve(own) : database(input, init);
}) as typeof fetch;

export interface CallOptions {
  key?: Row | null;
  inboxes?: Row[];
  graph?: Graph;
  db?: Db;
  env?: Record<string, string | null>;
  world?: Row;
  headers?: Record<string, string>;
  token?: string | null;
  url?: string;
  params?: Row;
}

export async function request(method: string, params?: Row, opts: CallOptions = {}) {
  graph = opts.graph ?? (() => null);
  db = opts.db ?? (() => null);
  sent.length = 0;
  const w = world({ key: opts.key === undefined ? inboxKey() : opts.key, inboxes: opts.inboxes ?? INBOXES, ...opts.world });
  return await run(
    w,
    rpc(method, params, { url: opts.url ?? URL_WEB, token: opts.token === undefined ? TOKEN : opts.token, headers: opts.headers }),
    { ...ENV, ...opts.env },
  );
}

/** A tools/call, with its result's text parsed and the operation it was logged under. */
export async function call(name: string, args: Row = {}, opts: CallOptions = {}) {
  const out = await request("tools/call", { name, arguments: args, ...opts.params }, opts);
  const result = out.body?.result;
  const log = out.logs.find((line) => line.args[0] === "[mcp-server] tools/call")?.args[1] as Row | undefined;
  // deno-lint-ignore no-explicit-any
  const answer: any = result ? JSON.parse(result.content[0].text) : null;
  return { ...out, result, answer, log };
}
