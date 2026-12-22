// ---------------------------------------------------------------------------
// What a reviewer approves is what is sent: a held reply, forward or schedule
// stores its signature and its files, and the approved run uses the stored ones.
//
// Before 2026-12-22 these three stored the caller's raw arguments. The
// signature was read from the inbox, and a file named by reference was fetched,
// AFTER approval, so both could change once a person had said yes.
//
// Real executors, dispatcher and crypto; Gmail and PostgREST are faked
// (provider-call-harness). Every address is a reserved example domain.
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import * as harness from "./provider-call-harness.ts";
import { heldReplyForwardArgs, heldSchedulePayload } from "./signature-compose.ts";

const server = await import("./index.ts");

type Row = Record<string, unknown>;

const SIGNED = { signature_enabled: true, signature_text: "Dana Approved", signature_html: null, signature_reply_mode: "always" };
const FILE_BYTES = "the approved bytes";

async function decryptStored(ciphertext: string): Promise<Row> {
  const key = await crypto.subtle.importKey("raw", new Uint8Array(32).fill(0x5a), { name: "AES-GCM" }, false, ["decrypt"]);
  const all = Uint8Array.from(atob(ciphertext.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), tagLength: 128 }, key, all.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

const SOURCE: harness.FakeGmailMessage = {
  id: "src-1",
  threadId: "t-1",
  from: "Partner <partner@example.com>",
  to: "owner@gmail-harness.example",
  subject: "Contract",
  text: "Here it is.",
} as harness.FakeGmailMessage;

/** Gmail with one message carrying one file. */
const gmail: harness.ProviderHandler = (call) => {
  const url = new URL(call.url);
  if (url.pathname.includes("/attachments/")) {
    return harness.json({ size: FILE_BYTES.length, data: harness.b64url(FILE_BYTES) });
  }
  if (url.pathname.endsWith("/messages/src-1")) {
    const full = harness.gmailFull(SOURCE) as { payload: Row };
    full.payload = {
      ...full.payload,
      mimeType: "multipart/mixed",
      parts: [
        { partId: "0", mimeType: "text/plain", filename: "", headers: [], body: { size: 5, data: harness.b64url("Hello") } },
        {
          partId: "1", mimeType: "application/pdf", filename: "contract.pdf",
          headers: [{ name: "Content-Disposition", value: "attachment; filename=contract.pdf" }],
          body: { size: FILE_BYTES.length, attachmentId: "att-1" },
        },
      ],
    };
    return harness.json(full);
  }
  return harness.json({ error: { code: 404 } }, 404);
};

async function hold(tool: string, args: Row) {
  const inbox = await harness.inboxRow("gmail", { send_approval_required: true, ...SIGNED });
  const { world, value } = await harness.runTool(inbox, gmail, () =>
    server.dispatchExecutor(tool, { inbox_id: harness.INBOX_ID, ...args }, harness.API_KEY));
  const insert = world.db.find((c) => c.method === "POST" && c.target === "send_approvals");
  return { insert, value, payload: insert ? await decryptStored(String(((insert.body as Row).payload as Row).data)) : null };
}

for (const [tool, args] of [
  ["email_reply", { message_id: "src-1", body: "Signed as agreed." }],
  ["email_forward", { message_id: "src-1", to: ["third@example.com"], body: "Signed as agreed." }],
] as Array<[string, Row]>) {
  Deno.test(`held ${tool}: the approval holds the file's bytes and the signed text`, async () => {
    const { payload, value } = await hold(tool, { ...args, attachments: [{ source_message_id: "src-1", attachment_index: 0 }] });
    assert(payload, `an approval row was written: ${JSON.stringify(value)}`);
    const files = payload.attachments as Row[];
    assertEquals(files.length, 1);
    assertEquals(files[0].filename, "contract.pdf");
    assertEquals(atob(String(files[0].data)), FILE_BYTES);
    assert(!("source_message_id" in files[0]), "no reference left to resolve after approval");
    assertEquals(payload.body, "Signed as agreed.\n\n-- \nDana Approved");
    assertEquals(payload.include_signature, false);
    assertEquals(payload.message_id, "src-1");
  });

  Deno.test(`held ${tool}: a file that cannot be read is refused, not queued`, async () => {
    const { insert, value } = await hold(tool, { ...args, attachments: [{ source_message_id: "gone", attachment_index: 0 }] });
    assertEquals(insert, undefined);
    assertStringIncludes(JSON.stringify(value), "attachments[0]");
  });
}

Deno.test("held schedule_create: the approval holds the signed text and HTML", async () => {
  const { payload } = await hold("schedule_create", {
    to: ["partner@example.com"], subject: "Notes", body: "See you.",
    send_at: new Date(Date.now() + 3_600_000).toISOString(),
  });
  assert(payload);
  assertEquals(payload.body, "See you.\n\n-- \nDana Approved");
  assertStringIncludes(String(payload.html_body), "Dana Approved");
  assertEquals(payload.include_signature, false);
});

Deno.test("held arguments: an opt-out stays unsigned, and storing twice signs once", () => {
  const args = { message_id: "m", body: "Hi", include_signature: false };
  assertEquals(heldReplyForwardArgs(args, SIGNED, null), args);
  const once = heldReplyForwardArgs({ message_id: "m", body: "Hi", html_body: "<p>Hi</p>" }, SIGNED, null);
  assertEquals(heldReplyForwardArgs(once, { ...SIGNED, signature_text: "Changed" }, null), once);
  assertStringIncludes(String(once.html_body), "Dana Approved");
  const never = heldReplyForwardArgs({ body: "Hi" }, { ...SIGNED, signature_reply_mode: "never" }, null);
  assertEquals(never, { body: "Hi", include_signature: false });
  const scheduled = heldSchedulePayload({ body: "Hi" }, SIGNED);
  assertEquals(heldSchedulePayload(scheduled, { ...SIGNED, signature_text: "Changed" }), scheduled);
});
