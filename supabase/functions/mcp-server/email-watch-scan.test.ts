import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { ImapMessageSummary } from "./imap-client.ts";
import {
  initialImapWatchCursor,
  isEmailWatchFilters,
  isImapWatchCursorCurrent,
  scanImapEmailWatch,
  scanImapWatchGroup,
} from "./email-watch-scan.ts";

const start = Date.parse("2026-12-26T23:59:00Z");
const watch = {
  inbox_id: "box",
  created_at: new Date(start + 123).toISOString(),
  filters: {},
  cursor: {},
  provider: "outlook",
};
const sender = "billing@example.test";
Deno.test("watch accepts only literal, bounded, structured filters", () => {
  assert(isEmailWatchFilters({}));
  assert(isEmailWatchFilters({ from: sender, has_attachment: false, subject: "a".repeat(200) }));
  for (const invalid of [
    null, [], { raw: "all" }, { query: "test" }, { from: "X <x@example.test>" }, { from: "invalid" },
    { subject: "a".repeat(201) }, { subject: "\r\n" }, { subject: "  " }, { has_attachment: "true" },
  ]) assert(!isEmailWatchFilters(invalid));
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

Deno.test("native IMAP events rebase after UIDVALIDITY reset without replaying old UIDs", async () => {
  const native = { ...imapWatch, mcp_subscription_id: "sub_test", cursor: { uidNext: 512, uidValidity: 8 } };
  const [reset, manual] = await scanImapWatchGroup([native, { ...native, mcp_subscription_id: null }], client);
  assertEquals(manual, { ok: false, error: "watch_uidvalidity_changed" });
  assertEquals(reset, { ok: true, cursor: { uidNext: 110, uidValidity: 7 }, messageIds: [], hasMore: false });
  assert(reset.ok);
  assertEquals(await scanImapEmailWatch({ ...native, cursor: reset.cursor }, {
    mailboxStatus: async () => ({ ...await client.mailboxStatus("INBOX"), uidNext: 111 }),
    uidSearch: (q) => { assertEquals(q, "UID 110:110"); return Promise.resolve([110]); },
    fetchSummaries: () => Promise.resolve([summary(110)]),
  }), { ok: true, cursor: { uidNext: 111, uidValidity: 7 }, messageIds: ["INBOX:110"], hasMore: false });
  // A rollback without a new generation is an inconsistent provider response.
  assertEquals(await scanImapEmailWatch({ ...native, cursor: { uidNext: 512, uidValidity: 7 } }, client),
    { ok: false, error: "watch_uidvalidity_changed" });
});
