import { assertEquals } from "jsr:@std/assert@1";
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
import { FakeImapServer, fakeTextMessage } from "./imap-fake-server.ts";

Deno.test("email_search: Enterprise inbox, historical Sent, and one-day body through the real handler", async () => {
  const messages = Array.from(
    { length: 3561 },
    (_, i) => fakeTextMessage(i + 1),
  );
  messages[0] = fakeTextMessage(1, {
    date: "08 Dec 2026 00:00:00 +0000",
    body: "sample\r\n phrase",
  });
  const sent = Array.from(
    { length: 207 },
    (_, i) =>
      fakeTextMessage(i + 1, {
        date: "07 Apr 2022 00:00:00 +0000",
        subject: i === 0 ? "ref 67890" : "other",
      }),
  );
  const original = ImapClient.connect;
  ImapClient.connect = () =>
    Promise.resolve(
      new FakeImapServer({
        mailboxes: [{ name: "INBOX", messages }, {
          name: "Sent",
          attrs: ["\\Sent"],
          messages: sent,
        }],
      }).client(),
    );
  try {
    const inbox = await inboxRow("gmail", {
      provider: "imap",
      email_address: "owner@example.com",
      oauth_access_token: null,
      oauth_refresh_token: null,
      oauth_token_expires_at: null,
      imap_host: "imap.qiye.163.com",
      imap_port: 993,
      imap_security: "tls",
      imap_username: "owner@example.com",
      imap_password: await encryptToken("invented"),
    });
    async function search(args: Record<string, unknown>) {
      const { value } = await runTool(
        inbox,
        () => json({}, 500),
        () => executeSearchEmails({ inbox_id: INBOX_ID, ...args }, API_KEY),
      );
      assertEquals(value.logStatus, "success", value.result.content[0].text);
      return JSON.parse(value.result.content[0].text);
    }
    const oldest = await search({ from: "sender1@example.com" });
    assertEquals(oldest.messages.length, 1);
    assertEquals(oldest.total, 1);
    assertEquals(oldest.has_more, false);
    const first = await search({ from: "sender35", limit: 2 });
    assertEquals(first.next_offset, 2);
    const next = await search({
      from: "sender35",
      limit: 2,
      offset: first.next_offset,
    });
    assertEquals(next.messages.length, 2);
    assertEquals(next.messages[0].from.email, "sender3559@example.com");
    assertEquals(next.total, null);
    const historical = await search({
      include_folders: ["Sent"],
      subject: "67890",
      since: "2022-01-01",
      before: "2023-01-01",
    });
    assertEquals(
      historical.messages.map((m: { subject: string }) => m.subject),
      ["ref 67890"],
    );
    assertEquals(historical.total, 1);
    const body = await search({
      body: "sample phrase",
      since: "2026-12-08",
      before: "2026-12-09",
    });
    assertEquals(body.messages.length, 1);
    assertEquals(body.total, 1);
  } finally {
    ImapClient.connect = original;
  }
});
