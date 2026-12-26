import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { loadInboxHandler, serveInbox } from "./app.ts";

const flags = globalThis as Record<string, unknown>;
const url = (path: string) => "https://project.example.test" + path;

Deno.test("one path is served; every other one is a 404 that reaches nothing", async () => {
  let served = 0;
  const serve = serveInbox(() => {
    served++;
    return Promise.resolve(new Response("ok"));
  });
  for (const path of ["/functions/v1/mcp-inbox/web", "/mcp-inbox/web", "/mcp-inbox/web?forceFunctionRegion=eu-central-1"]) {
    assertEquals(await (await serve(new Request(url(path), { method: "POST", body: "{}" }))).text(), "ok");
  }
  assertEquals(served, 3);
  for (const path of [
    "/", "/mcp-inbox", "/mcp-inbox/", "/mcp-inbox/web/", "/mcp-inbox/web/dispatch", "/mcp-inbox/dispatch", "/mcp-inbox/triage-dispatch",
    "/mcp-inbox/subscription-followup", "/mcp-inbox/reminders-dispatch", "/mcp-inbox/morning-brief", "/mcp-inbox/invoice-collection",
    "/mcp-inbox/triage-preview", "/mcp-inbox/approval-original", "/mcp-inbox/approval-draft-edit", "/mcp-inbox/download/abc",
    "/mcp-inbox/web%2Fdispatch", "/mcp-server/web", "/mcp-server", "/web", "/dispatch?x=/mcp-inbox/web", "/dispatch#/mcp-inbox/web",
  ]) {
    for (const method of ["GET", "POST", "OPTIONS"]) {
      const response = await serve(new Request(url(path), {
        method, headers: { "x-dispatch-secret": "x", "x-forwarded-path": "/mcp-inbox/web", "x-original-url": "/mcp-inbox/web" },
      }));
      assertEquals([response.status, await response.text()], [404, ""], path);
    }
  }
  assertEquals(served, 3);
});

Deno.test("a server that did not load is a 500, never the main connector", async () => {
  const response = await serveInbox(null)(new Request(url("/mcp-inbox/web"), { method: "POST", body: "{}" }));
  assertEquals(response.status, 500);
  assert(!/password|imap|dashboard/i.test(await response.text()));
});

Deno.test("flags that do not read back stop the import", async () => {
  let imported = false;
  await assertRejects(() =>
    loadInboxHandler({}, () => {
      imported = true;
      return Promise.resolve({ handleRequest: () => {} });
    })
  );
  assertEquals(imported, false);
  await assertRejects(() => loadInboxHandler(flags, () => Promise.resolve({})));
});

Deno.test("both flags are set by the time mcp-server is evaluated", async () => {
  const handler = () => Promise.resolve(new Response("ok"));
  const loaded = await loadInboxHandler(undefined, () => {
    assertEquals([flags.MCP_SURFACE, flags.MCP_SERVER_NO_LISTEN], ["inbox", "1"]);
    return Promise.resolve({ handleRequest: handler });
  });
  assertEquals(loaded, handler);
});

Deno.test("index.ts refuses the wrong region before anything else, and imports mcp-server only through app.ts", async () => {
  const [index, app] = await Promise.all(["index.ts", "app.ts"].map((file) => Deno.readTextFile(new URL(file, import.meta.url))));
  assert(!/from "\.\.\/mcp-server\/index\.ts"/.test(index + app));
  assertEquals(app.match(/mcp-server\/index\.ts/g)?.length, 1);
  const serve = app.slice(app.indexOf("export function serveInbox"));
  assert(serve.indexOf("refuseRegion(req)") > 0 && serve.indexOf("refuseRegion(req)") < serve.indexOf("req.url"));
});
