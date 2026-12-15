import { assert, assertFalse } from "jsr:@std/assert@1";

async function boot() {
  const env = {
    MCP_EU_CORE: "1", MCP_EU_DIRECT: "1", MCP_EU_ATTACHMENTS: "1",
    MCP_INTROSPECTION_ONLY: "1", MCP_SERVER_NO_LISTEN: "1",
    APP_ENV: "staging", APP_URL: "https://staging.mcpemails.com",
    SUPABASE_URL: "http://backend:8080",
  };
  const before = [...Object.keys(env), "SB_REGION"].map(k => [k, Deno.env.get(k)] as const);
  try {
    Deno.env.delete("SB_REGION");
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    return await import("./index.ts");
  } finally {
    for (const [name, value] of before) {
      if (value == null) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
}
const { handleToolsList } = await boot();

Deno.test("direct staging allows upload slots without advertising shared file fetch or cloud export", async () => {
  for (const name of ["OAuth: Claude", "OAuth: ChatGPT"]) {
    const listed = await handleToolsList({ jsonrpc: "2.0", id: 1, method: "tools/list" }, 1, {
      id: crypto.randomUUID(), workspace_id: crypto.randomUUID(), name, key_prefix: "mcpe_test", key_hash: "",
      scopes: ["read:email", "manage:drafts"], inbox_ids: null, expires_at: null, last_used_at: null,
      deleted_at: null, created_at: new Date().toISOString(),
    });
    const json = JSON.stringify(listed.result);
    if (name === "OAuth: Claude") assert(json.includes("upload_link") && json.includes("upload_id"));
    assertFalse(json.includes("email_save_to_cloud") || json.includes("openai/fileParams"));
    for (const tool of (listed.result as { tools: { inputSchema: { properties?: object } }[] }).tools) {
      assertFalse(Object.hasOwn(tool.inputSchema.properties ?? {}, "files"));
    }
  }
});
