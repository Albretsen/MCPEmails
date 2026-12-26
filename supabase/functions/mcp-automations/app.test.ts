import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { loadAutomationHandler, serveAutomations } from "./app.ts";
import { automationWorkerQuota } from "../mcp-server/automation-worker.ts";

const post = (path: string, headers: Record<string, string> = {}) =>
  new Request("https://project.example.test" + path, { method: "POST", headers, body: "{}" });

Deno.test("only the automations route is served", async () => {
  const seen: string[] = [];
  const serve = serveAutomations((req) => {
    seen.push(new URL(req.url).pathname);
    return Promise.resolve(new Response("ok"));
  });
  for (const path of ["/functions/v1/mcp-automations/triage-dispatch", "/mcp-automations/triage-dispatch"]) {
    assertEquals((await serve(post(path))).status, 200, path);
  }
  for (const path of [
    "/", "/mcp-automations", "/mcp-automations/web", "/mcp-automations/dispatch", "/mcp-automations/reminders-dispatch",
    "/mcp-automations/triage-dispatch/", "/mcp-server/triage-dispatch", "/triage-dispatch",
  ]) {
    assertEquals((await serve(post(path))).status, 404, path);
  }
  assertEquals(seen.length, 2);
});

Deno.test("both flags are set by the time mcp-server is evaluated", async () => {
  assertEquals(automationWorkerQuota(), undefined, "no limit until this function sets the flag");
  const flags = globalThis as Record<string, unknown>;
  const handler = () => Promise.resolve(new Response("ok"));
  const loaded = await loadAutomationHandler(() => {
    assertEquals(flags.MCP_SERVER_NO_LISTEN, "1");
    assertEquals(typeof automationWorkerQuota()?.take, "function");
    return Promise.resolve({ handleRequest: handler });
  });
  assertEquals(loaded, handler);
  await assertRejects(() => loadAutomationHandler(() => Promise.resolve({})));
});

// mcp-server starts an interval when it loads, as it does in production.
Deno.test("the real server refuses a call without the dispatch secret", { sanitizeOps: false, sanitizeResources: false }, async () => {
  Deno.env.set("SUPABASE_URL", "http://127.0.0.1:1");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role");
  Deno.env.set("ENCRYPTION_KEY", "0".repeat(64));
  Deno.env.set("DISPATCH_SECRET", "right");
  const serve = serveAutomations(await loadAutomationHandler());
  assertEquals((await serve(post("/mcp-automations/triage-dispatch"))).status, 401);
  assertEquals((await serve(post("/mcp-automations/triage-dispatch", { "x-dispatch-secret": "wrong" }))).status, 401);
});
