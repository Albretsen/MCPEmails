import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  agoText,
  collisionMetaOf,
  collisionRefusal,
  isCollisionRefusal,
  messageIdsIn,
  parseRecentReplies,
  REPLY_COLLISION_META_KEY,
  replyCollisionCheck,
  threadHash,
  threadKey,
  wantsSendAnyway,
} from "./reply-collision.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");

Deno.test("messageIdsIn reads bracketed ids in order, and a bare id", () => {
  assertEquals(messageIdsIn("<a@x> <b@y>\r\n <c@z>"), ["a@x", "b@y", "c@z"]);
  assertEquals(messageIdsIn(["<a@x>", "<b@y>"]), ["a@x", "b@y"]);
  assertEquals(messageIdsIn("a@x"), ["a@x"]);
  assertEquals(messageIdsIn(null), []);
  assertEquals(messageIdsIn("no id here"), []);
});

Deno.test("threadKey: a reply and its draft agree on the root", () => {
  // email_reply reads the answered message: its References, then its own id.
  const fromAnswered = threadKey({ provider: "imap", references: "<root@x> <mid@x>", messageId: "<m@x>" });
  // A draft of that reply carries References = the answered one's + its id.
  const fromDraft = threadKey({ provider: "imap", references: "<root@x> <mid@x> <m@x>", inReplyTo: "<m@x>" });
  assertEquals(fromAnswered, "m:root@x");
  assertEquals(fromDraft, "m:root@x");
  // A first reply: the answered message is the root.
  assertEquals(threadKey({ provider: "gmail", references: null, messageId: "<m@x>" }), "m:m@x");
  assertEquals(threadKey({ provider: "gmail", references: "<m@x>", inReplyTo: "<m@x>" }), "m:m@x");
});

Deno.test("threadKey: Outlook uses the conversation id, and nothing gives null", () => {
  assertEquals(threadKey({ provider: "outlook", conversationId: "AAQk=" }), "o:AAQk=");
  assertEquals(threadKey({ provider: "outlook", conversationId: null, inReplyTo: "<m@x>" }), "m:m@x");
  assertEquals(threadKey({ provider: "imap" }), null);
});

Deno.test("threadHash is per inbox and hex", async () => {
  const a = await threadHash("inbox-a", "m:root@x");
  const b = await threadHash("inbox-b", "m:root@x");
  assert(/^[0-9a-f]{64}$/.test(a));
  assert(a !== b);
  assertEquals(a, await threadHash("inbox-a", "m:root@x"));
});

Deno.test("wantsSendAnyway only for a literal true", () => {
  assertEquals(wantsSendAnyway({ send_anyway: true }), true);
  assertEquals(wantsSendAnyway({ send_anyway: "true" }), false);
  assertEquals(wantsSendAnyway({}), false);
  assertEquals(wantsSendAnyway(null), false);
});

Deno.test("parseRecentReplies: name, else email, newest first, malformed dropped", () => {
  const replies = parseRecentReplies([
    { sent_at: "2026-12-01T11:50:00Z", name: null, email: "kari@example.com" },
    { sent_at: "2026-12-01T11:56:00Z", name: "Ola", email: "ola@example.com" },
    { sent_at: "not a date", name: "X" },
    null,
  ]);
  assertEquals(replies, [
    { sentAt: "2026-12-01T11:56:00Z", who: "Ola" },
    { sentAt: "2026-12-01T11:50:00Z", who: "kari@example.com" },
  ]);
  assertEquals(parseRecentReplies("nope"), []);
});

Deno.test("agoText", () => {
  assertEquals(agoText("2026-12-01T11:59:40Z", NOW), "just now");
  assertEquals(agoText("2026-12-01T11:59:00Z", NOW), "1 minute ago");
  assertEquals(agoText("2026-12-01T11:56:00Z", NOW), "4 minutes ago");
  assertEquals(agoText("2026-12-01T10:30:00Z", NOW), "1 hour ago");
  assertEquals(agoText("2026-12-01T09:00:00Z", NOW), "3 hours ago");
});

Deno.test("collisionRefusal: isError text names who and when, details in _meta", () => {
  const r = collisionRefusal("email_reply", [{ sentAt: "2026-12-01T11:56:00Z", who: "Ola" }], NOW);
  assertEquals(r.result.isError, true);
  assertEquals(r.logErrorCode, "reply_collision");
  const text = r.result.content[0].text;
  assertStringIncludes(text, "email_reply: not sent. Ola replied to this conversation 4 minutes ago.");
  assertStringIncludes(text, "send_anyway: true");
  const meta = collisionMetaOf(r.result);
  assertEquals(meta, {
    message: "Ola replied to this conversation 4 minutes ago.",
    replied_by: "Ola",
    replied_at: "2026-12-01T11:56:00Z",
  });
  assert(REPLY_COLLISION_META_KEY in r.result._meta);
  // Someone unknown still reads as a sentence.
  const anon = collisionRefusal("draft_send", [{ sentAt: "2026-12-01T11:59:50Z", who: null }], NOW);
  assertStringIncludes(anon.result.content[0].text, "Someone else replied to this conversation just now.");
});

/** A fake db answering the three RPCs. */
function fakeDb(opts: { shared: boolean; recent?: unknown; failRecent?: boolean }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return {
    calls,
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      if (fn === "inbox_reply_shared") return Promise.resolve({ data: opts.shared, error: null });
      if (fn === "reply_thread_recent") {
        return Promise.resolve(opts.failRecent ? { data: null, error: { message: "boom" } } : { data: opts.recent ?? [], error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  };
}

const base = {
  tool: "email_reply",
  inboxId: "inbox-1",
  userId: "user-b",
  apiKeyId: "key-b",
  sendAnyway: false,
  nowMs: NOW,
};

Deno.test("check: a mailbox only one person sends from is never read or stopped", async () => {
  const db = fakeDb({ shared: false });
  let read = false;
  const r = await replyCollisionCheck(db, { ...base, facts: () => { read = true; return Promise.resolve({ key: "m:a@x", sinceIso: null }); } });
  assertEquals(isCollisionRefusal(r), false);
  assertEquals(r, { record: null });
  assertEquals(read, false);
  assertEquals(db.calls.map((c) => c.fn), ["inbox_reply_shared"]);
});

Deno.test("check: shared, nobody else replied: passes and records the thread", async () => {
  const db = fakeDb({ shared: true, recent: [] });
  const r = await replyCollisionCheck(db, { ...base, facts: () => Promise.resolve({ key: "m:a@x", sinceIso: "2026-12-01T11:00:00Z" }) });
  assertEquals(isCollisionRefusal(r), false);
  if (isCollisionRefusal(r)) return;
  assertEquals(r.record?.threadHash, await threadHash("inbox-1", "m:a@x"));
  const recent = db.calls.find((c) => c.fn === "reply_thread_recent")!;
  assertEquals(recent.args.p_since, "2026-12-01T11:00:00Z");
  assertEquals(recent.args.p_user_id, "user-b");
  assertEquals(recent.args.p_api_key_id, "key-b");
});

Deno.test("check: shared, a teammate replied 4 minutes ago: stopped with their name", async () => {
  const db = fakeDb({ shared: true, recent: [{ sent_at: "2026-12-01T11:56:00Z", name: "Ola", email: "ola@example.com" }] });
  const r = await replyCollisionCheck(db, { ...base, facts: () => Promise.resolve({ key: "m:a@x", sinceIso: null }) });
  assert(isCollisionRefusal(r));
  assertStringIncludes(r.result.content[0].text, "Ola replied to this conversation 4 minutes ago.");
});

Deno.test("check: send_anyway sends and still records, without reading replies", async () => {
  const db = fakeDb({ shared: true, recent: [{ sent_at: "2026-12-01T11:56:00Z", name: "Ola" }] });
  const r = await replyCollisionCheck(db, { ...base, sendAnyway: true, facts: () => Promise.resolve({ key: "m:a@x", sinceIso: null }) });
  assertEquals(isCollisionRefusal(r), false);
  if (isCollisionRefusal(r)) return;
  assert(r.record);
  assertEquals(db.calls.some((c) => c.fn === "reply_thread_recent"), false);
});

Deno.test("check: fails open when the facts or the read fail, or there is no thread", async () => {
  const throwing = await replyCollisionCheck(fakeDb({ shared: true }), { ...base, facts: () => Promise.reject(new Error("imap down")) });
  assertEquals(throwing, { record: null });
  const noThread = await replyCollisionCheck(fakeDb({ shared: true }), { ...base, facts: () => Promise.resolve({ key: null, sinceIso: null }) });
  assertEquals(noThread, { record: null });
  const readFails = await replyCollisionCheck(fakeDb({ shared: true, failRecent: true }), { ...base, facts: () => Promise.resolve({ key: "m:a@x", sinceIso: null }) });
  assertEquals(isCollisionRefusal(readFails), false);
});
