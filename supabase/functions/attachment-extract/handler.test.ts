import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";

// The handler reads its key at import time.
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:1");
const { handle } = await import("./handler.ts");
const { LIMITS } = await import("../mcp-server/extract/types.ts");

function post(body: BodyInit, auth = "Bearer test-service-key", name = "a.txt"): Request {
  return new Request("http://x/attachment-extract", {
    method: "POST",
    headers: { Authorization: auth, "X-Filename": encodeURIComponent(name), "X-Mime-Type": "text/plain" },
    body,
  });
}

Deno.test("refuses callers without the service key", async () => {
  const res = await handle(post("hi", "Bearer someone-else"));
  assertEquals(res.status, 401);
  await res.body?.cancel();
});

Deno.test("refuses GET", async () => {
  const res = await handle(new Request("http://x/attachment-extract"));
  assertEquals(res.status, 405);
  await res.body?.cancel();
});

Deno.test("extracts the posted bytes", async () => {
  const res = await handle(post("hello from a file", undefined, "nøtter.txt"));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.outcome, body.text], ["ok", "hello from a file"]);
});

Deno.test("an oversized body is refused as too_large without reading it all", async () => {
  const res = await handle(post(new Uint8Array(LIMITS.maxInputBytes + 1)));
  const body = await res.json();
  assertEquals(body.outcome, "too_large");
  assertStringIncludes(body.warnings[0], "limited");
});
