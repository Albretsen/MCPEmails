// ---------------------------------------------------------------------------
// A selector that names no usable inbox, through the real executors.
//
// The fake PostgREST here APPLIES the filters the resolver sends (workspace,
// deleted, parked, status, allow-list, address): the point of these tests is
// which inboxes an answer may name, and a fake that ignored filters would pass
// whatever the resolver asked for. Every address is invented.
//
// Run: HOST_GUARD_SKIP_NETWORK_TESTS=1 deno test --node-modules-dir=none \
//        --allow-read --allow-env supabase/functions/mcp-server/inbox-not-found.test.ts
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { inboxSelectorAuditDetails } from "./inbox-not-found.ts";

type Row = Record<string, unknown>;

const DB = "http://supabase.inbox-not-found.invalid";
const WS = "11111111-1111-4111-8111-111111111111";
const OTHER_WS = "22222222-2222-4222-8222-222222222222";
const USER = "99999999-9999-4999-8999-999999999999";
const A = "aaaaaaaa-1111-4111-8111-111111111111";
const B = "bbbbbbbb-2222-4222-8222-222222222222";
const LOGIN = "login@person.example.net";

const inbox = (id: string, email_address: string, over: Row = {}): Row => ({
  id, email_address, workspace_id: WS, display_name: null, provider: "imap", status: "active",
  last_error: null, deleted_at: null, parked_at: null, created_at: "2026-01-01T00:00:00Z",
  imap_host: "imap.host.invalid", imap_password: "x", smtp_host: "smtp.host.invalid", ...over,
});
const ONE = [inbox(A, "work@firm.example.net")];
const TWO = [...ONE, inbox(B, "home@house.example.net")];

let tables: Record<string, Row[]> = {};
let failInboxReads = 0;
let sawOutside: string[] = [];

/** `eq.` / `is.null` / `not.is.null` / `in.(…)` / `ilike.` as PostgREST reads them. */
function matches(row: Row, column: string, filter: string): boolean {
  const value = row[column] ?? null;
  if (filter === "is.null") return value === null;
  if (filter === "not.is.null") return value !== null;
  if (filter.startsWith("eq.")) return String(value) === filter.slice(3);
  if (filter.startsWith("in.(")) {
    return filter.slice(4, -1).split(",").map((s) => s.replace(/^"|"$/g, "")).includes(String(value));
  }
  if (filter.startsWith("ilike.")) {
    return String(value).toLowerCase() === filter.slice(6).replace(/\\(.)/g, "$1").toLowerCase();
  }
  return true;
}

globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const reply = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  if (!url.href.startsWith(`${DB}/rest/v1/`)) {
    sawOutside.push(url.host);
    return reply({ error: "no network in this test" }, 418);
  }
  const table = url.pathname.slice("/rest/v1/".length);
  if ((init?.method ?? "GET") !== "GET") return reply(tables[table] ?? []);
  if (table === "inboxes" && failInboxReads > 0) {
    failInboxReads--;
    return reply({ message: "connection reset" }, 500);
  }
  const rows = (tables[table] ?? []).filter((row) =>
    [...url.searchParams].every(([k, v]) => ["select", "order", "limit", "offset"].includes(k) || matches(row, k, v))
  );
  const single = (new Headers(init?.headers).get("accept") ?? "").includes("vnd.pgrst.object");
  return reply(single ? rows[0] ?? null : rows);
}) as typeof fetch;

const env = { MCP_SERVER_NO_LISTEN: "1", SUPABASE_URL: DB, SUPABASE_SERVICE_ROLE_KEY: "placeholder" };
for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
// Test files share one environment, and index.ts reads this one at import.
Deno.env.delete("MCP_INTROSPECTION_ONLY");

type Outcome = {
  result: { isError?: boolean; content: { text: string }[]; structuredContent?: Row };
  logErrorCode: string | null;
  logErrorDetails?: Row;
};
const server = await import("./index.ts") as unknown as {
  dispatchExecutor(name: string, args: unknown, key: unknown): Promise<Outcome | null>;
};

async function call(tool: string, args: Row, inboxes: Row[], keyOver: Row = {}, extra: Record<string, Row[]> = {}) {
  tables = { inboxes, users: [{ id: USER, email: LOGIN }], ...extra };
  sawOutside = [];
  const key = {
    id: "33333333-3333-4333-8333-333333333333", workspace_id: WS, created_by: USER, name: "k",
    scopes: ["read:email", "write:email", "send:email"], inbox_ids: null, expires_at: null, deleted_at: null, ...keyOver,
  };
  const outcome = await server.dispatchExecutor(tool, args, key);
  assert(outcome);
  assertEquals(sawOutside, [], "no mailbox is ever contacted");
  return { ...outcome, text: outcome.result.content[0].text };
}
const search = (args: Row, inboxes: Row[], keyOver?: Row, extra?: Record<string, Row[]>) =>
  call("email_search", { subject: "invoice", ...args }, inboxes, keyOver, extra);

Deno.test("the user's own login address, one inbox: named, not used, and told what to do", async () => {
  const r = await search({ inbox: LOGIN }, ONE);
  assertEquals(r.logErrorCode, "inbox_not_found");
  assertEquals(r.result.isError, true);
  assertStringIncludes(r.text, `work@firm.example.net — inbox_id: ${A}`);
  assertStringIncludes(r.text, "do not use another in its place");
  assertStringIncludes(r.text, "/dashboard/inboxes");
  assertEquals((r.result.structuredContent!.inboxes as Row[]).map((ib) => ib.inbox_id), [A]);
  assertEquals(r.logErrorDetails, {
    phase: "resolve_inbox", arg: "inbox", input_class: "account_login", usable: 1, needs_reconnect: 0,
  });
});

Deno.test("a send from an unconnected address is refused, never sent from the only inbox", async () => {
  const r = await call("email_send", {
    inbox: "boss@elsewhere.example.net", to: ["a@b.example.net"], subject: "s", body: "b",
  }, ONE);
  assertEquals(r.logErrorCode, "inbox_not_found");
  assertStringIncludes(r.text, "Nothing was done");
});

Deno.test("several inboxes: all are named; one that needs reconnecting is not offered", async () => {
  const r = await search({ inbox: "x@elsewhere.example.net" }, [
    ...TWO, inbox("cccccccc-3333-4333-8333-333333333333", "old@firm.example.net", { status: "error" }),
  ]);
  const content = r.result.structuredContent!;
  assertEquals((content.inboxes as Row[]).length, 2);
  assert(!JSON.stringify(r.result).includes("old@firm"));
  assertStringIncludes(r.text, "Other inboxes here need attention");
  assertEquals([r.logErrorDetails!.usable, r.logErrorDetails!.needs_reconnect], [2, 1]);
});

Deno.test("a removed inbox's id and another account's id get the same answer", async () => {
  const removed = inbox(B, "gone@firm.example.net", { deleted_at: "2026-12-01T00:00:00Z", status: "revoked" });
  const foreign = inbox(B, "gone@firm.example.net", { workspace_id: OTHER_WS });
  const first = await search({ inbox_id: B }, [...ONE, removed]);
  const second = await search({ inbox_id: B }, [...ONE, foreign]);
  assertEquals(first.text, second.text);
  assertEquals(first.logErrorDetails, second.logErrorDetails);
  assertEquals(first.logErrorDetails!.input_class, "uuid");
  assert(!first.text.includes("gone@"));
});

Deno.test("an inbox outside the key (a teammate's private one) is never named, counted or hinted at", async () => {
  // Visibility reaches the resolver as a narrowed inbox_ids (inbox-visibility.ts).
  const narrowed = { inbox_ids: [A] };
  for (const args of [{ inbox: "home@house.example.net" }, { inbox_id: B }]) {
    const hidden = await search(args, TWO, narrowed);
    const absent = await search(args, ONE, narrowed);
    assertEquals(hidden.text, absent.text);
    assertEquals(hidden.result.structuredContent, absent.result.structuredContent);
    assertEquals(hidden.logErrorDetails, absent.logErrorDetails);
    assert(!JSON.stringify(hidden).includes("home@house"));
  }
});

Deno.test("nothing connected: the connect answer, not \"no inbox matches\"", async () => {
  const none = await search({ inbox: LOGIN }, []);
  assertEquals(none.logErrorCode, "no_inbox_connected");
  assertStringIncludes(none.text, "/dashboard/inboxes");
  const broken = await search({ inbox: LOGIN }, [inbox(A, "work@firm.example.net", { status: "error" })]);
  assertEquals(broken.logErrorCode, "inbox_not_found");
  assertStringIncludes(broken.text, "need attention");
  assertEquals(broken.result.structuredContent!.inboxes, []);
});

Deno.test("naming a parked inbox still says parked", async () => {
  const parked = inbox(B, "home@house.example.net", { parked_at: "2026-11-01T00:00:00Z" });
  const r = await search({ inbox: "home@house.example.net" }, [...ONE, parked]);
  assertEquals(r.logErrorCode, "inbox_parked");
});

Deno.test("inbox \"all\": inbox_id \"all\" is offered only where the key may use it", async () => {
  const pro = (rollout: boolean) => ({
    "rpc/workspace_pro_features": [{ plan: "solo", comped_scale: false, rollout_enabled: rollout, public_launch: false }],
  });
  const offered = await search({ inbox: "all" }, TWO, {}, pro(true));
  assertEquals(offered.logErrorDetails!.input_class, "all_keyword");
  assertStringIncludes(offered.text, 'inbox_id "all" to search every inbox');
  assert(!(await search({ inbox: "all" }, TWO, {}, pro(false))).text.includes('"all"'));
  assert(!(await search({ inbox: "all" }, ONE, {}, pro(true))).text.includes('"all"'));
});

Deno.test("a failed lookup says retry, and never claims the mailbox is not connected", async () => {
  failInboxReads = 1;
  const r = await search({ inbox: "work@firm.example.net" }, ONE);
  assertEquals(r.logErrorDetails!.input_class, "accessible_on_recheck");
  assertStringIncludes(r.text, "Retry the same call");
  assert(!r.text.includes("not available"));
  failInboxReads = 3;
  const down = await search({ inbox: "work@firm.example.net" }, ONE);
  assertEquals(down.logErrorCode, "inbox_not_found", "an outage is not \"no mailbox connected\"");
  failInboxReads = 0;
});

Deno.test("contact_search and schedule_list answer an unknown inbox_id the same way", async () => {
  for (const [tool, args] of [["contact_search", { query: "ann" }], ["schedule_list", {}]] as const) {
    const r = await call(tool, { ...args, inbox_id: B }, ONE);
    assertEquals(r.logErrorCode, "inbox_not_found", tool);
    assertStringIncludes(r.text, `inbox_id: ${A}`);
  }
});

Deno.test("each kind of value gets its class, and the value is never in the payload", () => {
  const usable = [
    { id: A, email_address: "Ann.Lee@gmail.com", provider: "gmail", status: "active" },
    { id: B, email_address: "ann@firm.example.net", provider: "imap", status: "active" },
  ];
  const cases: Array<[Row, string, string]> = [
    [{ inbox: "ALL " }, "all_keyword", "inbox"],
    [{ inbox_id: "dddddddd-4444-4444-8444-444444444444" }, "uuid", "inbox_id"],
    [{ inbox: "Work mail" }, "not_an_address", "inbox"],
    [{ inbox: "user@example.com" }, "placeholder", "inbox"],
    [{ inbox: "annlee+x@googlemail.com" }, "address_variant", "inbox"],
    [{ inbox: LOGIN }, "account_login", "inbox"],
    [{ inbox: "bob@firm.example.net" }, "same_domain", "inbox"],
    [{ inbox: "someoneelse@gmail.com" }, "other_address", "inbox"],
    [{ inbox_id: A, inbox: "bob@elsewhere.example.net" }, "other_address", "inbox"],
    [{ inbox_id: A }, "accessible_on_recheck", "inbox_id"],
  ];
  for (const [args, input_class, arg] of cases) {
    const details = inboxSelectorAuditDetails(args, usable, LOGIN);
    assertEquals(details, { phase: "resolve_inbox", arg, input_class, usable: 2, needs_reconnect: 0 } as typeof details);
  }
});
