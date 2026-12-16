// Exercise the real provider check with a simulated IMAP server. The original
// message predates reminder creation by several days, as can its reply.
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { decideFollowUpCheck, type MessageRef } from "./reminders-engine.ts";

Deno.env.set("MCP_INTROSPECTION_ONLY", "1");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
const { reminderCheckReply } = await import("./index.ts");

const sent: MessageRef = {
  provider_message_id: "sent-copy",
  thread_id: null,
  rfc_message_id: "quote@example.org",
  since: "2026-12-10T15:30:00Z",
};

function mailbox(host: string, messages: string[]) {
  const searches: string[] = [];
  const fields: string[][] = [];
  const folders: string[] = [];
  const client = {
    uidSearch(criteria: string) {
      searches.push(criteria);
      return Promise.resolve(messages.map((_, i) => i + 1));
    },
    fetchHeaderFields(uids: number[], names: string[]) {
      fields.push(names);
      return Promise.resolve(
        uids.map((uid) => ({ uid, headers: messages[uid - 1] })),
      );
    },
  };
  const session = {
    inboxRow: {
      provider: "imap",
      imap_host: host,
      email_address: "sales@example.org",
      imap_username: "owner@example.org",
    },
    imap: {
      select(folder: string) {
        folders.push(folder);
        return Promise.resolve(client);
      },
    },
  } as unknown as Parameters<typeof reminderCheckReply>[0];
  return { session, client, searches, fields, folders };
}

Deno.test("NetEase checks from the original send and recognises a reply already in INBOX", async () => {
  for (
    const header of [
      "In-Reply-To: <quote@example.org>",
      "References: <a@example.org>\r\n <quote@example.org>",
    ]
  ) {
    const box = mailbox("imap.qiye.163.com", [
      "From: Buyer <buyer@example.org>\r\n" + header + "\r\n",
    ]);
    const replied = await reminderCheckReply(box.session, sent);
    assertEquals(box.folders, ["INBOX"]);
    assertEquals(box.searches, ["SINCE 9-Dec-2026"]);
    assertEquals(box.fields, [["In-Reply-To", "References", "From"]]);
    assertEquals(replied, true);
    const due = { status: "pending", due_at: "2026-12-12T15:30:00Z" } as const;
    const created = Date.parse("2026-12-15T15:30:00Z");
    assertEquals(decideFollowUpCheck(due, replied, created).status, "replied");
  }
});

Deno.test("NetEase excludes own addresses locally and only matches reference fields", async () => {
  const box = mailbox("imap.163.com", [
    "From: Sales <SALES@example.org>\r\nIn-Reply-To: <quote@example.org>",
    "From: owner@example.org\r\nReferences: <quote@example.org>",
    "From: Buyer <quote@example.org>\r\nReferences: <other@example.org>",
    "References: <quote@example.org>",
  ]);
  assertEquals(await reminderCheckReply(box.session, sent), false);
  assertEquals(box.searches, ["SINCE 9-Dec-2026"]);
});

Deno.test("IMAP outside NetEase keeps server-side sender exclusions and propagates fetch failures", async () => {
  const box = mailbox("imap.example.org", ["References: <quote@example.org>"]);
  assertEquals(await reminderCheckReply(box.session, sent), true);
  assertEquals(box.searches, [
    'SINCE 9-Dec-2026 NOT FROM "sales@example.org" NOT FROM "owner@example.org"',
  ]);
  assertEquals(box.fields, [["In-Reply-To", "References"]]);
  box.client.fetchHeaderFields = () => Promise.reject(new Error("timeout"));
  await assertRejects(
    () => reminderCheckReply(box.session, sent),
    Error,
    "timeout",
  );
});

Deno.test("NetEase finds historical replies beyond 300 newer messages and between batches", async () => {
  for (const index of [0, 220, 699]) {
    const messages = Array(700).fill("From: Other <other@example.org>\r\n");
    messages[index] =
      "From: Buyer <buyer@example.org>\r\nIn-Reply-To: <quote@example.org>\r\n";
    const box = mailbox("imap.qiye.163.com", messages);
    assertEquals(await reminderCheckReply(box.session, sent), true);
  }
});

Deno.test("NetEase missing FETCH rows do not mark a reminder due", async () => {
  const box = mailbox("imap.qiye.163.com", ["From: buyer@example.org"]);
  box.client.fetchHeaderFields = () => Promise.resolve([]);
  await assertRejects(
    () => reminderCheckReply(box.session, sent),
    Error,
    "incomplete_reply_check",
  );
});

Deno.test("NetEase reads In-Reply-To from ENVELOPE if the header subset omits it", async () => {
  const { FakeImapServer, fakeTextMessage } = await import(
    "./imap-fake-server.ts"
  );
  for (const own of [true, false]) {
    const message = fakeTextMessage(1, { date: "10 Dec 2026 15:40:00 +0000" });
    message.raw = "In-Reply-To: <quote@example.org>\r\n" + message.raw;
    const server = new FakeImapServer({
      mailboxes: [{ name: "INBOX", messages: [message] }],
    });
    const client = server.client();
    try {
      await client.selectMailbox("INBOX");
      const box = mailbox("imap.qiye.163.com", [""]);
      const fetch = client.fetchHeaderFields.bind(client);
      Object.assign(box.client, {
        async fetchHeaderFields(...args: Parameters<typeof fetch>) {
          const rows = await fetch(...args);
          return rows.map((r) => ({ ...r, headers: "" }));
        },
      });
      if (own) box.session.inboxRow.email_address = "sender1@example.com";
      assertEquals(await reminderCheckReply(box.session, sent), !own);
      assertEquals(
        server.commands.some((c) =>
          c.includes("ENVELOPE") && c.includes("BODY.PEEK")
        ),
        true,
      );
    } finally {
      client.destroy();
    }
  }
});
