import { assert, assertEquals } from "jsr:@std/assert@1";
import { scanOutlookWatchGroup } from "./outlook-watch.ts";

const base = Date.parse("2027-01-01T00:00:00Z");
const sec = base / 1000;
const watch = { inbox_id: "i", workspace_id: "w", api_key_id: "k", created_at: new Date(base).toISOString(), cursor: {}, filters: {} };
const next = "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?%24skiptoken=a%2Fb%3D%3D";
const message = (i: number, second = 15) => ({
  id: "id" + i, subject: "New booking", hasAttachments: i % 2 === 0,
  from: { emailAddress: { address: "mail@example.test" } },
  receivedDateTime: new Date(base + second * 1000).toISOString(),
});

Deno.test("Graph pages a 101-message second plus later arrivals, sharing reads across filters", async () => {
  const calls: string[] = [];
  const read = (path: string) => {
    calls.push(path);
    return Promise.resolve(Response.json(path === next
      ? { value: [message(100), message(101, 35)] }
      : { value: Array.from({ length: 100 }, (_, i) => message(i)), "@odata.nextLink": next }));
  };
  const filtered = { ...watch, filters: { from: "Mail@example.test", subject: "BOOK", has_attachment: false } };
  const [a, b] = await scanOutlookWatchGroup([watch, filtered], read, base + 60_000);
  assert(a.ok && b.ok && a.hasMore && b.hasMore);
  assertEquals(a.messageIds.length, 100);
  assertEquals(b.messageIds.length, 50);
  assertEquals(calls.length, 1);
  const params = new URL(calls[0], "https://graph.microsoft.com").searchParams;
  assertEquals(params.get("$filter"), "receivedDateTime ge 2027-01-01T00:00:00.000Z and receivedDateTime lt 2027-01-01T00:01:00.000Z");
  assertEquals(params.get("$top"), "100");
  assert(!params.get("$select")?.includes("body"));
  const [c, d] = await scanOutlookWatchGroup([{ ...watch, cursor: a.cursor }, { ...filtered, cursor: b.cursor }], read, base + 70_000);
  assert(c.ok && d.ok && !c.hasMore);
  assertEquals(calls.slice(1), [next]);
  assertEquals(c.messageIds, ["id100", "id101"]);
  assertEquals(d.messageIds, ["id101"]);
  assertEquals(c.cursor.through, sec + 60);
});

Deno.test("Graph rejects foreign paths, missing metadata, mixed grants and stale cursors before advancing", async () => {
  for (const body of [
    { value: [], "@odata.nextLink": "https://example.test/me" },
    { value: [], "@odata.nextLink": next.replace("inbox", "drafts") },
    { value: [], "@odata.nextLink": next.replace("me/", "me/../me/") + "#end" },
    { value: [message(0, 60)] }, { value: [{}] }, {}, { value: Array(101).fill(message(1)) },
  ]) {
    const [r] = await scanOutlookWatchGroup([watch], () => Promise.resolve(Response.json(body)), base + 60000);
    assert(!r.ok);
  }
  let calls = 0;
  const read = () => { calls++; return Promise.resolve(Response.json({ value: [] })); };
  for (const group of [[watch, { ...watch, api_key_id: "other" }], [watch, { ...watch, inbox_id: "other" }],
    [{ ...watch, cursor: { provider: "gmail", through: sec } }], [{ ...watch, cursor: { provider: "outlook", through: sec + 200 } }]]) {
    const results = await scanOutlookWatchGroup(group, read, base + 60000);
    assert(results.every(r => !r.ok));
  }
  assertEquals(calls, 0);
});

Deno.test("Graph resumes a legacy split and restarts expired continuation from the committed boundary", async () => {
  const cursor = { provider: "outlook", since: sec + 15, until: sec + 16, target: sec + 60 };
  const [a] = await scanOutlookWatchGroup([{ ...watch, cursor }], () =>
    Promise.resolve(Response.json({ value: [message(3)], "@odata.nextLink": next })), base + 60000);
  assert(a.ok && a.hasMore);
  const [b] = await scanOutlookWatchGroup([{ ...watch, cursor: a.cursor }], () =>
    Promise.resolve(new Response(null, { status: 410 })), base + 70000);
  assert(b.ok && b.hasMore);
  assertEquals(b.cursor, { provider: "outlook", through: sec + 15, replayed: sec });
  const [c] = await scanOutlookWatchGroup([{ ...watch, cursor: a.cursor }], () =>
    Promise.resolve(new Response(null, { status: 503 })), base + 70000);
  assert(!c.ok);
});

Deno.test("Graph sustained 50/min handles 3000 messages without repeatedly fetching a 15-minute window", async () => {
  let cursor = {};
  const seen = new Set<string>();
  let total = 0;
  const read = (path: string) => {
    const filter = new URL(path, "https://graph.microsoft.com").searchParams.get("$filter")!;
    const [start, end] = filter.split(" ").filter(v => v.endsWith("Z")).map(v => (Date.parse(v) - base) / 1000);
    const rows = Array.from({ length: Math.round((end - start) * 50 / 60) }, (_, i) => message(start * 50 / 60 + i, start + i * 1.2));
    if (start === 0 && end === 60 && total > 0) rows.push(message(5000, 3));
    total += rows.length;
    return Promise.resolve(Response.json({ value: rows }));
  };
  for (let minute = 1; minute <= 60; minute++) {
    const [hot] = await scanOutlookWatchGroup([{ ...watch, cursor }], read, base + minute * 60000);
    assert(hot.ok);
    assertEquals(hot.cursor.through, sec + minute * 60);
    hot.messageIds.forEach(id => seen.add(id));
    cursor = hot.cursor;
    if (hot.hasMore) {
      const [replay] = await scanOutlookWatchGroup([{ ...watch, cursor }], read, base + minute * 60000 + 10000);
      assert(replay.ok && !replay.hasMore);
      replay.messageIds.forEach(id => seen.add(id));
      cursor = replay.cursor;
    }
  }
  assertEquals(seen.size, 3001);
  assert(seen.has("id5000"));
  assertEquals(total, 5251);
});
