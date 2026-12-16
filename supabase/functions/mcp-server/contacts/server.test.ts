import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { encryptForStorage } from "../storage-crypto.ts";

const previousEnv = new Map(
  [
    "MCP_INTROSPECTION_ONLY",
    "MCP_SERVER_NO_LISTEN",
    "CONTACTS_ENABLED",
    "APP_URL",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "ENCRYPTION_KEY",
  ].map((name) => [name, Deno.env.get(name)] as const),
);

// Run the real registry and dispatcher with a synthetic PostgREST transport.
// This worker must never issue an external request, even if an env var is set.
Deno.env.delete("MCP_INTROSPECTION_ONLY");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
Deno.env.set("CONTACTS_ENABLED", "true");
Deno.env.set("APP_URL", "https://mcpemails.com");
Deno.env.set("SUPABASE_URL", "https://db.example.invalid");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "placeholder");
Deno.env.set("ENCRYPTION_KEY", "1".repeat(64));
let state: "enabled" | "disabled" | "error" | "paused" = "enabled";
let queries: string[] = [];
const key = {
  id: crypto.randomUUID(),
  workspace_id: crypto.randomUUID(),
  created_by: crypto.randomUUID(),
  name: "Testing",
  scopes: ["read:email"],
  inbox_ids: [crypto.randomUUID()],
  send_inbox_ids: [],
  expires_at: null,
  deleted_at: null,
  created_at: new Date().toISOString(),
  last_used_at: null,
  key_prefix: "mcpe_test",
  key_hash: "",
  card_listed: false,
};
const book = {
  id: crypto.randomUUID(),
  provider: "vcf",
  label: "Test",
  secret: await encryptForStorage(
    JSON.stringify({
      cards: [{ name: "Test", email: "test@example.org" }],
    }),
  ),
};
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.hostname !== "db.example.invalid") {
    throw new Error("Unexpected network call");
  }
  const table = url.pathname.split("/").pop()!;
  queries.push(table);
  let rows: unknown[] = [];
  if (table === "contact_rollout") {
    if (state === "error") {
      return Promise.resolve(
        Response.json({ message: "offline" }, { status: 400 }),
      );
    }
    rows = [{
      enabled: state !== "disabled",
      contact_providers: ["carddav"],
      contact_imports: state !== "paused",
      workspace_ids: [key.workspace_id],
    }];
  }
  if (table === "workspace_members") rows = [{ role: "member" }];
  if (
    table === "address_book_connections" &&
    url.searchParams.get("api_key_id") === "eq." + key.id
  ) rows = [book];
  return Promise.resolve(Response.json(
    req.headers.get("accept")?.includes("vnd.pgrst.object")
      ? rows[0] ?? null
      : rows,
  ));
}) as typeof fetch;
const { handleToolsList, handleToolsCall, dispatchExecutor } = await import(
  "../index.ts"
);

// The real server starts process-wide timers at module load. Restore the
// environment before another suite imports the server with its own settings.
for (const [name, value] of previousEnv) {
  if (value === undefined) Deno.env.delete(name);
  else Deno.env.set(name, value);
}
Deno.test("production contact tools follow current grants and leave the mail catalog unchanged if rollout fails", async () => {
  const original = Deno.env.get("ENCRYPTION_KEY");
  try {
    Deno.env.set("ENCRYPTION_KEY", "1".repeat(64));
    async function list() {
      const response = await handleToolsList(
        { jsonrpc: "2.0", method: "tools/list", id: 1 },
        1,
        key,
      );
      return (response.result as { tools: { name: string }[] }).tools.map((t) =>
        t.name
      );
    }
    const enabled = await list();
    assert(enabled.includes("contact_search"));
    assert(enabled.includes("address_book_search"));
    assert(enabled.includes("contact_resolve"));
    assert(!enabled.includes("contact_confirm"));
    const mail = enabled.filter((n) =>
      n !== "address_book_search" && n !== "contact_resolve"
    );
    const lookup = { query: "Test" };
    const result = await handleToolsCall(
      {
        jsonrpc: "2.0",
        method: "tools/call",
        id: 1,
        params: { name: "contact_resolve", arguments: lookup },
      },
      1,
      key,
      { userAgent: null },
    );
    assert("result" in result);
    const resolved = result.result as { content: { text: string }[] };
    assertEquals(
      JSON.parse(resolved.content[0].text).resolved_email,
      "test@example.org",
    );
    queries = [];
    const denied = await dispatchExecutor("address_book_search", {
      ...lookup,
      inbox_id: crypto.randomUUID(),
    }, key);
    assertEquals(denied?.logStatus, "error");
    assertEquals(queries, []);
    const missing = await dispatchExecutor("address_book_search", {
      ...lookup,
      inbox_id: key.inbox_ids[0],
    }, key);
    assertEquals(missing?.logStatus, "error");
    assert(queries.includes("inboxes"));
    state = "paused";
    assertEquals(await list(), mail);
    assertEquals(
      (await dispatchExecutor("contact_resolve", lookup, key))?.logStatus,
      "error",
    );
    for (const policy of ["disabled", "error"] as const) {
      state = policy;
      queries = [];
      assertEquals(await list(), mail);
      const stale = await handleToolsCall(
        {
          jsonrpc: "2.0",
          method: "tools/call",
          id: 2,
          params: { name: "contact_resolve", arguments: lookup },
        },
        2,
        key,
        { userAgent: null },
      );
      assert("error" in stale && stale.error.code === -32602);
      assert(!queries.includes("address_book_connections"));
    }
  } finally {
    if (original === undefined) Deno.env.delete("ENCRYPTION_KEY");
    else Deno.env.set("ENCRYPTION_KEY", original);
  }
});
