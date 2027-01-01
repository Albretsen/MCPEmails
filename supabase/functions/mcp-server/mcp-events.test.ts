import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { handleEvents } from "./mcp-events.ts";

const args = { inbox_id: crypto.randomUUID(), from: "sales@example.org", subject: "Order", has_attachment: false };
const delivery = { mode: "webhook", url: "https://callback.example.org/path", secret: "whsec_" + btoa("a".repeat(32)) };
const request = { name: "email.received", arguments: args, delivery, cursor: null };
function fixture() {
  const actor = crypto.randomUUID();
  const calls: string[] = [];
  const deps: Parameters<typeof handleEvents>[3] = {
    authorize(a) { assertEquals(a, args); calls.push("authorize"); return Promise.resolve(); },
    verify() { calls.push("verify"); return Promise.resolve(true); },
    save(input) { calls.push("save:" + input.id); return Promise.resolve(); },
    remove(id) { calls.push("remove:" + id); return Promise.resolve(); },
  };
  return { actor, deps, calls };
}

Deno.test("event discovery is webhook-only and declares the exact reference payload", async () => {
  const { actor, calls, deps } = fixture();
  const reply = await handleEvents("events/list", undefined, actor, deps);
  assert("result" in reply);
  const [event] = reply.result.events as Array<{ name: string; delivery: string[]; payloadSchema: { properties: object } }>;
  assertEquals(event.name, request.name);
  assertEquals(event.delivery, ["webhook"]);
  assertEquals(Object.keys(event.payloadSchema.properties), ["inbox_id", "message_id"]);
  assertEquals(calls, []);
});

Deno.test("refresh preserves identity across key order, TTL and signing key rotation, but separates owners and destinations", async () => {
  const { actor, calls, deps } = fixture();
  const start = Date.now();
  const initial = await handleEvents("events/subscribe", { ...request, ttlMs: 90_000 }, actor, deps);
  assert("result" in initial);
  const id = initial.result.id;
  assert(/^sub_[a-f0-9]{64}$/.test(String(id)));
  const until = Date.parse(String(initial.result.refreshBefore));
  assert(until >= start + 90_000 && until <= Date.now() + 90_000);
  assertEquals(initial.result.cursor, null);
  assertEquals(initial.result.truncated, false);
  const reordered = Object.fromEntries(Object.entries(args).reverse());
  for (const secret of [delivery.secret, "whsec_" + btoa("b".repeat(32))]) {
    const reply = await handleEvents("events/subscribe", {
      ...request, delivery: { ...delivery, secret }, arguments: reordered, ttlMs: null,
    }, actor, deps);
    assert("result" in reply);
    assertEquals(reply.result.id, id);
    assert(reply.result.refreshBefore);
  }
  assertEquals(calls, ["authorize", "verify", "save:" + id, "authorize", "save:" + id, "authorize", "verify", "save:" + id]);
  for (const [owner, url] of [[crypto.randomUUID(), delivery.url], [actor, delivery.url + "/other"]]) {
    const reply = await handleEvents("events/subscribe", { ...request, delivery: { ...delivery, url } }, owner, deps);
    assert("result" in reply);
    assertNotEquals(reply.result.id, id);
  }
  calls.length = 0;
  const stop = { name: request.name, arguments: reordered, delivery: { mode: "webhook", url: delivery.url } };
  for (let i = 0; i < 2; i++) assertEquals(await handleEvents("events/unsubscribe", stop, actor, deps), { result: {} });
  assertEquals(calls, ["remove:" + id, "remove:" + id]);
});

Deno.test("malformed subscription requests never access a mailbox, callback or storage", async () => {
  const { actor, calls, deps } = fixture();
  for (const patch of [
    { name: "email.sent" }, { arguments: {} }, { arguments: { ...args, query: "freeform" } },
    { arguments: { ...args, inbox_id: "all" } }, { arguments: { ...args, from: "sales" } },
    { arguments: { ...args, subject: "\r\n" } }, { arguments: { ...args, has_attachment: "true" } },
    { cursor: "unsupported" }, ...[1.2, 0, -1, "60"].map(ttlMs => ({ ttlMs })),
    ...[{ mode: "poll" }, { secret: "whsec_short" }, { url: "http://example.org" },
      { url: "https://name@example.org" }, { url: "https://example.org/#secret" }].map(d => ({ delivery: { ...delivery, ...d } })),
  ]) {
    const reply = await handleEvents("events/subscribe", { ...request, ...patch }, actor, deps);
    assert("error" in reply);
    assertEquals(reply.error.code, -32602);
  }
  assertEquals(calls, []);
});

Deno.test("authorization precedes verification and failures never leak callback details", async () => {
  const { actor, calls, deps } = fixture();
  const fail = () => Promise.reject(new Error(delivery.url + delivery.secret));
  for (const [operation, code] of [["authorize", -32602], ["verify", -32015], ["save", -32603]] as const) {
    const reply = await handleEvents("events/subscribe", request, actor, { ...deps, [operation]: fail });
    assert("error" in reply);
    assertEquals(reply.error.code, code);
    if (operation === "verify") assertEquals(reply.error.data, { reason: "challenge_failed" });
    assert(!JSON.stringify(reply).includes(delivery.secret));
    assert(!JSON.stringify(reply).includes(delivery.url));
  }
  assertEquals(calls, ["authorize", "authorize", "verify"]);
});
