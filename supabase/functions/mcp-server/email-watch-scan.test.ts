import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { ImapMessageSummary } from "./imap-client.ts";
import {
  initialImapWatchCursor,
  isEmailWatchFilters,
  isImapWatchCursorCurrent,
  scanEmailWatch,
  scanImapEmailWatch,
  scanHttpWatchGroup,
  scanImapWatchGroup,
} from "./email-watch-scan.ts";
import { toGmailQuery, toGraphSearch } from "./search-translate.ts";

const start = Date.parse("2026-12-26T23:59:00Z");
const now = start + 120_500;
const watch = {
  inbox_id: "box",
  created_at: new Date(start + 123).toISOString(),
  filters: {},
  cursor: {},
  provider: "outlook",
};
const sender = "billing@example.test";
function message(id: string, instant = start + 500) {
  return { id, from: { email: sender }, subject: "Re: Invoice", has_attachments: true, date: new Date(instant).toISOString() };
}
function response(messages: unknown[], flags = {}) {
  return { logStatus: "success", result: { structuredContent: { messages, has_more: false, ...flags } } };
}

Deno.test("watch accepts only literal, bounded, structured filters", () => {
  assert(isEmailWatchFilters({}));
  assert(isEmailWatchFilters({ from: sender, has_attachment: false, subject: "a".repeat(200) }));
  for (const invalid of [
    null, [], { raw: "all" }, { query: "test" }, { from: "X <x@example.test>" }, { from: "invalid" },
    { subject: "a".repeat(201) }, { subject: "\r\n" }, { subject: "  " }, { has_attachment: "true" },
  ]) assert(!isEmailWatchFilters(invalid));
});

Deno.test("Outlook watch sends date-only criteria and enforces every literal filter locally", async () => {
  const filters = { from: sender.toUpperCase(), subject: "invoice", has_attachment: true };
  const scan = await scanEmailWatch({ ...watch, filters }, (args) => {
    assertEquals(args, {
      inbox_id: "box", include_folders: ["INBOX"], limit: 100, offset: 0,
      since: "2026-12-26T23:59:00.000Z", before: "2026-12-27T00:01:00.000Z",
    });
    assertEquals(toGraphSearch(args).filter, "receivedDateTime ge 2026-12-26T23:59:00Z and receivedDateTime lt 2026-12-27T00:01:00Z");
    return Promise.resolve(response([
      message("old", start + 122), message("first", start + 123), message("first", start + 123), message("ok"),
      message("later", start + 120_000), { ...message("sender"), from: { email: "other@example.test" } },
      { ...message("subject"), subject: "Other" }, { ...message("file"), has_attachments: false },
    ]));
  }, now);
  assertEquals(scan, {
    ok: true, messageIds: ["first", "ok"], hasMore: false, cursor: { provider: "outlook", through: Math.floor(now / 1000) },
  });
});

Deno.test("Gmail uses server-only exact epoch bounds and its attachment index, never user query syntax", async () => {
  for (const [flag, operator] of [[false, " -has:attachment"], [true, " has:attachment"], [undefined, ""]] as const) {
    const filters = { subject: "invoice OR in:trash", ...(flag === undefined ? {} : { has_attachment: flag }) };
    const scan = await scanEmailWatch({ ...watch, filters, provider: "gmail" }, (args) => {
      assertEquals(args.include_folders, ["INBOX"]);
      assertEquals(toGmailQuery({ raw: String(args.query) }), `after:${start / 1000 - 1} before:${start / 1000 + 120}${operator}`);
      return Promise.resolve(response([{ ...message("good"), subject: filters.subject, has_attachments: !flag }, message("bad")]));
    }, now);
    assert(scan.ok);
    assertEquals(scan.messageIds, ["good"]);
  }
});

Deno.test("watch HTTP windows progress past >100 messages in the overlap, with arrivals during paging", async () => {
  const rows = Array.from({ length: 201 }, (_, i) => message(String(i), start + i * 1000 + 500));
  const ids = new Set<string>();
  let cursor: Record<string, unknown> = {};
  const read = (args: Record<string, unknown>) => {
    const matches = rows.filter((row) => row.date >= String(args.since) && row.date < String(args.before));
    return Promise.resolve(response(matches.slice(0, 100), { has_more: matches.length > 100 }));
  };
  const target = start + 210_000;
  for (let i = 0; i < 12; i++) {
    const scan = await scanEmailWatch({ ...watch, cursor }, read, target + i * 60_000);
    assert(scan.ok);
    assert(scan.messageIds.length <= 100);
    for (const id of scan.messageIds) ids.add(id);
    cursor = scan.cursor;
    if (i === 0) rows.push(message("concurrent", target + 500));
    if (cursor.through) break;
  }
  assertEquals(cursor.through, target / 1000);
  assertEquals(ids.size, 201);
  // Earlier pages may be replayed, but the first unread instant is retained.
  rows.splice(0, 201);
  const next = await scanEmailWatch({ ...watch, cursor }, read, target + 120_000);
  assert(next.ok);
  assertEquals(next.messageIds, ["concurrent"]);
  const late = await scanEmailWatch({ ...watch, cursor: next.cursor }, (args) => {
    assertEquals(args.since, new Date(start).toISOString());
    return Promise.resolve(response([message("late")]));
  }, target + 180_000);
  assert(late.ok);
  assertEquals(late.messageIds, ["late"]);
});

Deno.test("watch leaves the cursor untouched on incomplete, unsupported, or malformed results", async () => {
  const checks = [
    { logStatus: "error", result: { isError: true } }, {}, response([{}]),
    response([], { notes: ["partial"] }), response([], { unapplied_criteria: ["since"] }),
    response([], { total: 12, total_is_estimate: false }), response([{ ...message("m"), has_attachments: undefined }]),
  ];
  for (const check of checks) {
    const scan = await scanEmailWatch({ ...watch, filters: { has_attachment: false } }, () => Promise.resolve(check), now);
    assert(!scan.ok && !("cursor" in scan));
  }
  const fail = () => Promise.reject(new Error("private"));
  assertEquals(await scanEmailWatch(watch, fail, now), { ok: false, error: "watch_scan_failed" });
  assertEquals(await scanEmailWatch({ ...watch, cursor: { uidNext: 12 } }, fail, now), { ok: false, error: "watch_invalid_cursor" });
  assertEquals(await scanEmailWatch({ ...watch, provider: "imap" }, fail, now), { ok: false, error: "watch_unsupported_provider" });
  assertEquals(await scanEmailWatch(watch, () => Promise.resolve(response([], { has_more: true })), start + 1000),
    { ok: false, error: "watch_window_overflow" });
});

const imapWatch = { ...watch, cursor: { uidNext: 100, uidValidity: 7 } };
function summary(uid: number): ImapMessageSummary {
  return {
    uid, flags: [], preview: "", hasAttachments: uid % 2 === 0,
    envelope: {
      date: "1970-01-01", from: [{ name: "", email: sender }], to: [], messageId: "",
      subject: "=?UTF-8?Q?Re=3A_Inv=C3=B8ice?=",
    },
  };
}
const client = {
  mailboxStatus(folder: string) {
    assertEquals(folder, "INBOX");
    return Promise.resolve({ messages: 2, unseen: 0, recent: 0, uidNext: 110, uidValidity: 7 });
  },
  uidSearch(criteria: string) {
    assertEquals(criteria, "UID 100:109");
    return Promise.resolve([109, 102, 100, 100]);
  },
  fetchSummaries(uids: number[], options?: { includePreview?: boolean }) {
    assertEquals(options?.includePreview, false);
    return Promise.resolve(uids.map(summary));
  },
};

Deno.test("IMAP watches capture UIDNEXT and apply all filters independent of sender Date, UID gaps and MIME encoding", async () => {
  const cursor = await initialImapWatchCursor(client);
  assertEquals(cursor, { uidNext: 110, uidValidity: 7 });
  assertEquals(await scanImapEmailWatch({ ...imapWatch, cursor }, client), { ok: true, messageIds: [], cursor, hasMore: false });
  const filters = { from: sender, has_attachment: true, subject: "invøice" };
  assertEquals(await scanImapEmailWatch({ ...imapWatch, filters }, client),
    { ok: true, messageIds: ["INBOX:100", "INBOX:102"], cursor, hasMore: false });
  const noFile = await scanImapEmailWatch({ ...imapWatch, filters: { has_attachment: false } }, client);
  assert(noFile.ok);
  assertEquals(noFile.messageIds, ["INBOX:109"]);
});

Deno.test("IMAP watch holds its position on partial fetches, invalid UIDs and UIDVALIDITY reset", async () => {
  const changed = { ...imapWatch, cursor: { uidNext: 100, uidValidity: 8 } };
  assert(await isImapWatchCursorCurrent(imapWatch.cursor, client));
  assert(!await isImapWatchCursorCurrent(changed.cursor, client));
  assertEquals(await scanImapEmailWatch(changed, client), { ok: false, error: "watch_uidvalidity_changed" });
  const partial = { ...client, fetchSummaries: () => Promise.resolve([summary(100)]) };
  assertEquals(await scanImapEmailWatch(imapWatch, partial), { ok: false, error: "watch_incomplete_search" });
  const stale = { ...client, uidSearch: () => Promise.resolve([99]) };
  assertEquals(await scanImapEmailWatch(imapWatch, stale), { ok: false, error: "watch_incomplete_search" });
  await assertRejects(() => initialImapWatchCursor({ mailboxStatus: async () => ({ ...await client.mailboxStatus("INBOX"), uidNext: 0 }) }));
});

Deno.test("IMAP watch processes oldest pending UIDs first and preserves the next unprocessed UID", async () => {
  const many = {
    ...client,
    mailboxStatus: async () => ({ ...await client.mailboxStatus("INBOX"), uidNext: 100_000 }),
    uidSearch: (criteria: string) => {
      assertEquals(criteria, "UID 100:10099");
      return Promise.resolve(Array.from({ length: 101 }, (_, i) => 500 - 2 * i));
    },
  };
  const result = await scanImapEmailWatch(imapWatch, many);
  assert(result.ok && result.hasMore);
  assertEquals(result.messageIds.length, 100);
  assertEquals(result.messageIds[0], "INBOX:300");
  assertEquals(result.cursor.uidNext, 500);
});

Deno.test("ten IMAP watches share one STATUS, SEARCH and FETCH per page with separate results", async () => {
  const calls: string[] = [];
  const many = {
    mailboxStatus: async () => {
      calls.push("status");
      return { ...await client.mailboxStatus("INBOX"), uidNext: 1100 };
    },
    uidSearch(criteria: string) {
      calls.push(criteria);
      const from = Number(criteria.split(" ")[1].split(":")[0]);
      return Promise.resolve(Array.from({ length: 1100 - from }, (_, i) => from + i));
    },
    fetchSummaries(page: number[]) {
      calls.push("fetch:" + page.length);
      return Promise.resolve(page.map(summary));
    },
  };
  const group = Array.from({ length: 10 }, (_, i) => ({
    ...imapWatch, filters: i === 0 ? {} : i === 1 ? { subject: "missing" } : { has_attachment: i % 2 === 0 },
  }));
  for (let page = 1; page <= 10; page++) {
    const scans = await scanImapWatchGroup(group, many);
    assertEquals(calls.splice(0), ["status", "UID " + (100 * page) + ":1099", "fetch:100"]);
    assertEquals(scans.length, 10);
    for (const [i, result] of scans.entries()) {
      assert(result.ok);
      assertEquals(result.hasMore, page < 10);
      assertEquals(result.messageIds.length, i === 0 ? 100 : i === 1 ? 0 : 50);
      if (i >= 2) assertEquals(result.messageIds[0], "INBOX:" + (100 * page + i % 2));
      assertEquals(result.cursor, { uidNext: (page + 1) * 100, uidValidity: 7 });
      group[i].cursor = { uidNext: (page + 1) * 100, uidValidity: 7 };
    }
  }
});

Deno.test("mixed IMAP cursors keep separate searches, share identical pages and isolate stale cursors", async () => {
  const searches: string[] = [];
  let fetches = 0;
  let active = 0;
  let peak = 0;
  const group = [imapWatch, { ...imapWatch, cursor: { uidNext: 99, uidValidity: 7 } },
    { ...imapWatch, cursor: { uidNext: 99, uidValidity: 8 } }];
  const scans = await scanImapWatchGroup(group, {
    ...client,
    async uidSearch(query) {
      peak = Math.max(peak, ++active);
      searches.push(query);
      await Promise.resolve();
      active--;
      return [100, 109];
    },
    fetchSummaries(uids) {
      fetches++;
      return Promise.resolve(uids.map(summary));
    },
  });
  assertEquals(peak, 1);
  assertEquals(searches, ["UID 100:109", "UID 99:109"]);
  assertEquals(fetches, 1);
  assert(scans[0].ok);
  assertEquals(scans[1], scans[0]);
  assertEquals(scans[2], { ok: false, error: "watch_uidvalidity_changed" });
});

Deno.test("Gmail groups retain positive, negative and absent attachment operators, Graph shares metadata", async () => {
  const group = Array.from({ length: 10 }, (_, i) => ({
    ...watch, filters: i % 3 === 0 ? {} : { has_attachment: i % 3 === 1 },
  }));
  const queries: string[] = [];
  const gmail = await scanHttpWatchGroup(group.map(w => ({ ...w, provider: "gmail" })), args => {
    const query = String(args.query);
    queries.push(query);
    const id = query.endsWith(" -has:attachment") ? "without" : query.endsWith(" has:attachment") ? "with" : "any";
    return Promise.resolve(response([{ ...message(id), has_attachments: undefined }]));
  });
  assertEquals(queries.length, 3);
  let reads = 0;
  const graph = await scanHttpWatchGroup(group, () => {
    reads++;
    return Promise.resolve(response([message("with"), { ...message("without"), has_attachments: false }]));
  });
  assertEquals(reads, 1);
  for (let i = 0; i < group.length; i++) {
    const a = gmail[i], b = graph[i];
    assert(a.ok && b.ok);
    assertEquals(a.messageIds, [["any"], ["with"], ["without"]][i % 3]);
    assertEquals(b.messageIds, [["with", "without"], ["with"], ["without"]][i % 3]);
  }
});

Deno.test("group rejects mixed credentials, mailboxes or oversized input and memoizes provider failure for one pass", async () => {
  let reads = 0;
  const fail = () => {
    reads++;
    return Promise.reject(new Error("private"));
  };
  const keys = ["key1", "key2"].map(api_key_id => ({ ...watch, api_key_id }));
  for (const invalid of [keys, [watch, { ...watch, inbox_id: "other" }], Array(11).fill(watch)]) {
    const results = await scanHttpWatchGroup(invalid, fail);
    assertEquals(results, invalid.map(() => ({ ok: false, error: "watch_invalid_group" })));
  }
  assertEquals(reads, 0);
  const results = await scanHttpWatchGroup(Array(10).fill(watch), fail);
  assertEquals(reads, 1);
  assertEquals(results, Array(10).fill({ ok: false, error: "watch_scan_failed" }));
  await scanHttpWatchGroup([watch], fail);
  assertEquals(reads, 2);
});
