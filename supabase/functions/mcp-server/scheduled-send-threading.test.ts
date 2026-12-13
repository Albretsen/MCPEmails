// ---------------------------------------------------------------------------
// A scheduled reply keeps its thread (2026-12-01).
//
// `schedule` create had no way to name the message being answered, so a
// scheduled reply went out without In-Reply-To / References and opened a new
// thread in the recipient's mail client. Now:
//   • message_id reads the original from the inbox (the same reader as draft
//     action 'reply') and stores its Message-ID and References chain, with
//     to and subject defaulting to the sender and "Re: <subject>";
//   • in_reply_to / references take the ids of a message kept elsewhere, as
//     email_compose send does (thread-headers.ts);
//   • Outlook is refused before anything is queued, because Graph does not
//     let a sender set those headers;
//   • the dispatcher puts the stored headers (and Gmail's threadId) on the
//     message it sends when the row is due.
//
// Real executor, real dispatcher, real crypto. The provider send is stubbed
// and PostgREST faked. Every address is a reserved example domain.
//
// Run: HOST_GUARD_SKIP_NETWORK_TESTS=1 deno test --node-modules-dir=none \
//        --allow-read --allow-env --allow-run=git \
//        supabase/functions/mcp-server/scheduled-send-threading.test.ts
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import * as harness from "./provider-call-harness.ts";
import { scheduledThreadParams } from "./thread-headers.ts";

const server = await import("./index.ts");

type Row = Record<string, unknown>;

const API_KEY = { ...harness.API_KEY, scopes: ["read:email", "schedule:email"] };
const ORIGINAL_ID = "18c0ffee00000001";
const ORIGINAL_THREAD = "18c0ffee00000000";
const ORIGINAL_MSGID = "<original-1@mail.example.com>";
const ROOT_MSGID = "<root-0@mail.example.com>";

async function decryptStored(ciphertext: string): Promise<Row> {
  const keyHex = "5a".repeat(32);
  const keyBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) keyBytes[i] = parseInt(keyHex.substring(i * 2, i * 2 + 2), 16);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const bin = atob(ciphertext.replace(/-/g, "+").replace(/_/g, "/"));
  const all = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), tagLength: 128 }, key, all.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

/** Gmail metadata for the original, with the headers a reply threads from. */
function originalMeta(): Response {
  return harness.json({
    id: ORIGINAL_ID,
    threadId: ORIGINAL_THREAD,
    labelIds: ["INBOX"],
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: "Customer <customer@example.com>" },
        { name: "To", value: "owner@gmail-harness.example" },
        { name: "Subject", value: "Invoice question" },
        { name: "Message-ID", value: ORIGINAL_MSGID },
        { name: "References", value: ROOT_MSGID },
      ],
    },
  });
}

function gmailHandler(call: harness.ProviderCall): Response {
  if (call.url.includes(`/messages/${ORIGINAL_ID}`)) return originalMeta();
  if (call.url.includes("/messages/")) return harness.json({ error: { message: "not found" } }, 404);
  return harness.json({}, 404);
}

const inFuture = () => new Date(Date.now() + 3_600_000).toISOString();

/** Run schedule_create and return the result plus the decrypted payload it stored (if any). */
async function schedule(provider: "gmail" | "outlook", args: Row, key: Row = API_KEY) {
  const inbox = await harness.inboxRow(provider);
  const { value, world } = await harness.runTool(inbox, gmailHandler, () =>
    // The fake PostgREST answers the insert with no row, so a call that gets as
    // far as writing ends in a read of that missing row. What is asserted is
    // the row the server WROTE (and, for refusals, that none was).
    server.dispatchExecutor("schedule_create", { inbox_id: harness.INBOX_ID, body: "Thanks, sorted.", send_at: inFuture(), ...args }, key as never)
      .catch(() => ({ result: { content: [{ text: "(insert answered without a row)" }] } })));
  const insert = world.db.find((c) => c.method === "POST" && c.target === "scheduled_sends");
  const stored = insert ? await decryptStored(String(((insert.body as Row).payload as Row).data)) : null;
  const result = (value as unknown as { result: { content: { text: string }[]; isError?: boolean } }).result;
  return { result, stored, insert: insert?.body as Row | undefined, world };
}

// ── create ─────────────────────────────────────────────────────────────────

Deno.test("message_id: headers, Gmail thread, sender and Re: subject are stored in the encrypted payload", async () => {
  const { stored, insert } = await schedule("gmail", { message_id: ORIGINAL_ID });
  assert(stored, "a scheduled_sends row was written");
  assertEquals(insert?.payload_encrypted, true);
  assertEquals(stored.in_reply_to, ORIGINAL_MSGID);
  assertEquals(stored.references, `${ROOT_MSGID} ${ORIGINAL_MSGID}`);
  assertEquals(stored.thread_id, ORIGINAL_THREAD);
  assertEquals(stored.to, ["customer@example.com"]);
  assertEquals(stored.subject, "Re: Invoice question");
  assertEquals(stored.body, "Thanks, sorted.");
  // Nothing about the thread sits in plaintext on the row.
  assert(!JSON.stringify(insert).includes("original-1@"), "Message-ID is not stored in plaintext");
});

Deno.test("message_id: explicit to and subject win over the defaults", async () => {
  const { stored } = await schedule("gmail", { message_id: ORIGINAL_ID, to: ["other@example.com"], subject: "Re: Invoice question (updated)" });
  assert(stored);
  assertEquals(stored.to, ["other@example.com"]);
  assertEquals(stored.subject, "Re: Invoice question (updated)");
  assertEquals(stored.in_reply_to, ORIGINAL_MSGID);
});

Deno.test("message_id: needs read:email, like draft reply", async () => {
  const { result, stored } = await schedule("gmail", { message_id: ORIGINAL_ID }, { ...API_KEY, scopes: ["schedule:email"] });
  assert(result.isError);
  assertStringIncludes(result.content[0].text, "read:email");
  assertEquals(stored, null);
});

Deno.test("message_id: an unknown message is refused and nothing is queued", async () => {
  const { result, stored } = await schedule("gmail", { message_id: "doesnotexist" });
  assert(result.isError);
  assertStringIncludes(result.content[0].text, "not found");
  assertEquals(stored, null);
});

Deno.test("in_reply_to / references: normalised and stored, nothing looked up", async () => {
  const { stored, world } = await schedule("gmail", {
    to: ["customer@example.com"],
    subject: "Re: Invoice question",
    in_reply_to: "original-1@mail.example.com",
    references: [ROOT_MSGID],
  });
  assert(stored);
  assertEquals(stored.in_reply_to, ORIGINAL_MSGID);
  assertEquals(stored.references, `${ROOT_MSGID} ${ORIGINAL_MSGID}`);
  assert(!("thread_id" in stored));
  assertEquals(world.calls.filter((c) => c.host === "gmail.googleapis.com").length, 0);
});

Deno.test("a malformed in_reply_to is refused", async () => {
  const { result, stored } = await schedule("gmail", { to: ["a@example.com"], subject: "x", in_reply_to: "not an id" });
  assert(result.isError);
  assertStringIncludes(result.content[0].text, "not a valid Message-ID");
  assertEquals(stored, null);
});

Deno.test("message_id and in_reply_to together are refused", async () => {
  const { result, stored } = await schedule("gmail", { message_id: ORIGINAL_ID, in_reply_to: ORIGINAL_MSGID });
  assert(result.isError);
  assertStringIncludes(result.content[0].text, "not both");
  assertEquals(stored, null);
});

Deno.test("without message_id, to and subject are still required", async () => {
  const noTo = await schedule("gmail", { subject: "x" });
  assert(noTo.result.isError);
  assertStringIncludes(noTo.result.content[0].text, "to is required");
  const noSubject = await schedule("gmail", { to: ["a@example.com"] });
  assert(noSubject.result.isError);
  assertEquals(noSubject.stored, null);
});

Deno.test("Outlook: a threaded scheduled send is refused before anything is queued", async () => {
  for (const args of [{ message_id: "AAMk-outlook-id" }, { to: ["a@example.com"], subject: "x", in_reply_to: ORIGINAL_MSGID }]) {
    const { result, stored } = await schedule("outlook", args);
    assert(result.isError);
    assertStringIncludes(result.content[0].text, "Outlook");
    assertEquals(stored, null);
  }
});

Deno.test("a plain scheduled send stores no threading keys", async () => {
  const { stored } = await schedule("gmail", { to: ["a@example.com"], subject: "Hello" });
  assert(stored);
  for (const key of ["in_reply_to", "references", "thread_id"]) assert(!(key in stored), key);
});

// ── dispatch ───────────────────────────────────────────────────────────────

/** A supabase client for the dispatcher over in-memory tables. */
function tablesClient(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const eq: Array<[string, unknown]> = [];
    const is: Array<[string, unknown]> = [];
    const lte: Array<[string, unknown]> = [];
    let patch: Row | null = null;
    const settle = () => {
      const rows = (tables[table] ?? []).filter((row) =>
        eq.every(([c, v]) => row[c] === v) && is.every(([c, v]) => (row[c] ?? null) === v) &&
        lte.every(([c, v]) => String(row[c]) <= String(v))
      );
      if (patch) for (const row of rows) Object.assign(row, patch);
      return { data: rows.map((r) => ({ ...r })), error: null };
    };
    const builder = {
      select: () => builder,
      update: (p: Row) => ((patch = p), builder),
      eq: (c: string, v: unknown) => (eq.push([c, v]), builder),
      is: (c: string, v: unknown) => (is.push([c, v]), builder),
      lt: () => builder,
      lte: (c: string, v: unknown) => (lte.push([c, v]), builder),
      or: () => builder,
      order: () => builder,
      limit: () => builder,
      single: () => {
        const { data } = settle();
        return Promise.resolve(data.length ? { data: data[0], error: null } : { data: null, error: { message: "no rows" } });
      },
      maybeSingle: () => Promise.resolve({ data: settle().data[0] ?? null, error: null }),
      // deno-lint-ignore no-explicit-any
      then: (resolve: (v: any) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(settle()).then(resolve, reject),
    };
    return builder;
  };
  const rpc = (name: string, args: Row) =>
    Promise.resolve(
      name === "credential_inbox_scope"
        ? { data: { restricted: false, inbox_ids: args.p_inbox_ids ?? null }, error: null }
        : { data: null, error: { message: `unexpected rpc ${name}` } },
    );
  return { from, rpc };
}

async function dispatchStored(insert: Row): Promise<Row[]> {
  const inbox = await harness.inboxRow("gmail");
  const tables: Record<string, Row[]> = {
    inboxes: [{ ...inbox, deleted_at: null }],
    scheduled_sends: [{
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      ...insert,
      send_at: new Date(Date.now() - 1_000).toISOString(),
      status: "pending",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      sent_at: null,
      error_detail: null,
    }],
  };
  const sent: Row[] = [];
  const deps = {
    ...server.DEFAULT_SCHEDULED_DISPATCH_DEPS,
    sendViaProvider(_inbox: Row, params: Row) {
      sent.push(params);
      return Promise.resolve({ message_id: "<m@example.com>", sent_at: new Date().toISOString() });
    },
  };
  await harness.runTool(inbox, () => harness.json({}, 404), async () => {
    // deno-lint-ignore no-explicit-any
    const response = await server.handleScheduledDispatch(tablesClient(tables) as any, deps as any);
    return await response.json();
  });
  assertEquals(tables.scheduled_sends[0].status, "sent", String(tables.scheduled_sends[0].error_detail));
  return sent;
}

Deno.test("dispatch: a scheduled reply goes out with In-Reply-To, References and the Gmail thread", async () => {
  const { insert } = await schedule("gmail", { message_id: ORIGINAL_ID });
  assert(insert);
  const sent = await dispatchStored(insert);
  assertEquals(sent.length, 1);
  assertEquals(sent[0].inReplyTo, ORIGINAL_MSGID);
  assertEquals(sent[0].references, `${ROOT_MSGID} ${ORIGINAL_MSGID}`);
  assertEquals(sent[0].threadId, ORIGINAL_THREAD);
  assertEquals(sent[0].subject, "Re: Invoice question");
  assertEquals(sent[0].to, ["customer@example.com"]);
});

Deno.test("dispatch: a plain scheduled send carries no threading headers", async () => {
  const { insert } = await schedule("gmail", { to: ["a@example.com"], subject: "Hello" });
  assert(insert);
  const [params] = await dispatchStored(insert);
  assertEquals(params.inReplyTo, undefined);
  assertEquals(params.references, undefined);
  assertEquals(params.threadId, undefined);
});

// ── scheduledThreadParams ──────────────────────────────────────────────────

Deno.test("scheduledThreadParams: reads stored values, drops anything malformed", () => {
  assertEquals(scheduledThreadParams({}), {});
  assertEquals(
    scheduledThreadParams({ in_reply_to: ORIGINAL_MSGID, references: `${ROOT_MSGID} ${ORIGINAL_MSGID}`, thread_id: "abc123" }),
    { inReplyTo: ORIGINAL_MSGID, references: `${ROOT_MSGID} ${ORIGINAL_MSGID}`, threadId: "abc123" },
  );
  assertEquals(scheduledThreadParams({ in_reply_to: "bad\r\nBcc: x@example.com" }), {});
  assertEquals(scheduledThreadParams({ thread_id: "../../x" }), {});
  assertEquals(scheduledThreadParams({ in_reply_to: 42, references: ["<a@b>"] }), {});
});
