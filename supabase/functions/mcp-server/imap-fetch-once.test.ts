import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ImapClient } from "./imap-client.ts";
import { FakeImapServer, type FakeMessage, fakeTextMessage } from "./imap-fake-server.ts";
import { imapAttachmentsOnce } from "./imap-fetch-once.ts";
import { parseEmail, parseEmailAttachments, parseEmailJoined } from "./mime.ts";
import { API_KEY, encryptToken, INBOX_ID, inboxRow, runTool } from "./provider-call-harness.ts";
import type { InboxRow } from "./index.ts";
const { executeReadAttachment, fetchReferencedAttachment } = await import("./index.ts");

const CRLF = "\r\n";

/** Every octet value, so the round trip through the wire is fully exercised. */
function allOctets(): string {
  let out = "";
  for (let round = 0; round < 3; round++) {
    for (let b = 0; b < 256; b++) out += String.fromCharCode(b);
  }
  return out;
}

function base64Part(name: string, content: string, type: string): string {
  return [
    `Content-Type: ${type}; name="${name}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${name}"`,
    "",
    btoa(content).replace(/(.{76})/g, `$1${CRLF}`),
  ].join(CRLF);
}

/** A message with a text body and four attachments of different kinds. */
function messageWithFourFiles(uid: number): FakeMessage {
  return {
    uid,
    flags: ["\\Seen"],
    raw: [
      "Date: 02 Sep 2026 09:00:00 +0000",
      'From: "Sender" <sender@example.com>',
      "To: <owner@example.com>",
      "Subject: Four files",
      `Message-ID: <three${uid}@example.com>`,
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="outer"',
      "",
      "--outer",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Four files attached.",
      "--outer",
      base64Part("octets.bin", allOctets(), "application/octet-stream"),
      "--outer",
      base64Part("notes.txt", "plain notes\n".repeat(40), "text/plain"),
      "--outer",
      [
        'Content-Type: text/csv; name="table.csv"',
        "Content-Transfer-Encoding: quoted-printable",
        'Content-Disposition: attachment; filename="table.csv"',
        "",
        "name;amount=0Aone;1=0Atwo;2",
      ].join(CRLF),
      "--outer",
      [
        'Content-Type: application/octet-stream; name="eightbit.dat"',
        "Content-Transfer-Encoding: 8bit",
        'Content-Disposition: attachment; filename="eightbit.dat"',
        "",
        // Raw octets 0x80 to 0xFF, unencoded: the range the latin1 read path
        // maps specially. Whatever the parser makes of them, it must make the
        // same of them on both paths.
        Array.from({ length: 128 }, (_, i) => String.fromCharCode(0x80 + i)).join(""),
      ].join(CRLF),
      "--outer--",
      "",
    ].join(CRLF),
  };
}

function account(): { servers: FakeImapServer[]; open: () => Promise<ImapClient> } {
  const servers: FakeImapServer[] = [];
  return {
    servers,
    open: () => {
      const server = new FakeImapServer({
        mailboxes: [
          { name: "INBOX", messages: [fakeTextMessage(4), messageWithFourFiles(5)] },
          { name: "Archive", messages: [fakeTextMessage(5, { subject: "Another message 5" })] },
        ],
      });
      servers.push(server);
      return Promise.resolve(server.client());
    },
  };
}

const READ_ONE = ['SELECT "INBOX"', "UID FETCH 5 (FLAGS BODY.PEEK[])", "LOGOUT"];

Deno.test("downloads and send references each fetch and parse a single IMAP snapshot", async () => {
  const { servers, open } = account();
  const original = ImapClient.connect;
  const inbox = await inboxRow("gmail", {
    provider: "imap",
    imap_host: "imap.example.invalid",
    imap_port: 993,
    imap_password: await encryptToken("password"),
  });
  const expected = parseEmail(messageWithFourFiles(5).raw).attachments;
  assertEquals(expected.length, 4);
  const message_id = "INBOX:5";
  try {
    ImapClient.connect = open;
    await runTool(inbox, () => {
      throw new Error("unexpected network request");
    }, async () => {
      for (const [attachment_index, part] of expected.entries()) {
        const download = await executeReadAttachment({ inbox_id: INBOX_ID, message_id, attachment_index }, API_KEY);
        const reference = await fetchReferencedAttachment(inbox as unknown as InboxRow, {
          source_message_id: message_id,
          filename: part.filename,
        });
        const fields = {
          filename: part.filename,
          mime_type: part.mimeType,
          size_bytes: part.size,
          data: btoa(String.fromCharCode(...part.content)),
        };
        assertEquals(download.result.structuredContent, {
          ...fields,
          message_id,
          inbox_id: INBOX_ID,
          attachment_index,
          total_attachments: 4,
        });
        assertEquals(reference, fields);
        assertEquals(servers.length, (attachment_index + 1) * 2);
      }
    });
  } finally {
    ImapClient.connect = original;
  }
  for (const server of servers) {
    assertEquals(server.commands, READ_ONE);
    assert(server.closed);
  }
});

Deno.test("message scope includes the folder, and failures are retried on a fresh connection", async () => {
  const { servers, open } = account();
  assertEquals((await imapAttachmentsOnce(open, "INBOX", 5)).length, 4);
  assertEquals((await imapAttachmentsOnce(open, "Archive", 5)).length, 0);
  assertEquals(servers[1].commands[0], 'SELECT "Archive"');
  for (let i = 0; i < 2; i++) {
    await assertRejects(() => imapAttachmentsOnce(open, "INBOX", 999), Error, "message_not_found");
  }
  assertEquals(servers.length, 4);
});

Deno.test("attachment-only MIME traversal keeps inline forwards after the outer attachments", () => {
  const raw = [
    'Content-Type: multipart/mixed; boundary="parent"',
    "",
    "--parent",
    "Content-Type: message/rfc822",
    "Content-Transfer-Encoding: base64",
    "",
    btoa(messageWithFourFiles(5).raw),
    "--parent",
    base64Part("outer.txt", "hello", "text/plain"),
    "--parent--",
    "",
  ].join(CRLF);
  const parts = parseEmailAttachments(raw);
  assertEquals(parts.map((part) => part.filename), [
    "outer.txt",
    "octets.bin",
    "notes.txt",
    "table.csv",
    "eightbit.dat",
  ]);
  assertEquals(
    parts.map((part) => part.content),
    parseEmailJoined(raw, (text) => text).attachments.map((part) => part.content),
  );
});
