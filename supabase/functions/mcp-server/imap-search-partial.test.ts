// ---------------------------------------------------------------------------
// email_search keeps what it found when time runs out (2026-12-22).
//
// The first half runs the real handler against a fake IMAP server that goes
// quiet at a chosen command. Only two things are faked besides the socket: the
// 30-second timer fires after 300 ms, and one test moves the clock by hand.
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  API_KEY,
  encryptToken,
  executeSearchEmails,
  INBOX_ID,
  inboxRow,
  json,
  runTool,
} from "./provider-call-harness.ts";
import { ImapClient } from "./imap-client.ts";
import { type FakeMailbox, FakeImapServer, fakeTextMessage } from "./imap-fake-server.ts";
import { fetchNewestFirst, isSlowSummaryHost, summaryBatchSize } from "./imap-search-partial.ts";
import { searchShape, sizeBucket, spanBucketDays } from "./imap-search-shape.ts";
import { ImapCallTimings, imapTimingStore } from "./imap-timing.ts";

const SUBJECT = "Walrus ledger";
const box = (name: string, count: number, subject = SUBJECT): FakeMailbox => ({
  name,
  messages: Array.from({ length: count }, (_, i) => fakeTextMessage(i + 1, { subject })),
});

interface Setup {
  mailboxes: FakeMailbox[];
  host?: string;
  /** Go quiet at a command. `selected` is the folder open when it arrives. */
  stall?: (command: string, selected: string) => boolean;
  onFetch?: () => void;
}

// deno-lint-ignore no-explicit-any
type Json = any;

async function search(setup: Setup, args: Record<string, unknown>) {
  let selected = "";
  const server = new FakeImapServer({
    mailboxes: setup.mailboxes,
    onCommand: (command) => {
      const m = /^(?:SELECT|EXAMINE) "?([^"]+)"?/.exec(command);
      if (m) selected = m[1];
      if (/^UID FETCH/.test(command)) setup.onFetch?.();
    },
    stall: (command) => setup.stall?.(command, selected) ?? false,
  });
  const timings = new ImapCallTimings();
  timings.connectAttempts = 1;
  const realConnect = ImapClient.connect;
  const realTimeout = globalThis.setTimeout;
  ImapClient.connect = () => Promise.resolve(server.client());
  globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) =>
    // deno-lint-ignore no-explicit-any
    (realTimeout as any)(fn, ms === 30_000 ? 300 : ms, ...rest)) as typeof setTimeout;
  try {
    const inbox = await inboxRow("gmail", {
      provider: "imap",
      email_address: "owner@example.com",
      oauth_access_token: null,
      oauth_refresh_token: null,
      oauth_token_expires_at: null,
      imap_host: setup.host ?? "imap.example.com",
      imap_port: 993,
      imap_security: "tls",
      imap_username: "owner@example.com",
      imap_password: await encryptToken("invented"),
    });
    const { value } = await imapTimingStore.run(timings, () =>
      runTool(
        inbox,
        () => json({}, 500),
        () => executeSearchEmails({ inbox_id: INBOX_ID, ...args }, API_KEY),
      ));
    const text = value.result.content[0].text;
    return {
      status: value.logStatus,
      code: value.logErrorCode,
      details: (value as Json).logErrorDetails as Json,
      text,
      body: (value.logStatus === "success" ? JSON.parse(text) : null) as Json,
      fetches: server.commands.filter((c) => /^UID FETCH/.test(c)),
      fields: timings.logFields()!,
    };
  } finally {
    ImapClient.connect = realConnect;
    globalThis.setTimeout = realTimeout;
  }
}

/** Newest UID first; the answer itself is sorted by date. */
const sortedUids = (body: Json): number[] => uidsOf(body).sort((a, b) => b - a);
const uidsOf = (body: Json): number[] => body.messages.map((m: Json) => Number(m.thread_id));

Deno.test("finished folders are returned when a later folder never answers", async () => {
  const out = await search({
    mailboxes: [box("INBOX", 3), box("Sent", 2), box("Archive", 9), box("Old", 1)],
    stall: (c, folder) => folder === "Archive" && /^UID SEARCH/.test(c),
  }, { subject: "walrus", include_folders: ["INBOX", "Sent", "Archive", "Old"] });

  assertEquals(out.status, "success", out.text);
  assertEquals(out.body.messages.length, 5);
  assertEquals(out.body.total, null, "a total for half the folders is not a total");
  assertEquals(out.body.searched_folders, ["INBOX", "Sent"]);
  assertEquals(Object.keys(out.body)[0], "notes", "said before anything is shown");
  const note = out.body.notes.join(" ");
  assertStringIncludes(note, "PARTIAL RESULT");
  assertStringIncludes(note, "covers 2 of 4 folders: INBOX, Sent.");
  assertStringIncludes(note, "NOT searched to the end: Archive.");
  assertStringIncludes(note, "NOT searched: Old.");

  assertEquals(out.fields.partial_result, 2);
  assertEquals(out.fields.folders_done, 2);
  assertEquals(out.fields.folders_requested, 4);
  assert(out.fields.aborted_search_ms > 0, "the command cut off is on the record");
  assertEquals(out.details.phase, "search_deadline", "kept in the audit row too");
});

Deno.test("folders finished without a match stay an error that says what is not known", async () => {
  const out = await search({
    mailboxes: [box("INBOX", 3, "other"), box("Archive", 9)],
    stall: (c, folder) => folder === "Archive" && /^UID SEARCH/.test(c),
  }, { subject: "walrus", include_folders: ["INBOX", "Archive"] });
  assertEquals(out.status, "error");
  assertEquals(out.code, "search_timeout");
  assertStringIncludes(out.text, "not an answer for the whole mailbox");
  assertStringIncludes(out.text, "Finished: INBOX (no matches). Not finished: Archive.");
});

Deno.test("matches that could not be downloaded are counted in the error", async () => {
  const out = await search({
    mailboxes: [box("INBOX", 12)],
    stall: (c) => /^UID FETCH/.test(c),
  }, { subject: "walrus" });
  assertEquals(out.code, "search_timeout");
  assertStringIncludes(out.text, "12 messages match in INBOX");
  assertStringIncludes(out.text, "none are shown");
  assert(out.details.timings.aborted_fetch_ms > 0);
});

Deno.test("a search the server never answers keeps its old message, and is on the record", async () => {
  const out = await search({
    mailboxes: [box("INBOX", 1200)],
    stall: (c) => /^UID SEARCH/.test(c),
  }, { text: "walrus", since: "2026-12-01" });
  assertEquals(out.code, "search_timeout");
  assertStringIncludes(out.text, "Try a simpler or more specific query.");
  const t = out.details.timings;
  assert(t.aborted_search_ms > 0);
  assert(t.aborted_quiet_ms >= t.aborted_search_ms - 5, "never sent a byte");
  assertEquals([t.q_text, t.q_body, t.q_since, t.mailbox_size], [1, 0, 1, 1000]);
  assert(!JSON.stringify(out.details).toLowerCase().includes("walrus"), "no search term");
  for (const v of Object.values(t)) assertEquals(typeof v, "number");
});

Deno.test("a slow host's page arrives newest first, and the next page starts where it stopped", async () => {
  let fetches = 0;
  const setup = { mailboxes: [box("INBOX", 35)], host: "imaphz.qiye.163.com" };
  const first = await search({
    ...setup,
    onFetch: () => fetches++,
    stall: (c) => /^UID FETCH/.test(c) && fetches === 3,
  }, { subject: "walrus", limit: 35 });
  assertEquals(first.status, "success", first.text);
  assertEquals(sortedUids(first.body), Array.from({ length: 20 }, (_, i) => 35 - i));
  assertEquals(first.body.total, 35, "the search finished, so the count is exact");
  assertEquals([first.body.has_more, first.body.next_offset], [true, 20]);
  assertStringIncludes(first.body.notes[0], "PARTIAL PAGE");
  assertStringIncludes(first.body.notes[0], "the 20 that arrived last, of 35");

  const second = await search(setup, { subject: "walrus", limit: 35, offset: 20 });
  assertEquals(sortedUids(second.body), Array.from({ length: 15 }, (_, i) => 15 - i));
  assertEquals([second.body.has_more, second.body.next_offset], [false, null]);
  assertEquals(second.body.notes, undefined);
});

Deno.test("a batched page stops by itself when the next batch would not fit", async () => {
  const realNow = performance.now;
  let skew = 0;
  performance.now = () => realNow.call(performance) + skew;
  try {
    const out = await search({
      mailboxes: [box("INBOX", 60)],
      host: "imaphz.qiye.163.com",
      onFetch: () => skew += 9_000,
    }, { subject: "walrus", limit: 60 });
    assertEquals(out.status, "success", out.text);
    assertEquals(uidsOf(out.body).length, 20);
    assertEquals(out.body.next_offset, 20);
    assertEquals(out.fields.partial_result, 1);
    assertEquals(out.fields.aborted_fetch_ms, undefined, "nothing had to be cut off");
  } finally {
    performance.now = realNow;
  }
});

Deno.test("previews that did not arrive do not cost the results", async () => {
  let fetches = 0;
  const out = await search({
    mailboxes: [box("INBOX", 3), box("Sent", 2)],
    onFetch: () => fetches++,
    // Two ranking fetches, then one preview fetch per folder.
    stall: (c) => /^UID FETCH/.test(c) && fetches === 4,
  }, { subject: "walrus", include_folders: ["INBOX", "Sent"] });
  assertEquals(out.status, "success", out.text);
  assertEquals(out.body.messages.length, 5);
  assertEquals(out.body.total, 5, "every folder was searched");
  const empty = out.body.messages.filter((m: Json) => m.preview === "").length;
  assert(empty > 0 && empty < 5);
  assertStringIncludes(out.body.notes.join(" "), `${empty} of these messages have an empty`);
});

Deno.test("an ordinary search still costs one FETCH and carries no note", async () => {
  const out = await search({ mailboxes: [box("INBOX", 60)] }, { subject: "walrus" });
  assertEquals(out.fetches.length, 1);
  assertEquals(out.body.messages.length, 20);
  assertEquals([out.body.total, out.body.next_offset], [60, 20]);
  assertEquals(out.body.notes, undefined);
  assertEquals(out.details, undefined);
  assertEquals(out.fields.partial_result, undefined);
});

Deno.test("a partial answer over several folders has no next page, and says how to read on", async () => {
  // Following an offset counted over INBOX alone into INBOX + Archive skipped
  // the 20 newest Archive messages (review, 2026-12-22).
  const stalled = {
    mailboxes: [box("INBOX", 30), box("Archive", 30)],
    stall: (c: string, folder: string) => folder === "Archive" && /^UID SEARCH/.test(c),
  };
  const args = { subject: "walrus", include_folders: ["INBOX", "Archive"] };
  const out = await search(stalled, args);
  assertEquals(out.body.messages.length, 20);
  assertEquals([out.body.has_more, out.body.next_offset], [false, null]);
  const notes = out.body.notes.join(" ");
  assertStringIncludes(notes, "hold 30 matches in all");
  assertStringIncludes(notes, "include_folders set to exactly INBOX and offset 20");

  // A later page of the full set cannot be built from part of the folders.
  const later = await search(stalled, { ...args, offset: 20 });
  assertEquals(later.code, "search_timeout");
  assertStringIncludes(later.text, "Not finished: Archive.");
});

Deno.test("an error about the first folder names the folders never reached", async () => {
  const out = await search({
    mailboxes: [box("INBOX", 3), box("Archive", 9)],
    stall: (c) => /^UID FETCH/.test(c),
  }, { subject: "walrus", include_folders: ["INBOX", "Archive"] });
  assertEquals(out.code, "search_timeout");
  assertStringIncludes(out.text, "3 messages match in INBOX");
  assertStringIncludes(out.text, "NOT searched: Archive.");
  assert(!out.text.includes("finished"));
});

Deno.test("pages neither skip nor repeat when dates and UIDs disagree, at any limit", async () => {
  // Every third message carries an old date, so UID order and date order differ.
  const messages = Array.from({ length: 130 }, (_, i) =>
    fakeTextMessage(i + 1, {
      subject: SUBJECT,
      ...(i % 3 === 0 ? { date: "01 Jan 2020 00:00:00 +0000" } : {}),
    }));
  for (const limit of [20, 50]) {
    const seen: number[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const out: Json = await search({ mailboxes: [{ name: "INBOX", messages }] }, {
        subject: "walrus",
        limit,
        offset,
      });
      assert(out.fetches.length <= (limit > 40 ? 2 : 1), `${out.fetches.length} fetches`);
      seen.push(...uidsOf(out.body));
      offset = out.body.next_offset;
    }
    assertEquals(seen.length, 130, `limit ${limit}`);
    assertEquals(new Set(seen).size, 130, `limit ${limit}`);
  }
});

// -- pure ---------------------------------------------------------------------

Deno.test("batch size: only large pages, slow hosts and short time are batched", () => {
  assertEquals(summaryBatchSize(20, "imap.mail.yahoo.com", 25_000), null);
  assertEquals(summaryBatchSize(40, "imap.mail.yahoo.com", 25_000), null);
  assertEquals(summaryBatchSize(41, "imap.mail.yahoo.com", 25_000), 20);
  assertEquals(summaryBatchSize(20, "imap.mail.yahoo.com", 8_000), 10);
  assertEquals(summaryBatchSize(20, "imaphz.qiye.163.com", 25_000), 10);
  assert(isSlowSummaryHost("IMAP.163.com") && isSlowSummaryHost("imap.yeah.net"));
  assert(!isSlowSummaryHost("imap.not163.com") && !isSlowSummaryHost("163.com.example.org"));
  assert(!isSlowSummaryHost(null));
});

Deno.test("fetchNewestFirst: a slow first batch keeps batching, and covered counts what was asked", async () => {
  let clock = 0;
  const asked: number[] = [];
  const covered: number[] = [];
  await fetchNewestFirst<number>({
    uids: Array.from({ length: 100 }, (_, i) => 100 - i),
    batchSize: 20,
    host: null,
    deadlineAtMs: 1_000_000,
    now: () => clock,
    fetch: (uids) => {
      asked.push(uids.length);
      clock += 2_000;
      return Promise.resolve(uids.slice(1)); // one message was deleted meanwhile
    },
    onBatch: (_, at) => covered.push(at),
  });
  assertEquals(asked, [20, 20, 20, 20, 20]);
  assertEquals(covered, [20, 40, 60, 80, 100]);
});

Deno.test("search shape: flags and buckets, never a value", () => {
  const now = Date.parse("2026-12-22T00:00:00Z");
  const shape = searchShape({ from: "bjørn", since: "2026-12-17", unread: false }, true, now);
  assertEquals(shape, {
    q_from: 1, q_to: 0, q_cc: 0, q_subject: 0, q_body: 0, q_text: 0, q_raw: 0, q_flags: 1,
    q_since: 1, q_before: 0, q_span_days: 7, q_non_ascii: 1, all_folders: 1,
  });
  assertEquals(spanBucketDays(undefined, "2026-01-01", now), 0);
  assertEquals(spanBucketDays("2001-01-01", undefined, now), 9_999);
  assertEquals([0, 1, 9, 10, 4_321].map(sizeBucket), [0, 1, 1, 10, 1_000]);
});

Deno.test("a call that ends while connecting says so", () => {
  const timings = new ImapCallTimings();
  timings.connectAttempts = 1;
  timings.connectStartedMs = performance.now() - 5_000;
  assert(timings.logFields()!.aborted_connect_ms >= 5_000);
});
