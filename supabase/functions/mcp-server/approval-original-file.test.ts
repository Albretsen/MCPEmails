// ---------------------------------------------------------------------------
// POST /approval-original with `file`: one file of the email a forward would
// send on, or of a saved draft that waits for approval, opened on a phone.
//
// What it must never do: hand out another file than the one that was tapped, a
// file of another message than the one the request is about, or anything to a
// caller without the service key. Every name here is invented.
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "jsr:@std/assert@1";
import { draftDigest } from "./draft-send-snapshot.ts";
import { ImapClient } from "./imap-client.ts";
import { FakeImapServer } from "./imap-fake-server.ts";
import * as harness from "./provider-call-harness.ts";
import { neutralizeText } from "./text-safety.ts";

const server = await import("./index.ts");

type Row = Record<string, unknown>;

const APPROVAL_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLAN = "%PDF-1.7 the plan";
const PHOTO = "\x89PNG\r\n\x1a\n\x00\xff\x80";
const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const REF = { rfc_message_id: "m1@example.com", from: "nora@example.com", subject: "The plan" };

/** The same email as every provider holds it: two files of one name, and a name that hides its ending. */
const RAW = ["Date: Sun, 20 Dec 2026 12:00:00 +0000", "From: Nora <nora@example.com>", "To: owner@example.com", "Subject: The plan",
  "Message-ID: <m1@example.com>", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="m"', "",
  "--m", "Content-Type: text/plain; charset=utf-8", "", "See the files.",
  ...[["plan.pdf", PLAN], ["plan.pdf", PHOTO], ["invoice\u202Efdp.exe", PLAN]].flatMap(([name, content]) => ["--m",
    "Content-Type: application/pdf", "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(name)}`, "", btoa(content)]),
  "--m--", ""].join("\r\n");
/** As the web app shows them: it cleans the names of the list it gets here (lib/approvals/original.ts). */
const FILES = [["plan.pdf", PLAN], ["plan.pdf", PHOTO], ["invoicefdp.exe", PLAN]];

/** Gmail with that email as `id`. */
function gmail(id = "m1"): harness.ProviderHandler {
  const b64 = (text: string) => btoa(text).replaceAll("+", "-").replaceAll("/", "_");
  return (call) => {
    const { pathname, searchParams } = new URL(call.url);
    const file = /\/attachments\/a(\d)$/.exec(pathname);
    if (pathname.endsWith("/messages") && searchParams.get("q") === "rfc822msgid:m1@example.com") return harness.json({ messages: [{ id }] });
    if (!pathname.includes(`/messages/${id}`)) return harness.json({ error: { code: 404 } }, 404);
    if (file) return harness.json({ data: b64(FILES[Number(file[1])][1]) });
    return harness.json({ id, threadId: "t1", internalDate: "1797768000000", payload: { mimeType: "multipart/mixed",
      headers: [["Message-ID", "<m1@example.com>"], ["From", "Nora <nora@example.com>"], ["Subject", "The plan"]].map(([name, value]) => ({ name, value })),
      parts: [{ mimeType: "text/plain", body: { size: 3, data: b64("Hi.") } },
        ...["plan.pdf", "plan.pdf", "invoice\u202Efdp.exe"].map((filename, n) => ({ mimeType: "application/pdf", filename,
          body: { size: FILES[n][1].length, attachmentId: `a${n}` } }))] } });
  };
}

async function held(operation: string, payload: Row, extra: Row = {}): Promise<Row> {
  return { id: APPROVAL_ID, workspace_id: harness.WORKSPACE, inbox_id: harness.INBOX_ID, operation, payload_encrypted: true,
    payload: { v: 1, data: await harness.encryptToken(JSON.stringify(payload)) }, ...extra };
}

async function open(inbox: Row, handler: harness.ProviderHandler, approval: Row | null, body: Row, bearer = "service-role-placeholder") {
  const { value, world } = await harness.runToolWithInboxes([inbox], handler, async () => {
    const response = await server.handleRequest(new Request("https://harness.invalid/mcp-server/approval-original", {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
      body: JSON.stringify({ approval_id: APPROVAL_ID, workspace_id: harness.WORKSPACE, ...body }),
    }));
    assertEquals(response.headers.get("cache-control"), "no-store");
    if (response.headers.get("content-type") === "application/octet-stream") {
      assertEquals(response.headers.get("x-content-type-options"), "nosniff");
      const content = new Uint8Array(await response.arrayBuffer());
      assertEquals(response.headers.get("content-length"), String(content.length));
      return content;
    }
    return { code: response.status, ...await response.json() } as Row;
  }, { send_approvals: approval ? [approval] : [] });
  return { answer: value, calls: world.calls };
}

const refused = (reason: string) => ({ code: 200, status: "unavailable", reason });

Deno.test("the file of a forward's original: the one that was tapped, wherever the email is by now", async () => {
  const inbox = await harness.inboxRow("gmail");
  const forward = await held("email_forward", { message_id: "m1", original_ref: REF });
  for (const id of ["m1", "moved"]) {
    const shown = (await open(inbox, gmail(id), forward, {})).answer as Row;
    assertEquals((shown.attachments as Row[]).map((a) => [neutralizeText(String(a.filename)), a.size_bytes]), FILES.map(([name, content]) => [name, content.length]));
    for (const [position, [name, content]] of FILES.entries()) {
      assertEquals((await open(inbox, gmail(id), forward, { file: { position, name } })).answer, bytes(content), `${id} ${name}`);
    }
  }
  for (const file of [{ position: 3, name: "plan.pdf" }, { position: 2, name: "plan.pdf" }, { position: 0, name: "Plan.pdf" }]) {
    const { answer, calls } = await open(inbox, gmail(), forward, { file });
    assertEquals(answer, refused("changed"));
    assert(!calls.some((call) => call.url.includes("/attachments/")), "nothing is downloaded");
  }
  // Another email under the stored id is not the original.
  const other = await held("email_forward", { message_id: "m1", original_ref: { ...REF, subject: "Another one" } });
  assertEquals((await open(inbox, gmail(), other, { file: { position: 0, name: "plan.pdf" } })).answer, refused("not_found"));
});

Deno.test("the file of a forward's original on IMAP, one connection at a time", async () => {
  const inbox = await harness.inboxRow("gmail", {
    provider: "imap", email_address: "owner@example.com", oauth_access_token: null, oauth_refresh_token: null,
    imap_host: "imap.fake-server.example", imap_port: 993, imap_security: "tls", imap_password: await harness.encryptToken("invented"),
  });
  const connect = ImapClient.connect;
  const servers: FakeImapServer[] = [];
  let most = 0;
  ImapClient.connect = () => {
    servers.push(new FakeImapServer({ mailboxes: [{ name: "INBOX", messages: [{ uid: 7, flags: [], raw: RAW }] }] }));
    most = Math.max(most, servers.filter((one) => !one.commands.some((command) => command.startsWith("LOGOUT"))).length);
    return Promise.resolve(servers.at(-1)!.client());
  };
  try {
    const forward = await held("email_forward", { message_id: "INBOX:7", original_ref: REF });
    const none: harness.ProviderHandler = () => harness.json({}, 404);
    const shown = (await open(inbox, none, forward, {})).answer as Row;
    assertEquals((shown.attachments as Row[]).map((a) => neutralizeText(String(a.filename))), FILES.map(([name]) => name));
    for (const [position, [name, content]] of FILES.entries()) {
      assertEquals((await open(inbox, none, forward, { file: { position, name } })).answer, bytes(content), name);
    }
    assertEquals(most, 1);
  } finally {
    ImapClient.connect = connect;
  }
});

Deno.test("the file of a saved draft that waits for approval: only while it is the draft that was reviewed", async () => {
  const inbox = await harness.inboxRow("gmail", { send_approval_required: true });
  const drafts = (raw: string): harness.ProviderHandler => (call) =>
    new URL(call.url).pathname.endsWith("/drafts/d1")
      ? harness.json({ id: "d1", message: { id: "m1", threadId: "t1", internalDate: "1797768000000", payload: { headers: [] }, raw: btoa(raw).replaceAll("+", "-").replaceAll("/", "_") } })
      : harness.json({ error: { code: 404 } }, 404);
  const digest = (await harness.runTool(inbox, drafts(RAW), async () => {
    // deno-lint-ignore no-explicit-any
    return await draftDigest(await server.readDraftForApproval(inbox as any, "d1") as any);
  })).value;
  const draft = await held("draft_send", { draft_id: "d1", draft_digest: digest });
  for (const [position, [name, content]] of FILES.entries()) {
    assertEquals((await open(inbox, drafts(RAW), draft, { file: { position, name } })).answer, bytes(content), name);
  }
  assertEquals((await open(inbox, drafts(RAW), draft, {})).answer, { code: 200, status: "ok" });
  const file = { position: 0, name: "plan.pdf" };
  assertEquals((await open(inbox, drafts(RAW), draft, { file: { ...file, position: 9 } })).answer, refused("changed"));
  assertEquals((await open(inbox, drafts(RAW.replace("See the files.", "Other words.")), draft, { file })).answer, refused("draft_changed"));
  assertEquals((await open(inbox, () => harness.json({ error: { code: 404 } }, 404), draft, { file })).answer, refused("draft_gone"));
});

Deno.test("a file is refused without the key, without a request it belongs to, when it is too large, and when it is only a link", async () => {
  const inbox = await harness.inboxRow("gmail");
  const file = { position: 0, name: "plan.pdf" };
  const forward = await held("email_forward", { message_id: "m1", original_ref: REF });
  const stranger = await open(inbox, gmail(), forward, { file }, "someone-else");
  assertEquals([stranger.answer, stranger.calls.length], [{ code: 401, error: "unauthorized" }, 0]);
  for (const wrong of [null, {}, "0", { position: -1, name: "plan.pdf" }, { position: "0", name: "plan.pdf" }, { position: 0 }, { position: 0, name: "x".repeat(1001) }]) {
    assertEquals((await open(inbox, gmail(), forward, { file: wrong })).answer, { code: 400, error: "invalid_body" });
  }
  for (const none of [null, await held("email_send", { to: ["nora@example.com"] })]) {
    const { answer, calls } = await open(inbox, gmail(), none, { file });
    assertEquals([answer, calls.length], [refused("not_forward"), 0]);
  }

  const outlook = await harness.inboxRow("outlook");
  const graph: harness.ProviderHandler = (call) =>
    new URL(call.url).pathname.endsWith("/attachments")
      ? harness.json({ value: [{ id: "a1", name: "film.mov", size: 26 * 1024 * 1024, "@odata.type": "#microsoft.graph.fileAttachment" },
        { id: "a2", name: "Shared", size: 10, "@odata.type": "#microsoft.graph.referenceAttachment" }] })
      : harness.json({ id: "m1", hasAttachments: true, internetMessageId: "<m1@example.com>", subject: "The plan", from: { emailAddress: { address: "nora@example.com" } } });
  for (const [position, name, reason] of [[0, "film.mov", "too_large"], [1, "Shared", "unavailable"]] as const) {
    const { answer, calls } = await open(outlook, graph, forward, { file: { position, name } });
    assertEquals(answer, refused(reason));
    assert(!calls.some((call) => call.url.includes("$value")));
  }
});
