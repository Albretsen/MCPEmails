import { deepStrictEqual as assertEquals, ok as assert } from "node:assert/strict";
import { API_KEY, runTool } from "./provider-call-harness.ts";
import { reviewCardToolMeta } from "./mcp-app-resources.ts";

// The provider harness loads the production listing path with a fake database.
const { handleToolsList } = await import("./index.ts");

Deno.test("OpenAI's catalog scan and a writer get the same serialized card descriptors", async () => {
  const list = async (scopes: string[]) => {
    const key = {
      ...API_KEY,
      name: "OAuth: ChatGPT",
      expires_at: "2099-01-01T00:00:00Z",
      scopes,
    };
    const { value } = await runTool(
      {},
      () => { throw new Error("Discovery must not call a mail provider"); },
      () => handleToolsList({ jsonrpc: "2.0", method: "tools/list", id: 1 }, 1, key),
    );
    const { tools } = value.result as { tools: { name: string; _meta?: { ui?: unknown } }[] };
    return new Map(tools.map((tool) => [tool.name, tool._meta?.ui]));
  };
  const read = ["read:email", "search:email", "openid", "email"];
  const scan = await list(read);
  assertEquals(scan.get("draft_create"), reviewCardToolMeta().ui);
  assert(scan.has("draft_editor_save"));
  assertEquals(scan, await list([...read, "manage:drafts", "send:email", "manage:folders"]));
});
