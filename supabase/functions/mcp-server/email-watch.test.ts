import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { dispatchEmailWatches, parseWatchRequest, runEmailWatch, WatchError } from "./email-watch.ts";

const id = crypto.randomUUID();
const inbox = crypto.randomUUID();
const actor = { id: crypto.randomUUID(), workspace_id: crypto.randomUUID(), scopes: ["read:email", "manage:automations"], inbox_ids: [inbox] };
const watch = {
  id, inbox_id: inbox, workspace_id: actor.workspace_id, api_key_id: actor.id, enabled: true, filters: {},
  created_at: "2026-01-01T00:00:00Z", cursor: { uidNext: 50, uidValidity: 1 }, lease_token: crypto.randomUUID(),
};
const item = { id: crypto.randomUUID(), message_id: "INBOX:52" };
const mail = {
  start: async () => ({ inbox_id: inbox, cursor: watch.cursor }),
  deliver: async () => [{ item_id: item.id }],
};
function fixture(handler: (url: URL, method: string, body: unknown) => Response) {
  return createClient("https://watch.example.test", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const req = new Request(input, init);
      const body = req.body ? await req.json() : null;
      return handler(new URL(req.url), req.method, body);
    } },
  });
}

Deno.test("watch refuses raw filters, malformed actions and unscoped acknowledgements", () => {
  for (const args of [
    { action: "create", query: "x" }, { action: "create", inbox_id: "all" },
    { action: "ack", watch_id: id, item_ids: [] }, { action: "delete", watch_id: id, item_ids: [item.id] },
    { action: "resume" }, { action: "create", subject: "" }, { action: "pause", watch_id: "x" },
  ]) assertThrows(() => parseWatchRequest("email_watch", args), WatchError);
  assertThrows(() => parseWatchRequest("email_watch_list", { limit: 1 }), WatchError);
  assertEquals(parseWatchRequest("email_watch_list", { watch_id: id, extract: true, limit: 10 }),
    { action: "pending", id, after: undefined, limit: 2, extract: true });
});

Deno.test("duplicate create preserves the original watch", async () => {
  const methods: string[] = [];
  const db = fixture((url, method, body) => {
    methods.push(method);
    if (method === "POST") {
      assertEquals(body, { api_key_id: actor.id, workspace_id: actor.workspace_id, inbox_id: inbox, filters: {}, cursor: watch.cursor });
      return Response.json({ code: "23505" }, { status: 409 });
    }
    assertEquals(url.searchParams.get("api_key_id"), "eq." + actor.id);
    assertEquals(url.searchParams.get("inbox_id"), "eq." + inbox);
    return Response.json([watch]);
  });
  const result = await runEmailWatch(db, actor, "email_watch", { action: "create", inbox_id: inbox }, mail);
  assertEquals(result.created, false);
  assertEquals(result.watch_id, id);
  assertEquals(methods, ["POST", "GET"]);
});

Deno.test("watch reads repeat until explicit ack and enforce current mailbox access", async () => {
  const methods: string[] = [];
  const db = fixture((url, method) => {
    methods.push(method);
    if (url.pathname.endsWith("/email_watches")) return Response.json([watch]);
    assertEquals(url.searchParams.get("watch_id"), "eq." + id);
    assertEquals(url.searchParams.get("acknowledged_at"), "is.null");
    if (method === "PATCH") {
      assertEquals(url.searchParams.get("id"), "in.(" + item.id + ")");
      return Response.json([{ id: item.id }]);
    }
    return Response.json([item, { ...item, id: crypto.randomUUID() }]);
  });
  const args = { watch_id: id, limit: 1 };
  for (const key of [{ ...actor, inbox_ids: [] }, { ...actor, credentialScopeUnavailable: true }, { ...actor, directory_grant: [inbox] }]) {
    await assertRejects(() => runEmailWatch(db, key, "email_watch_list", args, mail), WatchError);
  }
  assertEquals(methods, ["GET"]);
  for (let i = 0; i < 2; i++) {
    const result = await runEmailWatch(db, actor, "email_watch_list", args, mail);
    assertEquals(result.next_after_item_id, item.id);
    assertEquals(result.items, [{ item_id: item.id }]);
  }
  assertEquals(methods.includes("PATCH"), false);
  const ack = await runEmailWatch(db, actor, "email_watch", { action: "ack", watch_id: id, item_ids: [item.id] }, mail);
  assertEquals(ack.newly_acknowledged, 1);
});

Deno.test("worker preserves checkpoint and redacts provider failures", async () => {
  const commits: unknown[] = [];
  const db = fixture((url, _, body) => {
    if (url.pathname.endsWith("/lease_email_watch_groups")) return Response.json([watch]);
    commits.push(body);
    return Response.json(0);
  });
  const response = await dispatchEmailWatches(db, async () => { throw Error("provider-private-detail"); });
  assertEquals(await response.json(), { checked: 1, failed: 1 });
  assertEquals(commits, [
    { p_watch_id: id, p_lease_token: watch.lease_token, p_cursor: watch.cursor, p_message_ids: [], p_error: "watch_scan_failed", p_more: false },
  ]);
});

Deno.test("scan waves group filters by authority, cap sessions and commit each cursor independently", async () => {
  let waves = 0, inFlight = 0, highWater = 0, calls = 0;
  const commits = new Set<string>();
  const db = fixture((url, _, body) => {
    if (url.pathname.endsWith("/lease_email_watch_groups")) {
      assertEquals(body, { p_limit: 3 });
      waves++;
      const key = crypto.randomUUID();
      return Response.json([key, crypto.randomUUID(), crypto.randomUUID()].flatMap(api_key_id =>
        Array.from({ length: 10 }, () => ({ ...watch, api_key_id, id: crypto.randomUUID(), next_check_at: new Date().toISOString() }))
      ));
    }
    const row = body as { p_watch_id: string; p_cursor: { committed: string } };
    assertEquals(row.p_watch_id, row.p_cursor.committed);
    commits.add(row.p_watch_id);
    return Response.json(0);
  });
  const response = await dispatchEmailWatches(db, async group => {
    calls++;
    assertEquals(group.length, 10);
    assertEquals(new Set(group.map(w => w.api_key_id)).size, 1);
    highWater = Math.max(highWater, ++inFlight);
    await Promise.resolve();
    inFlight--;
    return group.map(w => ({ ok: true, cursor: { committed: w.id }, messageIds: [], hasMore: false }));
  });
  assertEquals(await response.json(), { checked: 120, failed: 0 });
  assertEquals([waves, calls, highWater, commits.size], [4, 12, 3, 120]);
});
