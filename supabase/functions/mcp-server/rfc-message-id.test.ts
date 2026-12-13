// One Message-ID format in results, and the rfc_message_id field (blind test
// round 2, 2026-12-13). See rfc-message-id.ts.

import { assert, assertEquals, assertStrictEquals } from "jsr:@std/assert@1";
import { bareMessageId, bareMessageIds, draftReplyIds, rfcIdOutcome, withRfcMessageIdFields } from "./rfc-message-id.ts";
import { draftCardToolResult, draftReceiptEnvelope } from "./mcp-app-drafts.ts";
import { looksLikeRfcMessageId } from "./reminders-engine.ts";
import { imapFolderRoles } from "./folder-overrides.ts";
import type { MailboxListEntry } from "./imap-folder-target.ts";

const SRC = new URL("./index.ts", import.meta.url);

Deno.test("bareMessageId: brackets, whitespace and folding removed", () => {
  assertEquals(bareMessageId("<abc.1@mail.example>"), "abc.1@mail.example");
  assertEquals(bareMessageId("  <abc@x>\r\n "), "abc@x");
  assertEquals(bareMessageId("abc@x"), "abc@x");
  assertEquals(bareMessageId(null), null);
  assertEquals(bareMessageId(""), null);
  assertEquals(bareMessageIds("<a@x> <b@y>\r\n <c@z>"), ["a@x", "b@y", "c@z"]);
  assertEquals(bareMessageIds(undefined), []);
});

Deno.test("an IMAP send result gains rfc_message_id right after message_id", () => {
  const sent = { message_id: "<6f1c@mcpemails.com>", thread_id: "<6f1c@mcpemails.com>", sent_at: "t", status: "sent" };
  const out = withRfcMessageIdFields(sent);
  assertEquals(Object.keys(out), ["message_id", "rfc_message_id", "thread_id", "sent_at", "status"]);
  assertEquals(out.rfc_message_id, "6f1c@mcpemails.com");
  // Unchanged for compatibility: reminders and the cards read these.
  assertEquals(out.message_id, "<6f1c@mcpemails.com>");
  assertEquals(out.thread_id, "<6f1c@mcpemails.com>");
});

Deno.test("an IMAP reply result's in_reply_to loses its brackets", () => {
  const out = withRfcMessageIdFields({ message_id: "<r@mcpemails.com>", thread_id: "199", in_reply_to: "<o@host>" });
  assertEquals(out.in_reply_to, "o@host");
  assertEquals(out.rfc_message_id, "r@mcpemails.com");
});

Deno.test("Gmail and Outlook send results are untouched (their message_id is the provider id)", () => {
  const gmail = { message_id: "18c2f0a9b1d2e3f4", thread_id: "18c2f0a9b1d2e3f4", in_reply_to: "18c2aaaa" };
  assertStrictEquals(withRfcMessageIdFields(gmail), gmail);
  const outlook = { message_id: "AAMkAGI2THVSAAA=", thread_id: "AAQkAGI2", sent_at: "t" };
  assertStrictEquals(withRfcMessageIdFields(outlook), outlook);
  const batch = { operation: "email_forward", results: [{ message_id: "INBOX:4", status: "sent" }] };
  assertStrictEquals(withRfcMessageIdFields(batch), batch);
});

Deno.test("rfcIdOutcome rewrites text and structuredContent together, and only on a plain jsonOk result", () => {
  const sc: Record<string, unknown> = { message_id: "<a@b>", sent_at: "t" };
  const outcome = { result: { content: [{ type: "text", text: JSON.stringify(sc) }], structuredContent: sc, isError: false }, logStatus: "success" };
  const next = rfcIdOutcome(outcome);
  assertEquals(next.result.structuredContent, { message_id: "<a@b>", rfc_message_id: "a@b", sent_at: "t" });
  assertEquals(JSON.parse(next.result.content[0].text), next.result.structuredContent);
  assertEquals(next.logStatus, "success");

  const err = { result: { content: [{ type: "text", text: "no" }], isError: true } };
  assertStrictEquals(rfcIdOutcome(err), err);
  // Text that is not the JSON of structuredContent is never touched.
  const odd = { result: { content: [{ type: "text", text: "Sent." }], structuredContent: sc } };
  assertStrictEquals(rfcIdOutcome(odd), odd);
  assertStrictEquals(rfcIdOutcome(null), null);
});

Deno.test("looksLikeRfcMessageId takes the bare form too, never an IMAP or provider id", () => {
  assert(looksLikeRfcMessageId("<6f1c@mcpemails.com>"));
  assert(looksLikeRfcMessageId("6f1c@mcpemails.com"));
  assert(!looksLikeRfcMessageId("INBOX:42"));
  assert(!looksLikeRfcMessageId("Clients/bob@example.com:12"));
  assert(!looksLikeRfcMessageId("18c2f0a9b1d2e3f4"));
  assert(!looksLikeRfcMessageId("AAMkAGI2THVSAAA="));
});

Deno.test("send dispatches go through rfcIdOutcome; reads return rfc_message_id on every provider", async () => {
  const src = await Deno.readTextFile(SRC);
  for (const [name, fn] of [
    ["email_send", "executeSendEmail"],
    ["email_reply", "executeReplyToEmail"],
    ["email_forward", "executeForwardEmail"],
    ["draft_send", "executeSendDraft"],
  ]) {
    assert(
      src.includes(`if (dispatchName === "${name}") return rfcIdOutcome(await ${fn}(rawArgs, apiKey));`),
      `${name} must be wrapped`,
    );
  }
  assert(src.includes('rfc_message_id: bareMessageId(getHeader(h, "message-id")),'), "IMAP read");
  assert(src.includes('rfc_message_id: bareMessageId(hdrs["message-id"]),'), "Gmail read");
  assert(src.includes("rfc_message_id: bareMessageId(msg.internetMessageId),"), "Outlook read");
  assert(src.includes('in_reply_to: bareMessageId(hdrs["in-reply-to"]),'), "Gmail in_reply_to bare");
  assert(src.includes('in_reply_to: bareMessageId(iHeaders["in-reply-to"]),'), "Outlook in_reply_to bare");
  assert(src.includes("searched_folders: searchedFolders,"), "IMAP search names its folders");
});

function mb(name: string, ...flags: string[]): MailboxListEntry {
  return { name, delimiter: ".", flags };
}

Deno.test("imapFolderRoles: special-use flags, a literal name, then a user's pick, never two roles", () => {
  const layout = [
    mb("INBOX"),
    mb("Archives", "\\Archive"),
    mb("Junk-E-Mail", "\\Junk"),
    mb("Sent Items", "\\Sent"),
    mb("Papierkorb", "\\Trash"),
    mb("Entwürfe", "\\Drafts"),
    mb("Projects"),
  ];
  const roles = imapFolderRoles(layout, {});
  assertEquals(Object.fromEntries(roles), {
    "INBOX": "inbox",
    "Sent Items": "sent",
    "Entwürfe": "drafts",
    "Papierkorb": "trash",
    "Junk-E-Mail": "spam",
    "Archives": "archive",
  });
  // The user's pick wins over detection.
  assertEquals(imapFolderRoles(layout, { archive: "Projects" }).get("Projects"), "archive");
  // A folder literally named like the alias is what the alias resolves to.
  const literal = imapFolderRoles([...layout, mb("Spam")], {});
  assertEquals(literal.get("Spam"), "spam");
  assertEquals(literal.get("Junk-E-Mail"), undefined);
  // Two equal unflagged candidates: the resolver refuses, so no role.
  const ambiguous = imapFolderRoles([mb("INBOX"), mb("Sent Items"), mb("Sent Messages")], {});
  assertEquals([...ambiguous.values()].includes("sent"), false);
});

Deno.test("a draft send's receipt card keeps rfc_message_id (rfcIdOutcome skips a card merge)", async () => {
  const receipt = draftReceiptEnvelope({
    outcome: "sent",
    headline: "Sent",
    detail: "Sent.",
    affected_count: 1,
    dashboard_url: "https://mcpemails.com/dashboard",
    error_code: null,
  });
  const payload = withRfcMessageIdFields({ draft_id: "Drafts:2", message_id: "<d-1@mcpemails.com>", sent_at: "t" });
  const sent = draftCardToolResult(payload, receipt);
  // The merge is why the dispatch wrapper cannot add it: text is no longer the JSON of structuredContent.
  assertStrictEquals(rfcIdOutcome({ result: sent }).result, sent);
  assertEquals((sent.structuredContent as Record<string, unknown>).rfc_message_id, "d-1@mcpemails.com");
  assertEquals(JSON.parse(sent.content[0].text).rfc_message_id, "d-1@mcpemails.com");
  const src = await Deno.readTextFile(SRC);
  const fn = src.slice(src.indexOf("async function executeSendDraft("), src.indexOf("async function executeDeleteDraft("));
  assert(fn.includes("const sentFields = withRfcMessageIdFields(sentPayload"), "draft send adds rfc_message_id before the card merge");
  assert(fn.includes("result: draftCardToolResult(sentFields, sentCard),"));
});

Deno.test("a draft reply names the answered message as replying_to; in_reply_to is only ever a Message-ID", async () => {
  assertEquals(draftReplyIds("INBOX:212", "<orig.1@mail.example>"), { replying_to: "INBOX:212", in_reply_to: "orig.1@mail.example" });
  assertEquals(draftReplyIds("AAMkAGI2", null), { replying_to: "AAMkAGI2" });
  assertEquals(draftReplyIds("INBOX:3", ""), { replying_to: "INBOX:3" });
  const src = await Deno.readTextFile(SRC);
  const fn = src.slice(src.indexOf("async function executeCreateReplyDraft("), src.indexOf("async function executeSendDraft("));
  assert(!/in_reply_to: messageId/.test(fn), "no server id under in_reply_to");
  assertEquals(fn.split("...draftReplyIds(messageId, ").length, 3, "both the Outlook and the Gmail/IMAP branch");
});
