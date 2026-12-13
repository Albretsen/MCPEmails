// ---------------------------------------------------------------------------
// email_compose send and reply report `attachments_sent`: the files on the
// outgoing message (blind test, 2026-12-13: only a forward said what went
// along, so an agent could not confirm a plain send carried its file).
//
// Real executors over the fake network of provider-call-harness.ts (Gmail and
// Outlook). IMAP has no fake SMTP here; the type makes the field required on
// SendEmailResult and ReplyToEmailResult, and the source pin below checks the
// IMAP returns count the same list. Every address is invented.
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import * as harness from "./provider-call-harness.ts";

const server = await import("./index.ts");

type Row = Record<string, unknown>;
const MESSAGE_ID = "m-91";
const FILE = { filename: "notes.txt", mime_type: "text/plain", data: btoa("hello") };

function gmail() {
  const sends: string[] = [];
  const handler: harness.ProviderHandler = (call) => {
    const url = new URL(call.url);
    if (url.pathname.endsWith("/messages/send") && call.method === "POST") {
      sends.push(String(call.body));
      return harness.json({ id: "sent-1", threadId: "t-1" });
    }
    const headerBlock = [
      "From: asker@corp.example",
      "To: owner@gmail-harness.example",
      "Subject: Question",
      "Message-ID: <orig-91@corp.example>",
      "", "Body", "",
    ].join("\r\n");
    if (url.pathname.endsWith(`/messages/${MESSAGE_ID}`) && call.method === "GET" && url.searchParams.get("format") === "raw") {
      return harness.json({ id: MESSAGE_ID, raw: harness.b64url(headerBlock) });
    }
    if (url.pathname.endsWith(`/messages/${MESSAGE_ID}`) && call.method === "GET") {
      return harness.json({
        id: MESSAGE_ID,
        threadId: "t-91",
        labelIds: ["INBOX"],
        snippet: "",
        internalDate: "1792058400000",
        payload: {
          mimeType: "text/plain",
          headers: [
            { name: "From", value: "asker@corp.example" },
            { name: "To", value: "owner@gmail-harness.example" },
            { name: "Subject", value: "Question" },
            { name: "Message-ID", value: "<orig-91@corp.example>" },
            { name: "Date", value: "Thu, 15 Oct 2026 10:00:00 +0000" },
          ],
          body: { size: 4, data: harness.b64url("Body") },
        },
      });
    }
    return harness.json({ error: { code: 404 } }, 404);
  };
  return { handler, sends };
}

function outlook() {
  const created: Row[] = [];
  const handler: harness.ProviderHandler = (call) => {
    const url = new URL(call.url);
    if (url.pathname.endsWith("/me/messages") && call.method === "POST") {
      created.push(JSON.parse(String(call.body)));
      return harness.json({ id: "draft-1", conversationId: "conv-1", createdDateTime: "2026-12-13T10:00:00Z" }, 201);
    }
    if (url.pathname.endsWith("/me/messages/draft-1") && call.method === "GET") {
      return harness.json({ toRecipients: [{ emailAddress: { address: "in@corp.example" } }], ccRecipients: [], bccRecipients: [] });
    }
    if (url.pathname.endsWith("/me/messages/draft-1/send") && call.method === "POST") {
      return new Response(null, { status: 202 });
    }
    return harness.json({ error: { code: "NotFound" } }, 404);
  };
  return { handler, created };
}

async function run(provider: "gmail" | "outlook", tool: string, args: Row) {
  const fake = provider === "gmail" ? gmail() : outlook();
  const inbox = await harness.inboxRow(provider);
  const { value } = await harness.runToolWithInboxes(
    [inbox],
    fake.handler,
    () => server.dispatchExecutor(tool, { inbox_id: harness.INBOX_ID, ...args }, harness.API_KEY as never),
  );
  // deno-lint-ignore no-explicit-any
  const result = (value as any).result;
  assert(result.isError !== true, String(result.content?.[0]?.text));
  return { body: JSON.parse(result.content[0].text) as Row, fake };
}

Deno.test("email_send on Gmail: attachments_sent counts the files in the sent MIME", async () => {
  const { body, fake } = await run("gmail", "email_send", {
    to: ["in@corp.example"], subject: "Files", body: "Two files", attachments: [FILE, { ...FILE, filename: "more.txt" }],
  });
  assertEquals(body.attachments_sent, 2);
  const sends = (fake as ReturnType<typeof gmail>).sends;
  assertEquals(sends.length, 1);
  const mime = new TextDecoder().decode(
    Uint8Array.from(atob(JSON.parse(sends[0]).raw.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)),
  );
  assertStringIncludes(mime, "notes.txt");
  assertStringIncludes(mime, "more.txt");
});

Deno.test("email_send on Gmail with no files reports attachments_sent: 0", async () => {
  const { body } = await run("gmail", "email_send", { to: ["in@corp.example"], subject: "Hi", body: "Hello" });
  assertEquals(body.attachments_sent, 0);
});

Deno.test("email_reply on Gmail: attachments_sent counts the reply's files", async () => {
  const { body } = await run("gmail", "email_reply", { message_id: MESSAGE_ID, body: "See file", attachments: [FILE] });
  assertEquals(body.status, "sent");
  assertEquals(body.attachments_sent, 1);
});

Deno.test("email_send on Outlook: attachments_sent counts the files on the Graph draft", async () => {
  const { body, fake } = await run("outlook", "email_send", {
    to: ["in@corp.example"], subject: "Files", body: "One file", attachments: [FILE],
  });
  assertEquals(body.attachments_sent, 1);
  const created = (fake as ReturnType<typeof outlook>).created;
  assertEquals((created[0].attachments as unknown[]).length, 1);
});

Deno.test("IMAP send and reply count the same list they hand to the MIME builder", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  for (const fn of ["async function sendImapMessage(", "async function replyImapMessage("]) {
    const start = src.indexOf(fn);
    assert(start >= 0, fn);
    const end = src.indexOf("\n}\n", start);
    const body = src.slice(start, end);
    assertStringIncludes(body, "attachments: params.attachments.map(", fn);
    assertStringIncludes(body, "attachments_sent: params.attachments.length", fn);
  }
});
