import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { restrictDiagnostics } from "./core-diagnostics.ts";

async function bootCore() {
  const env = {
    MCP_EU_CORE: "1",
    MCP_INTROSPECTION_ONLY: "1",
    MCP_SERVER_NO_LISTEN: "1",
    MCP_FILES_EXTENSION: "1",
    FILES_REQUEST_STATE_SECRET: "a".repeat(40),
    APP_URL: "https://mail.invalid",
  };
  const before = Object.keys(env).map((key) => [key, Deno.env.get(key)] as const);
  try {
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    return await import("./index.ts");
  } finally {
    for (const [key, value] of before) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}
const { handleToolsList, dispatchExecutor } = await bootCore();
const { policy, stagingPolicy } = await import("./staging-region.ts");
const { composeSignatureBlocks } = await import("./signature-compose.ts");

function key(name: string) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    workspace_id: "22222222-2222-4222-8222-222222222222",
    name,
    key_prefix: "mcpe_test",
    key_hash: "",
    scopes: ["read:email", "send:email", "manage:drafts"],
    inbox_ids: null,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    last_used_at: null,
    deleted_at: null,
    created_at: new Date().toISOString(),
  };
}

Deno.test("local EU core restricts features without claiming hosted regional execution", () => {
  assert(policy.restricted && policy.allowed && !policy.staging);
  assert(stagingPolicy("staging", "https://staging.mcpemails.com", "eu-central-1").restricted);
  assertFalse(stagingPolicy("production", "https://mcpemails.com", "us-east-1").restricted);
});

Deno.test("both MCP listings omit Storage paths and cloud save but retain ordinary attachment tools", async () => {
  for (const name of ["OAuth: Claude", "OAuth: ChatGPT"]) {
    const listed = await handleToolsList({ jsonrpc: "2.0", id: 1, method: "tools/list" }, 1, key(name));
    const json = JSON.stringify(listed.result);
    assertFalse(/upload_link|upload_id|email_save_to_cloud/.test(json), name);
    assertFalse(/openai\/fileParams|goes in files instead/.test(json), name);
    for (const tool of (listed.result as { tools: { name: string; inputSchema: { properties?: Record<string, unknown> } }[] }).tools) {
      assertFalse(Object.hasOwn(tool.inputSchema.properties ?? {}, "files"), tool.name);
    }
    assert(json.includes("source_message_id") && json.includes("mime_type"), name);
  }
});

Deno.test("cached tools and webmail executor calls cannot mint or use a slot or export mail", async () => {
  for (const op of ["draft_upload_link", "email_save_to_cloud", "draft_create", "email_send", "email_forward"]) {
    const args = ["draft_upload_link", "email_save_to_cloud"].includes(op) ? {} : { attachments: [{ upload_id: "old" }] };
    const outcome = await dispatchExecutor(op, args, key("OAuth: Claude"));
    assertEquals(outcome?.logErrorCode, "eu_core_unavailable");
  }
});

Deno.test("newly composed signatures retain text and formatting without fetching or referencing old logos", () => {
  const signature = composeSignatureBlocks({
    signature_enabled: true, signature_html: '<b>Team</b><img src="https://cdn.invalid/logo.png">',
  });
  assertEquals(signature?.html, "<b>Team</b>");
});

Deno.test("diagnostics retain closed event codes without values or raw provider exceptions", () => {
  const values: unknown[][] = [];
  const write = (...args: unknown[]) => { values.push(args); };
  const test = { log: write, debug: write, info: write, trace: write, warn: write, error: write };
  restrictDiagnostics(test);
  test.log("[mcp-server] tools/list", { key_id: "private" });
  test.warn("[mcp-server] secret", "text");
  test.error(new Error("opaque"));
  assertEquals(values, [["[mcp-server] tools/list"], ["[mcp-server] diagnostic_redacted"], ["diagnostic_redacted"]]);
});

Deno.test("the protected attachment skill describes live files without offering signed slots", async () => {
  const { skillResourceReadResult } = await import("./skills.ts");
  const skill = JSON.stringify(skillResourceReadResult("skill://attachments/SKILL.md"));
  assert(skill.includes("source_message_id"));
  assertFalse(skill.includes("upload_link"));
});

Deno.test("cached ChatGPT draft and compose tools cannot download remote files on restricted deployments", async () => {
  for (const op of ["draft_create", "draft_reply", "draft_update", "email_send", "email_reply", "email_forward"]) {
    const file = { download_url: "https://example.invalid/attachment", file_id: "test" };
    for (const files of [file, [file]]) {
      const outcome = await dispatchExecutor(op, { files }, key("OAuth: ChatGPT"));
      assertEquals(outcome?.logErrorCode, "eu_core_unavailable", op);
    }
  }
});
