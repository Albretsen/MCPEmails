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
    { length: 3562 },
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
        subject: i % 4 === 0 && i < 204 ? "ref 67890" : "other",
      }),
  );
  // Spread 273 matches across the first 1800 candidates, with the last
  // match exactly at the end of page eight. Keep the newest senders intact.
  for (let i = 0; i < 273; i++) {
    const msg = messages[1762 + i * 6];
    msg.raw = msg.raw.replace(/sender\d+@example.com/, "deep@example.org");
  }
  // A dense run of matches begins exactly at candidate offset 1800.
  for (const msg of messages.slice(1662, 1762)) {
    msg.raw = msg.raw.replace(/sender\d+@example.com/, "deep@example.org");
  }
  let stall = false;
  let previewAttempts = 0;
  const originalFetch = ImapClient.prototype.fetchSummaries;
  ImapClient.prototype.fetchSummaries = function (uids, options) {
    if (stall && options?.includePreview) {
      // First hang past the preview budget, then simulate socket idle
      // timeouts. Both must preserve the entire page.
      if (++previewAttempts === 1) return new Promise(() => {});
      return Promise.reject(new Error("IMAP read timeout"));
    }
    return originalFetch.call(this, uids, options);
  };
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
    assertEquals(next.messages[0].from.email, "sender3560@example.com");
    assertEquals(next.total, null);
    const historical = await search({
      include_folders: ["Sent"],
      subject: "67890",
      since: "2022-01-01",
      before: "2023-01-01",
    });
    const sentIds = new Set<string>();
    let sentPage = historical;
    while (true) {
      for (const message of sentPage.messages) {
        assertEquals(message.subject, "ref 67890");
        assertEquals(sentIds.has(message.id), false);
        sentIds.add(message.id);
      }
      if (!sentPage.has_more) break;
      sentPage = await search({
        include_folders: ["Sent"],
        subject: "67890",
        since: "2022-01-01",
        before: "2023-01-01",
        offset: sentPage.next_offset,
      });
    }
    assertEquals(sentIds.size, 51);
    const body = await search({
      body: "sample phrase",
      since: "2026-12-08",
      before: "2026-12-09",
    });
    assertEquals(body.messages.length, 1);
    assertEquals(body.total, 1);
    const seen = new Set<string>();
    let offset: number | null = 0;
    for (let i = 0; i < 8; i++) {
      const page = await search({
        from: "deep@example.org",
        offset,
        limit: i === 7 ? 28 : 35,
      });
      for (const message of page.messages) {
        assertEquals(seen.has(message.id), false);
        assertEquals(message.has_attachments, false);
        seen.add(message.id);
      }
      offset = page.next_offset;
    }
    assertEquals(seen.size, 273);
    assertEquals(offset, 1800);
    stall = true;
    for (const expected of [1840, 1880, null]) {
      const page = await search({
        from: "deep@example.org",
        offset,
        limit: 40,
      });
      assertEquals(page.next_offset, expected);
      assertEquals(page.has_more, expected !== null);
      for (const message of page.messages) {
        assertEquals(message.preview, "");
        assertEquals("has_attachments" in message, false);
        assertEquals(message.from.email, "deep@example.org");
        assertEquals(seen.has(message.id), false);
        seen.add(message.id);
      }
      assertEquals(page.notes.join(" ").includes("email_read"), true);
      offset = page.next_offset;
    }
    assertEquals(seen.size, 373);
    assertEquals(previewAttempts, 3);
  } finally {
    ImapClient.prototype.fetchSummaries = originalFetch;
    ImapClient.connect = original;
  }
});
