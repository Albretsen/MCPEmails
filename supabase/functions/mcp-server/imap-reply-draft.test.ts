import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { ImapClient } from "./imap-client.ts";
import { FakeImapServer, fakeTextMessage } from "./imap-fake-server.ts";
import { xoauth2AccessToken } from "./imap-xoauth2.ts";
import {
  ACCESS_TOKEN,
  API_KEY,
  encryptToken,
  executeCreateReplyDraft,
  inboxRow,
  runTool,
} from "./provider-call-harness.ts";

for (
  const [provider, port, security, host, oauth] of [
    ["imap", 143, "starttls"],
    ["imap", 993, "tls"],
    ["imap", 993, null],
    ["fastmail", 993, "tls"],
    ["imap", 993, "tls", "imap.fastmail.com", true],
    ["imap", 993, "tls", "imap.zoho.com", true],
    ["imap", 993, "tls", "imap.mail.yahoo.com"],
    ["imap", 993, "tls", "imap.aol.com"],
  ] as const
) {
  Deno.test(`draft_reply: ${host ?? provider} ${port} ${security} uses mailbox security for both read and save`, async () => {
    const inbox = await inboxRow("gmail", {
      provider,
      email_address: "owner@example.com",
      imap_host: host ?? "imap.example.com",
      imap_port: port,
      imap_security: security,
      imap_password: oauth ? null : await encryptToken("fake"),
    });
    const connections: [number, string][] = [];
    const saved: string[] = [];
    const connect = ImapClient.connect;
    try {
      ImapClient.connect = (cfg) => {
        assertEquals(oauth ? xoauth2AccessToken(cfg.password) : cfg.password, oauth ? ACCESS_TOKEN : "fake");
        connections.push([cfg.port, cfg.security ?? "tls"]);
        const client = new FakeImapServer({
          mailboxes: [
            { name: "INBOX", messages: [fakeTextMessage(5)] },
            { name: "Drafts", attrs: ["\\Drafts"], messages: [] },
          ],
        }).client();
        client.appendWithFlags = (folder, message, flags) => {
          assertEquals(folder, "Drafts");
          assertEquals(flags.includes("\\Draft"), true);
          saved.push(typeof message === "string" ? message : new TextDecoder().decode(message));
          return Promise.resolve({ ok: true, uid: 42 });
        };
        return Promise.resolve(client);
      };
      const { value } = await runTool(inbox, () => {
        throw new Error("Unexpected provider request");
      }, () =>
        executeCreateReplyDraft(
          { message_id: "INBOX:5", body: "ok", include_signature: false },
          { ...API_KEY, scopes: [...API_KEY.scopes, "manage:drafts"] },
        ));
      const expected: [number, string] = [port, security ?? "tls"];
      assertEquals(connections, [expected, expected]);
      assertEquals(value.logStatus, "success");
      assertEquals(saved.length, 1);
      assertStringIncludes(saved[0], "In-Reply-To: <m5@example.com>\r\n");
      assertStringIncludes(saved[0], "References: <m5@example.com>\r\n");
    } finally {
      ImapClient.connect = connect;
    }
  });
}
