// What the OAuth-only endpoint may do to a mailbox, against a fake IMAP server
// (Fastmail, Zoho) and a fake Microsoft Graph: drafts, permissions, approvals
// and files named by reference.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { ImapClient } from "../mcp-server/imap-client.ts";
import { FakeImapServer, type FakeMailbox, fakeMessageWithAttachment } from "../mcp-server/imap-fake-server.ts";
import { call, type CallOptions, fastmail, type Graph, inboxKey, outlook, SCOPES, sent, world, zoho } from "./surface-harness.ts";

type Row = Record<string, unknown>;

// ── A mailbox on Fastmail or Zoho ──────────────────────────────────────────

const mail = (uid: number, flags: string[], headers = "") => ({
  uid, flags,
  raw: `${headers}From: Bob <bob@example.com>\r\nTo: fastmail@example.com\r\nSubject: Mail ${uid}\r\nMessage-ID: <${uid}@example.com>\r\n` +
    `Date: Fri, 2 Jan 2026 00:00:00 +0000\r\nContent-Type: text/plain\r\n\r\nBody ${uid}\r\n`,
});
const RECEIVED = "Received: from mx.example.com; Fri, 2 Jan 2026 00:00:00 +0000\r\n";
/** INBOX:5 was received, Sent:3 was sent, Drafts:9 is a draft, and Drafts:8 is received mail someone filed there. */
const fresh = (): FakeMailbox[] => [
  { name: "INBOX", messages: [mail(5, [], RECEIVED), fakeMessageWithAttachment(7)] },
  { name: "Sent", attrs: ["\\Sent"], messages: [mail(3, ["\\Seen"])] },
  { name: "Drafts", attrs: ["\\Drafts"], messages: [mail(8, [], RECEIVED), mail(9, ["\\Draft"])] },
  { name: "Trash", attrs: ["\\Trash"], messages: [] },
  { name: "Work", messages: [] },
];
let boxes: FakeMailbox[] = [];
let uidplus = true;
let dials = 0;
const shape = () => JSON.stringify(boxes.map(({ name, messages }) => [name, messages.map(({ uid, flags }) => [uid, flags])]));

ImapClient.connect = () => {
  const capabilities = ["IMAP4rev1", "UIDPLUS", "MOVE"];
  const client = new FakeImapServer({ mailboxes: boxes, capabilities, uidplus }).client();
  return Promise.resolve(Object.assign(client, {
    capabilities: new Set(capabilities),
    appendWithFlags: (folder: string, raw: string | Uint8Array) => {
      const box = boxes.find(({ name }) => name === folder)!;
      const uid = Math.max(0, ...box.messages.map((message) => message.uid)) + 1;
      box.messages.push({ uid, flags: ["\\Draft"], raw: typeof raw === "string" ? raw : new TextDecoder("latin1").decode(raw) });
      return Promise.resolve({ ok: true, uid });
    },
  }) as unknown as ImapClient);
};
Deno.connect = (() => {
  dials++;
  return Promise.reject(new Error("no mail leaves a test"));
}) as unknown as typeof Deno.connect;
Deno.resolveDns = ((_name: string, type: string) => Promise.resolve(type === "A" ? ["93.184.215.14"] : [])) as unknown as typeof Deno.resolveDns;

const server = (host: string) => ({
  imap_port: 993, imap_security: "tls", imap_username: null, smtp_host: host, smtp_port: 465, smtp_security: "tls", smtp_tls: true, relay_mode: null,
});
const IMAP_BOXES: Row[] = [{ ...fastmail, ...server("smtp.fastmail.com") }, { ...zoho, ...server("smtppro.zoho.eu") }];
const NO_DELETE = SCOPES.filter((scope) => scope !== "delete:email");

/** One call on a fresh copy of the mailbox, and whether the mailbox is as it was. */
async function onMail(box: Row, tool: string, args: Row, opts: CallOptions = {}) {
  boxes = fresh();
  dials = 0;
  const before = shape();
  const out = await call(tool, { inbox_id: box.id, ...args }, { inboxes: [box], ...opts });
  return { ...out, untouched: shape() === before, folders: Object.fromEntries(boxes.map(({ name, messages }) => [name, messages.map(({ uid }) => uid)])) };
}

/** The key of this call was given back, not settled (completeOutboundIdempotency). */
const released = (out: Awaited<ReturnType<typeof call>>) =>
  out.calls.some(({ label, query }) => label === "DELETE outbound_idempotency" && query.has("request_digest")) &&
  !out.labels.includes("PATCH outbound_idempotency");

Deno.test("Fastmail and Zoho: a received or sent message is not a draft, and stays as it is", async () => {
  for (const box of IMAP_BOXES) {
    for (const draft_id of ["INBOX:5", "Sent:3", "Drafts:8"]) {
      for (const [tool, args, inbox] of [
        ["draft_send", {}, box], ["draft_send", { to: ["a@example.com"] }, box],
        ["draft_send", {}, { ...box, send_approval_required: true }], ["draft_send", { to: ["a@example.com"] }, { ...box, send_approval_required: true }],
        ["draft_update", { subject: "x" }, box], ["draft_update", { to: ["a@example.com"] }, box], ["draft_update", { body: "x" }, box],
        ["draft_delete", {}, box],
      ] as [string, Row, Row][]) {
        const out = await onMail(inbox, tool, { draft_id, ...args });
        const label = `${box.service} ${tool} ${draft_id} ${JSON.stringify(args)}: ${out.text}`;
        assertEquals([out.answer.error_code, out.answer.retryable, out.untouched, dials], ["draft_not_found", false, true, 0], label);
        assertEquals(out.w.inserted.send_approvals, undefined, label);
      }
    }
  }
});

Deno.test("Fastmail and Zoho: a real draft is still changed, deleted and sent", async () => {
  for (const box of IMAP_BOXES) {
    const changed = await onMail(box, "draft_update", { draft_id: "Drafts:9", subject: "x" });
    assertEquals([changed.answer.draft_id, changed.folders.Drafts], ["Drafts:10", [8, 10]], changed.text);
    const deleted = await onMail(box, "draft_delete", { draft_id: "Drafts:9" });
    assertEquals([deleted.result.isError ?? false, deleted.folders.Drafts], [false, [8]], deleted.text);
  }
  await onMail(IMAP_BOXES[0], "draft_send", { draft_id: "Drafts:9", to: ["a@example.com"] });
  assert(dials > 0);
});

Deno.test("Fastmail and Zoho: mail goes to Drafts, like to Trash, only with delete:email", async () => {
  for (const box of IMAP_BOXES) {
    for (const [tool, args] of [["email_move", { message_id: "INBOX:5" }], ["email_move_batch", { message_ids: ["INBOX:5"] }], ["email_copy", { message_id: "Sent:3" }]] as [string, Row][]) {
      const to = (destination_folder_id: string, scopes: string[]) => onMail(box, tool, { ...args, destination_folder_id }, { key: inboxKey({ scopes }) });
      for (const destination of ["drafts", "Drafts", "trash"]) {
        const out = await to(destination, NO_DELETE);
        assertEquals([out.status, out.untouched], [403, true], `${tool} ${destination}: ${out.text}`);
        assertStringIncludes(out.headers["www-authenticate"], "delete:email");
      }
      assertEquals((await to("Work", NO_DELETE)).folders.Work.length, 1, tool);
      assertEquals((await to("drafts", SCOPES)).folders.Drafts.length, 3, tool);
    }
  }
});

Deno.test("Fastmail and Zoho: a deleted message and a renamed folder come back with their new id", async () => {
  for (const box of IMAP_BOXES) {
    const trashed = await onMail(box, "email_delete", { message_id: "INBOX:5" });
    assertEquals([trashed.answer.new_message_id, trashed.answer.notes], ["Trash:1", undefined], trashed.text);
    const erased = await onMail(box, "email_delete", { message_id: "INBOX:5", permanent: true });
    assertEquals([erased.answer.success, erased.answer.new_message_id, erased.answer.notes, erased.folders.Trash], [true, undefined, undefined, []], erased.text);
    uidplus = false;
    const unknown = await onMail(box, "email_delete", { message_id: "INBOX:5" });
    uidplus = true;
    assertEquals(unknown.answer.new_message_id, undefined);
    assertStringIncludes(unknown.answer.notes[0], "The new message id is not known");
    const renamed = await onMail(box, "folder_rename", { folder_id: "Work", new_name: "Work2" });
    assertEquals([renamed.answer.folder_id, renamed.answer.new_name], ["Work2", "Work2"], renamed.text);
  }
});

Deno.test("a mailbox that reviews bulk changes first: the call is refused, no plan is made", async () => {
  const [box] = IMAP_BOXES;
  for (const [tool, args] of [
    ["email_delete_batch", { message_ids: ["INBOX:5"] }], ["email_delete_batch", { message_ids: ["INBOX:5"], permanent: true }],
    ["email_move_batch", { message_ids: ["INBOX:5"], destination_folder_id: "Work" }],
  ] as [string, Row][]) {
    const out = await onMail({ ...box, bulk_review_mode: "plan" }, tool, { ...args, idempotency_key: "k" });
    assertEquals([out.result.isError, out.answer.error_code, out.answer.retryable, out.untouched], [true, "bulk_review_required", false, true], out.text);
    assertStringIncludes(out.answer.message, "nothing was changed");
    assertEquals(out.w.inserted.bulk_plans, undefined);
    assert(released(out), out.labels.join());
    assertEquals((await onMail(box, tool, args)).untouched, false);
  }
});

// ── A mailbox at Microsoft ─────────────────────────────────────────────────

const file = (size: number) => ({ "@odata.type": "#microsoft.graph.fileAttachment", id: "at1", name: "a.bin", contentType: "application/octet-stream", size, isInline: false, contentBytes: "aGk=" });
/** m1 was received and has no file, m2 has one of 9 MB, d1 is a draft; anything else is not there. */
const graph: Graph = (path, { method }) => {
  const [, message, rest = ""] = path.match(/\/messages\/([^/]+)(.*)$/) ?? [];
  if (path.endsWith("/sendMail") || rest === "/send") return new Response(null, { status: 202 });
  if (!message) return Response.json({ value: [] });
  if (!["m1", "m2", "d1"].includes(message)) return Response.json({ error: { code: "ErrorItemNotFound", message: "gone" } }, { status: 404 });
  const files = message === "m2" ? [file(9_000_000)] : [];
  if (rest.endsWith("/$value")) return new Response(new Uint8Array(2));
  if (rest.startsWith("/attachments/")) return Response.json(files[0] ?? {});
  if (rest === "/attachments") return Response.json({ value: files });
  return Response.json({
    id: method === "POST" ? "d1" : message, isDraft: message === "d1", conversationId: "c1", subject: "s", hasAttachments: files.length > 0, attachments: files,
    from: { emailAddress: { address: "bob@example.com" } }, toRecipients: [{ emailAddress: { address: "carol@example.com" } }], ccRecipients: [], bccRecipients: [], replyTo: [],
    receivedDateTime: "2026-01-01T00:00:00Z", body: { contentType: "text", content: "b" }, bodyPreview: "b", isRead: true,
    internetMessageId: "<m1@example.com>", internetMessageHeaders: [], categories: [],
  });
};
const onOutlook = (tool: string, args: Row, opts: CallOptions = {}, inbox: Row = outlook) =>
  call(tool, { inbox_id: inbox.id, ...args }, { inboxes: [inbox], graph, ...opts });
const writes = () => sent.filter(({ method, path }) => method !== "GET" && !path.includes("/token"));

Deno.test("Microsoft: a received message is not a draft, and nothing is written to it", async () => {
  for (const [tool, args, inbox] of [
    ["draft_update", { body: "x" }], ["draft_update", { subject: "x" }], ["draft_update", { to: ["a@example.com"] }], ["draft_delete", {}],
    ["draft_send", {}], ["draft_send", { to: ["a@example.com"] }], ["draft_send", { to: ["a@example.com"] }, { ...outlook, send_approval_required: true }],
  ] as [string, Row, Row?][]) {
    const out = await onOutlook(tool, { draft_id: "m1", ...args }, {}, inbox);
    assertEquals([out.answer.error_code, writes()], ["draft_not_found", []], `${tool} ${JSON.stringify(args)}: ${out.text}`);
    assertEquals(out.w.inserted.send_approvals, undefined);
  }
  for (const [tool, args] of [["draft_update", { body: "x" }], ["draft_send", { to: ["a@example.com"] }]] as [string, Row][]) {
    const out = await onOutlook(tool, { draft_id: "d1", ...args });
    assert(!out.result.isError && writes().length > 0, out.text);
  }
});

const SENDS: [string, Row][] = [
  ["email_send", { to: ["a@example.com"], subject: "s", body: "b" }], ["email_reply", { message_id: "m1", body: "b" }],
  ["email_forward", { message_id: "m1", to: ["a@example.com"] }], ["draft_send", { draft_id: "d1" }],
  ["draft_send", { draft_id: "d1", to: ["a@example.com"] }],
];

Deno.test("a send that would wait for an approval is refused: nothing sent, stored or announced", async () => {
  const review = { ...outlook, send_approval_required: true };
  for (const [reason, opts, inbox] of [
    ["mailbox review", {}, review],
    ["recipient rule", { world: { workspace: { ...world().workspace, allowed_recipient_domains: ["allowed.example"] } } }, outlook],
    ["fan-out brake", { db: (target) => target === "rpc/outbound_send_gate" ? Response.json({ decision: "hold", newly_tripped: true, retry_at: "2027-01-01T00:00:00Z" }) : null }, outlook],
  ] as [string, CallOptions, Row][]) {
    for (const [tool, args] of SENDS) {
      const out = await onOutlook(tool, { ...args, idempotency_key: "k" }, opts, inbox);
      const label = `${reason} ${tool}: ${out.text}`;
      assertEquals(out.answer, {
        error_code: "approval_required", retryable: false,
        message: "This email needs an approval that this connection cannot give. Nothing was sent. Save it as a draft instead.",
      }, label);
      assertEquals([out.result.isError, sent.filter(({ path }) => /sendMail|\/send$/.test(path))], [true, []], label);
      assertEquals([out.w.inserted.send_approvals, out.labels.includes("RPC emit_system_event")], [undefined, false], label);
      assert(released(out), label);
      if (reason === "mailbox review") assertEquals(writes(), [], label);
    }
  }
  for (const [tool, args] of SENDS) {
    const out = await onOutlook(tool, args);
    assert(!out.result.isError && sent.some(({ path }) => /sendMail|\/send$/.test(path)), `${tool}: ${out.text}`);
  }
});

const ATTACHING: [string, Row][] = [
  ["email_send", { to: ["a@example.com"], subject: "s", body: "b" }], ["email_reply", { message_id: "m1", body: "b" }],
  ["email_forward", { message_id: "m1", to: ["a@example.com"] }], ["draft_create", { body: "b" }], ["draft_reply", { message_id: "m1", body: "b" }],
  ["draft_update", { draft_id: "d1", body: "b" }],
];
const INLINE = { filename: "a.txt", mime_type: "text/plain", data: "aGk=" };

Deno.test("a wrong file reference says which entry and why, and is not offered for a retry", async () => {
  for (const [reference, code] of [
    [{ source_message_id: "zz" }, "message_not_found"], [{ source_message_id: "m1" }, "no_attachments"],
    [{ source_message_id: "m2", attachment_index: 9 }, "attachment_index_out_of_range"], [{ source_message_id: "m2", filename: "no.txt" }, "attachment_not_found"],
  ] as [Row, string][]) {
    for (const [tool, args] of ATTACHING) {
      const out = await onOutlook(tool, { ...args, attachments: [INLINE, reference], idempotency_key: "k" });
      const label = `${tool} ${code}: ${out.text}`;
      assertEquals([out.result.isError, out.answer.error_code, out.answer.index, out.answer.retryable], [true, code, 1, false], label);
      const isSend = tool.startsWith("email_");
      assertStringIncludes(out.answer.message, `attachments[1] could not be used, so nothing was ${isSend ? "sent" : "saved"}.`);
      assertEquals(writes(), [], label);
      if (isSend) assert(released(out), label);
    }
  }
});

Deno.test("files over 15 MB in total, given or named: the limit and that nothing happened", async () => {
  const big = { ...INLINE, data: "eHh4".repeat(16 * 349_526) };
  for (const attachments of [[big], [{ source_message_id: "m2" }, { source_message_id: "m2" }]]) {
    for (const [tool, args] of ATTACHING) {
      const out = await onOutlook(tool, { ...args, attachments });
      assertEquals([out.answer.error_code, out.answer.retryable], ["attachment_too_large", false], `${tool}: ${out.text}`);
      assertEquals(out.answer.message, "The attachments are over 15 MB in total. Nothing was sent or saved. Attach fewer or smaller files.");
      assertEquals(writes(), []);
    }
  }
});

Deno.test("a file the provider could not give right now stays a retryable failure", async () => {
  const down: Graph = (path, init) => path.includes("/messages/m2") ? Response.json({ error: { code: "x" } }, { status: 503 }) : graph(path, init);
  const out = await onOutlook("email_send", { ...ATTACHING[0][1], attachments: [{ source_message_id: "m2" }] }, { graph: down });
  assertEquals([out.answer.error_code, out.answer.retryable, out.answer.index], ["provider_not_sent", true, undefined], out.text);
});
