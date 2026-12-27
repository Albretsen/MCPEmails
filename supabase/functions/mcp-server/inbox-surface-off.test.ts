// In the mcp-server function the surface flag is never set, so nothing of the
// OAuth-only endpoint may answer there: neither its tokens nor its texts. Every
// other suite of this folder also runs without the flag.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { dashboardKey, handleRequest, rpc, run, TOKEN, world } from "./http-harness-fake.ts";
import { onInboxSurface } from "./inbox-surface.ts";

const WEB = "http://edge.example.test/mcp-server/web";

Deno.test("this endpoint's token is refused by mcp-server before any lookup", async () => {
  for (const method of ["tools/list", "tools/call"]) {
    for (const url of [undefined, WEB]) {
      const out = await run(world(), rpc(method, { name: "inbox_list", arguments: {} }, { token: "mcpi_" + "a".repeat(64), url }));
      assertEquals([out.status, out.calls.length], [401, 0]);
      assert(!/inbox[.]mcpemails/.test(out.text) && !(out.headers["www-authenticate"] ?? "").includes("inbox"));
    }
  }
});

Deno.test("a dashboard key keeps its plain hash, the main challenge, the query credential and every method", async () => {
  assertEquals(onInboxSurface(), false);
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(TOKEN)))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const list = await run(world(), rpc("tools/list", {}, { token: null, url: `${WEB}?key=${TOKEN}` }));
  assertEquals(list.status, 200);
  assertStringIncludes(JSON.stringify(list.calls.map((c) => String(c.query))), hash);
  assert(list.body.result.tools.some((tool: { name: string }) => tool.name === "automation"));
  const none = await run(world(), rpc("tools/list", {}, { token: null, url: WEB }));
  assertEquals(none.headers["www-authenticate"], 'Bearer resource_metadata="https://mcpemails.com/.well-known/oauth-protected-resource"');
  assertEquals((await run(world(), rpc("prompts/list"))).status, 200);
  const init = await run(world(), rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {} }));
  assertEquals(init.body.result.serverInfo.name, "mcpemails");
});

Deno.test("mcp-server's scope step-up names its own metadata", async () => {
  const out = await run(world({ key: dashboardKey({ scopes: ["read:email"], name: "OAuth: Claude" }) }),
    rpc("tools/call", { name: "email_send", arguments: { to: ["a@example.com"], subject: "s", body: "b" } }));
  assertEquals(out.status, 403);
  assert(!out.headers["www-authenticate"].includes("inbox"));
  assertEquals((await handleRequest(new Request("http://edge.example.test/mcp-server/dispatch", { method: "POST" }))).status !== 404, true);
});
