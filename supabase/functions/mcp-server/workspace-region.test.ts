import { dispatchFrankfurt, needsFrankfurt } from "./workspace-region.ts";
import { assert, assertEquals } from "jsr:@std/assert@1";

Deno.test("region routing is opt-in, exact and stops in Frankfurt", () => {
  assert(needsFrankfurt("one", "two, one", "us-east-1"));
  assert(!needsFrankfurt("one", "someone", "us-east-1"));
  assert(!needsFrankfurt("one", undefined, "us-east-1"));
  assert(!needsFrankfurt("one", "one", "eu-central-1"));
  assert(!needsFrankfurt("one", "one", undefined));
});

Deno.test("one authenticated hop, no caller destination, no retries", async () => {
  const project = "https://example.supabase.co";
  const headers = new Headers({
    authorization: "Bearer test",
    cookie: "private",
    "x-region": "us-east-1",
    "mcp-method": "tools/call",
  });
  let calls = 0;
  const send = async (url: URL, init: RequestInit) => {
    calls++;
    assertEquals(
      String(url),
      project + "/functions/v1/mcp-server?forceFunctionRegion=eu-central-1",
    );
    assertEquals(init?.redirect, "error");
    assertEquals(init?.body, "original");
    const sent = new Headers(init?.headers);
    assertEquals(sent.get("authorization"), "Bearer test");
    assertEquals(sent.get("mcp-method"), "tools/call");
    assert(!sent.has("cookie") && !sent.has("x-region"));
    assertEquals(sent.get("x-mcp-region-hop"), "1");
    return new Response("answer", {
      status: 429,
      headers: { "retry-after": "15", "set-cookie": "private" },
    });
  };
  const r = await dispatchFrankfurt(project, headers, "original", send);
  assertEquals(r.status, 429);
  assertEquals(await r.text(), "answer");
  assertEquals(r.headers.get("retry-after"), "15");
  assert(!r.headers.has("set-cookie"));
  assertEquals(
    (await dispatchFrankfurt(project, headers, "original", () => {
      calls++;
      throw Error();
    })).status,
    502,
  );
  headers.set("x-mcp-region-hop", "1");
  assertEquals(
    (await dispatchFrankfurt(project, headers, "original", send)).status,
    503,
  );
  assertEquals(calls, 2);
});
