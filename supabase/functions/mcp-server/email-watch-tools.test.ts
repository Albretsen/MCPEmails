import { assert, assertEquals } from "jsr:@std/assert@1";
import { operationAccess } from "./mailbox-access.ts";

// Load the real registry and scope gate. No mailbox or database calls.
const env = {
  APP_ENV: "staging",
  APP_URL: "https://staging.mcpemails.com",
  MCP_INTROSPECTION_ONLY: "1",
  MCP_SERVER_NO_LISTEN: "1",
};
const before = Object.keys(env).map((k) => [k, Deno.env.get(k)] as const);
for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
const { handleToolsCall, toolsForListing, validateInputSchema } = await import("./index.ts");
for (const [k, v] of before) {
  if (v === undefined) Deno.env.delete(k);
  else Deno.env.set(k, v);
}

const id = crypto.randomUUID();
const scopes = ["read:email", "manage:automations"];
const key = {
  id, workspace_id: crypto.randomUUID(), created_by: crypto.randomUUID(),
  name: "Test key", key_hash: "", key_prefix: "fixture", expires_at: null, last_used_at: null,
  created_at: new Date().toISOString(), deleted_at: null, scopes, inbox_ids: null,
};
const writes = ["create", "pause", "resume", "ack", "delete"];
function list(granted = scopes, perOperation = false) {
  return toolsForListing({ ...key, scopes: granted }, perOperation).filter((t) => t.name.startsWith("email_watch"));
}

Deno.test("watch tools split reads from writes and split every write for OpenAI", () => {
  assertEquals(list().map(t => t.name), ["email_watch_list", "email_watch"]);
  assertEquals(list(["read:email"]).map(t => t.name), ["email_watch_list"]);
  assertEquals(list(["manage:automations"]), []);
  assertEquals(list(["search:email"], true), []);
  assertEquals(list(scopes, true).map(t => t.name), ["email_watch_list", ...writes.map(a => "email_watch_" + a)]);
  for (const tool of list(scopes, true)) {
    assertEquals(tool.annotations?.readOnlyHint, tool.name === "email_watch_list");
    assertEquals(operationAccess(tool.name), "read");
    assert(!("action" in (tool.inputSchema.properties as Record<string, unknown>)));
  }
  assert(!toolsForListing({ ...key, directory_grant: [id] }).some(t => t.name.startsWith("email_watch")));
});

Deno.test("watch schemas require valid filters, IDs and page bounds, and reject misplaced arguments", () => {
  const [read, write] = list();
  const valid = (args: Record<string, unknown>) => validateInputSchema(write.inputSchema, args).length === 0;
  assert(valid({ action: "create", inbox_id: id, from: "test@example.com", subject: "Bill", has_attachment: true }));
  assert(valid({ action: "ack", watch_id: id, item_ids: [id] }));
  for (const invalid of [
    { action: "create", raw: "x" }, { action: "create", from: "x" },
    { action: "create", subject: "x".repeat(201) }, { action: "create", has_attachment: "yes" },
    { action: "delete" }, { action: "ack", watch_id: id }, { action: "ack", watch_id: id, item_ids: [] },
    { action: "ack", watch_id: id, item_ids: Array(11).fill(id) }, { action: "resume", watch_id: id, subject: "x" },
  ]) assert(!valid(invalid));
  assertEquals(validateInputSchema(read.inputSchema, { watch_id: id, extract: true, after_item_id: id }), []);
  for (const invalid of [{ extract: true }, { after_item_id: id }, { watch_id: "x" }, { limit: 1 }, { watch_id: id, limit: 11 }, { watch_id: id, limit: 0 }]) {
    assert(validateInputSchema(read.inputSchema, invalid).length > 0);
  }
});

Deno.test("a cached watch tool cannot bypass either required scope or the directory restriction", async () => {
  async function denied(name: string, args: Record<string, unknown>, granted: string[], directory = false) {
    const response = await handleToolsCall(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
      1, { ...key, scopes: granted, directory_grant: directory ? [id] : null }, { userAgent: null },
    );
    assert("error" in response);
    return response.error;
  }
  for (const action of writes) {
    assertEquals((await denied("email_watch", { action }, ["read:email"])).code, -32004);
    assertEquals((await denied("email_watch_" + action, {}, ["manage:automations"])).code, -32004);
  }
  assertEquals((await denied("email_watch_list", {}, ["manage:automations"])).code, -32004);
  assertEquals((await denied("email_watch_list", {}, scopes, true)).code, -32602);
});

Deno.test("both spellings reach the same credential-scoped queue and accept a no-argument list", async () => {
  const original = globalThis.fetch;
  const requests: URL[] = [];
  globalThis.fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith("/email_watches")) requests.push(url);
    return Promise.resolve(Response.json([]));
  };
  try {
    async function call(name: string, args?: Record<string, unknown>) {
      const response = await handleToolsCall(
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
        1, key, { userAgent: null },
      );
      assert("result" in response);
      return response.result as { structuredContent?: { watches: unknown[] }; _meta?: { code: string } };
    }
    assertEquals((await call("email_watch_list")).structuredContent?.watches, []);
    for (const action of ["pause", "resume", "delete", "ack"]) {
      const args = { watch_id: id, ...(action === "ack" ? { item_ids: [id] } : {}) };
      assertEquals((await call("email_watch", { ...args, action }))._meta?.code, "watch_not_found");
      assertEquals((await call("email_watch_" + action, args))._meta?.code, "watch_not_found");
    }
    assertEquals(requests.length, 9);
    for (const url of requests) {
      assertEquals(url.searchParams.get("api_key_id"), "eq." + id);
      assertEquals(url.searchParams.get("workspace_id"), "eq." + key.workspace_id);
    }
  } finally {
    globalThis.fetch = original;
  }
});
