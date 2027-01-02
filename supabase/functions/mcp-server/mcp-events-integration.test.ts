// deno-lint-ignore no-import-prefix
import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { handleEvents } from "./mcp-events.ts";
import { dispatchEvents } from "./mcp-events-worker.ts";

// Exercise the protocol and worker together without touching a mailbox or
// sending network traffic. Transport signatures and SQL leases have separate tests.
const plaintext = (s: string) => Promise.resolve(s);
const url = "https://callback.example.org/events";
const secret = "whsec_" + btoa("a".repeat(32));
const replacement = "whsec_" + btoa("b".repeat(32));
type Fields = Record<string, unknown>;
function fixture() {
  const actor = crypto.randomUUID();
  const inbox = crypto.randomUUID();
  const row = {
    subscription_id: "", api_key_id: actor, workspace_id: crypto.randomUUID(), inbox_id: inbox,
    item_id: crypto.randomUUID(), message_id: "INBOX:347", created_at: new Date().toISOString(),
    lease_token: crypto.randomUUID(), callback: "", previous_callback: null as string | null, expires_at: "",
  };
  const calls: Array<{ url: string; key: string; id: string; event: Fields; previous?: string }> = [];
  const finished: Fields[] = [];
  const active: Fields[] = [];
  const state = { allowed: true, subscribed: false, status: 202 };
  const request = {
    name: "email.received", arguments: { inbox_id: inbox, subject: "New booking" },
    delivery: { mode: "webhook", url },
  };
  const deps: Parameters<typeof handleEvents>[3] = {
    authorize: () => Promise.resolve(),
    verify: () => Promise.resolve(true),
    save({ id, args, url, secret, expires }) {
      assertEquals(args.inbox_id, inbox);
      row.subscription_id = id;
      row.previous_callback = row.callback || null;
      row.callback = JSON.stringify({ id, url, secret });
      row.expires_at = expires;
      state.subscribed = true;
      return Promise.resolve();
    },
    remove(id) {
      if (id === row.subscription_id) state.subscribed = false;
      return Promise.resolve();
    },
  };
  const subscribe = async (key: string) => {
    const reply = await handleEvents("events/subscribe", {
      ...request, delivery: { ...request.delivery, secret: key },
    }, actor, deps);
    assert("result" in reply);
    return reply.result.id;
  };
  const unsubscribe = () => handleEvents("events/unsubscribe", request, actor, deps);
  const run = () => dispatchEvents((name, args) => {
    switch (name) {
      case "lease_mcp_events": return Promise.resolve([{ ...row }]);
      case "mcp_event_active":
        active.push(args);
        return Promise.resolve(state.subscribed);
      case "finish_mcp_event":
        finished.push(args);
        return Promise.resolve(true);
      default: throw new Error("Unexpected delivery RPC: " + name);
    }
  }, () => Promise.resolve(state.allowed), (url, key, id, event, previous) => {
    calls.push({ url, key, id, event, previous });
    return Promise.resolve(state.status);
  }, plaintext);
  return { subscribe, unsubscribe, row, calls, finished, active, state, run };
}

Deno.test("email.received lease retries preserve event identity and use the refreshed signing keys", async () => {
  const { subscribe, row, calls, finished, active, state, run } = fixture();
  const id = await subscribe(secret);
  state.status = 0;
  const lease = { p_item_id: row.item_id, p_lease_token: row.lease_token };
  await run();
  assertEquals(active, [lease]);
  assertEquals(finished, [{ ...lease, p_status: 0 }]);
  assertEquals(calls.length, 1);
  const first = calls[0];
  assertEquals(first.id, id);
  assertEquals(first.url, url);
  assertEquals(first.key, secret);
  assertEquals(first.previous, undefined);
  assertEquals(first.event.name, "email.received");
  assertEquals(first.event.data, { inbox_id: row.inbox_id, message_id: row.message_id });
  assertEquals(first.event.cursor, null);
  assertEquals(Date.parse(String(first.event.timestamp)), Date.parse(row.created_at));
  assert(first.event.eventId);
  assertEquals(await subscribe(replacement), id);
  row.lease_token = crypto.randomUUID();
  state.status = 202;
  await run();
  assertEquals(calls.length, 2);
  assertEquals(calls[1].event, first.event);
  assertEquals(calls[1].key, replacement);
  assertEquals(calls[1].previous, secret);
  assertNotEquals(row.lease_token, lease.p_lease_token);
  assertEquals(finished[1], { p_item_id: row.item_id, p_lease_token: row.lease_token, p_status: 202 });
});

Deno.test("email.received blocks delivery on access loss, expiration, callback swaps and unsubscribe after lease", async () => {
  for (const scenario of ["revoked", "expired", "mismatched", "unsubscribed"]) {
    const { subscribe, unsubscribe, row, calls, active, state, run } = fixture();
    await subscribe(secret);
    if (scenario === "revoked") state.allowed = false;
    if (scenario === "expired") row.expires_at = new Date(0).toISOString();
    if (scenario === "mismatched") row.callback = JSON.stringify({ id: "other", url, secret });
    if (scenario === "unsubscribed") assertEquals(await unsubscribe(), { result: {} });
    await run();
    assertEquals(calls, [], scenario);
    if (scenario === "unsubscribed") assertEquals(active.length, 1);
  }
});

Deno.test("burst deliveries serialize per subscription but isolate retries and unrelated callbacks", async () => {
  const a = fixture(), b = fixture();
  await a.subscribe(secret);
  await b.subscribe(secret);
  const second = { ...a.row, item_id: crypto.randomUUID(), lease_token: crypto.randomUUID(), message_id: "INBOX:348" };
  const pending = new Set<string>();
  const statuses = new Map<unknown, unknown>();
  let overlap = false, peak = 0;
  await dispatchEvents((name, args) => {
    if (name === "lease_mcp_events") return Promise.resolve([a.row, second, b.row]);
    if (name === "finish_mcp_event") statuses.set(args.p_item_id, args.p_status);
    return Promise.resolve(true);
  }, () => Promise.resolve(true), async (_url, _key, id, event) => {
    if (pending.has(id)) overlap = true;
    pending.add(id);
    peak = Math.max(peak, pending.size);
    await new Promise(resolve => setTimeout(resolve, 5));
    pending.delete(id);
    return event.eventId === "evt_" + a.row.item_id ? 503 : 202;
  }, plaintext);
  assertEquals(overlap, false);
  assertEquals(peak, 2);
  assertEquals(statuses.get(a.row.item_id), 503);
  assertEquals(statuses.get(second.item_id), 202);
  assertEquals(statuses.get(b.row.item_id), 202);
});

Deno.test("a rejected finish RPC does not block the next leased item", async () => {
  const { row, subscribe } = fixture();
  await subscribe(secret);
  const second = { ...row, item_id: crypto.randomUUID(), lease_token: crypto.randomUUID(), message_id: "INBOX:349" };
  const finished: unknown[] = [];
  await dispatchEvents((name, args) => {
    if (name === "lease_mcp_events") return Promise.resolve([row, second]);
    if (name === "finish_mcp_event") {
      finished.push(args.p_item_id);
      if (args.p_item_id === row.item_id) return Promise.reject(new Error("storage unavailable"));
    }
    return Promise.resolve(true);
  }, () => Promise.resolve(true), () => Promise.resolve(202), plaintext);
  assertEquals(finished, [row.item_id, second.item_id]);
});
