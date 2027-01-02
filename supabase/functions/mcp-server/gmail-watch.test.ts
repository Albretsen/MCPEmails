// deno-lint-ignore no-import-prefix
import { assert, assertEquals } from "jsr:@std/assert@1";
import { initialGmailWatchCursor, scanGmailWatchGroup } from "./gmail-watch.ts";

const now = 1800000000000;
const w = {
  inbox_id: "mail", workspace_id: "a", api_key_id: "key", created_at: new Date(now - 60000).toISOString(),
  cursor: { provider: "gmail", through: now / 1000 - 60, historyId: "10" } as Record<string, unknown>,
  filters: {},
};
const metadata = (path: string, labels = ["INBOX"]) => Response.json({
  id: path.split("?")[0].split("/").pop(), labelIds: labels, internalDate: String(now - 1000),
  payload: { headers: [{ name: "From", value: "Sender <mail@example.org>" }, { name: "Subject", value: "Booking" }] },
});
const delta = (ids: string[], historyId = "11", nextPageToken?: string) => Response.json({
  historyId, nextPageToken, history: [{ id: historyId, messagesAdded: ids.map(id => ({ message: { id } })) }],
});

Deno.test("Gmail checkpoints before first scan, shares calls across filters, bounds fanout for 3000 messages/hour", async () => {
  const initial = await initialGmailWatchCursor(path => {
    assertEquals(path, "/profile?fields=historyId");
    return Promise.resolve(Response.json({ historyId: "10" }));
  });
  assertEquals(initial.historyId, "10");
  let cursor = { ...initial, through: w.cursor.through };
  let historyCalls = 0, fetched = 0, active = 0, peak = 0;
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const [a, b] = await scanGmailWatchGroup([
      { ...w, cursor }, { ...w, cursor, filters: { from: "mail@example.org", subject: "book" } },
    ], async path => {
      if (path.startsWith("/history?")) {
        historyCalls++;
        assertEquals(new URLSearchParams(path.split("?")[1]).get("startHistoryId"), String(10 + i));
        return delta(Array.from({ length: 50 }, (_, j) => "m" + (i * 50 + j)), String(11 + i));
      }
      fetched++;
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return metadata(path);
    }, now + i * 60000);
    assert(a.ok && b.ok);
    assertEquals(a.messageIds, b.messageIds);
    a.messageIds.forEach(id => seen.add(id));
    cursor = { ...cursor, ...a.cursor };
  }
  assertEquals([historyCalls, fetched, peak, seen.size], [60, 3000, 4, 3000]);
});

Deno.test("Gmail pages across one 101-message record and duplicate IDs before following the history token", async () => {
  const burst = Array.from({ length: 101 }, (_, i) => "m" + i);
  let cursor = w.cursor;
  const ids: string[] = [];
  for (const count of [100, 1, 1]) {
    const [r] = await scanGmailWatchGroup([{ ...w, cursor }], path => Promise.resolve(
      path.startsWith("/history?")
        ? path.includes("pageToken=two") ? delta(["later"], "15") : delta([...burst, "m0"], "13", "two")
        : metadata(path)
    ), now);
    assert(r.ok);
    assertEquals(r.messageIds.length, count);
    ids.push(...r.messageIds);
    cursor = r.cursor;
  }
  assertEquals(ids, [...burst, "later"]);
  assertEquals(cursor.historyId, "15");
});

Deno.test("Gmail recovers legacy or expired history with fixed Inbox pages anchored before listing", async () => {
  for (let cursor of [w.cursor, {}, { provider: "gmail", since: now / 1000 - 55, until: now / 1000, target: now / 1000 }]) {
    const log: string[] = [];
    for (const key of ["one", "two", "post"]) {
      const [r] = await scanGmailWatchGroup([{ ...w, cursor }], path => {
        log.push(path);
        if (path.startsWith("/history?")) return Promise.resolve(path.includes("startHistoryId=10")
          ? new Response(null, { status: 404 }) : delta(["post"], "90"));
        if (path.startsWith("/profile?")) return Promise.resolve(Response.json({ historyId: "80" }));
        if (path.startsWith("/messages?")) {
          assert(path.includes("labelIds=INBOX"));
          return Promise.resolve(Response.json(path.includes("pageToken=b")
            ? { messages: [{ id: "two" }] } : { messages: [{ id: "one" }], nextPageToken: "b" }));
        }
        return Promise.resolve(metadata(path));
      }, now);
      assert(r.ok);
      assertEquals(r.messageIds, [key]);
      cursor = r.cursor;
    }
    assert(log.findIndex(p => p.startsWith("/profile?")) < log.findIndex(p => p.startsWith("/messages?")));
  }
});

Deno.test("Gmail never advances through incomplete native attachment indexes or a metadata rate limit", async () => {
  for (const mode of ["delay", "rate", "ok"]) {
    const [r] = await scanGmailWatchGroup([{ ...w, filters: { has_attachment: true } }], path => {
      if (path.startsWith("/history?")) return Promise.resolve(delta(["yes", "no"]));
      if (path.startsWith("/messages?")) return Promise.resolve(Response.json(mode === "delay"
        ? {} : { messages: [{ id: path.includes("-has") ? "no" : "yes" }] }));
      return Promise.resolve(mode === "rate" ? new Response(null, { status: 429 }) : metadata(path));
    }, now);
    assertEquals(r.ok, mode === "ok");
    if (r.ok) assertEquals(r.messageIds, ["yes"]);
  }
});

Deno.test("Gmail isolates mailboxes and skips messages deleted or archived before processing", async () => {
  let calls = 0;
  const get = (path: string) => {
    calls++;
    return Promise.resolve(path.startsWith("/history?") ? delta(["deleted", "archived"])
      : path.includes("deleted") ? new Response(null, { status: 404 }) : metadata(path, ["STARRED"]));
  };
  const bad = await scanGmailWatchGroup([w, { ...w, inbox_id: "x" }], get, now);
  assert(bad.every(r => !r.ok));
  assertEquals(calls, 0);
  const [r] = await scanGmailWatchGroup([w], get, now);
  assert(r.ok);
  assertEquals(r.messageIds, []);
});

Deno.test("Gmail bounds attachment index work to four pages per lease and resumes with verified IDs", async () => {
  let cursor = w.cursor;
  let pages = 0;
  for (const more of [true, false]) {
    const [r] = await scanGmailWatchGroup([{ ...w, cursor, filters: { has_attachment: true } }], path => {
      if (path.startsWith("/history?")) return Promise.resolve(delta(["a", "b"]));
      if (!path.startsWith("/messages?")) return Promise.resolve(metadata(path));
      const page = new URLSearchParams(path.split("?")[1]).get("pageToken");
      assertEquals(page, pages ? String(pages) : null);
      pages++;
      return Promise.resolve(Response.json({
        messages: pages === 1 ? [{ id: "a" }] : pages === 5 ? [{ id: "b" }] : [],
        nextPageToken: pages < 5 ? String(pages) : undefined,
      }));
    }, now);
    assert(r.ok);
    cursor = r.cursor;
    assertEquals(r.hasMore, more);
    assertEquals(pages, more ? 4 : 5);
    assertEquals(r.messageIds, more ? [] : ["a", "b"]);
  }
});

Deno.test("Gmail restarts an exhausted saved attachment search when indexing catches up", async () => {
  let cursor = w.cursor;
  for (let pass = 0; pass < 3; pass++) {
    const [r] = await scanGmailWatchGroup([{ ...w, cursor, filters: { has_attachment: true } }], path => {
      if (path.startsWith("/history?")) return Promise.resolve(delta(["late"]));
      if (!path.startsWith("/messages?")) return Promise.resolve(metadata(path));
      const page = Number(new URLSearchParams(path.split("?")[1]).get("pageToken"));
      return Promise.resolve(Response.json({
        messages: pass === 2 && !page && !path.includes("-has") ? [{ id: "late" }] : [],
        nextPageToken: page < 4 && !path.includes("-has") ? String(page + 1) : undefined,
      }));
    }, now);
    assert(r.ok);
    assertEquals(r.messageIds, pass === 2 ? ["late"] : []);
    assertEquals(r.cursor.historyId, pass === 2 ? "11" : "10");
    cursor = r.cursor;
  }
});

Deno.test("Gmail skips unlabeled mail without blocking Inbox messages in the same history record", async () => {
  const [r] = await scanGmailWatchGroup([w], path => Promise.resolve(
    path.startsWith("/history?") ? delta(["unlabeled", "inbox"])
      : path.includes("unlabeled") ? Response.json({ id: "unlabeled", internalDate: String(now - 500) })
      : metadata(path)
  ), now);
  assert(r.ok);
  assertEquals(r.messageIds, ["inbox"]);
});
