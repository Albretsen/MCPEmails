import { assertEquals, assertMatch, assertRejects } from "jsr:@std/assert@1";
import "./provider-call-harness.ts";
import { DEFAULT_SCHEDULED_DISPATCH_DEPS } from "./index.ts";

const send = DEFAULT_SCHEDULED_DISPATCH_DEPS.sendViaProvider;
const box = {
  id: crypto.randomUUID(), workspace_id: crypto.randomUUID(), provider: "imap", status: "active",
  email_address: "apple@store-review.invalid", smtp_host: "sink.store-review.invalid",
  smtp_port: 465, smtp_tls: true, smtp_security: "tls", imap_password: "store-review-no-credential-v1",
  imap_host: null, imap_port: null, imap_username: null, oauth_access_token: null, oauth_refresh_token: null,
} as Parameters<typeof send>[0];
const message = {
  to: ["recipient@example.org"], cc: ["edited@example.com"], bcc: ["other@example.net"],
  subject: "A review", textBody: "Edited content", attachments: [],
};

// Run without --allow-net. The real MIME composer and scheduled provider
// dispatcher must complete with neither a working credential nor a network.
Deno.test("isolated SMTP accepts edited recipients and retries without any transport", async () => {
  for (const email_address of ["apple@store-review.invalid", "google@store-review.invalid"]) {
    for (const to of [message.to, ["edited@example.org"], ["edited@example.org"]]) {
      const result = await send({ ...box, email_address }, { ...message, to });
      assertMatch(result.message_id, /^<discarded-[\da-f-]+@sink\.store-review\.invalid>$/);
      assertEquals(result.to[0].email, to[0]);
    }
  }
});

Deno.test("inconsistent store review credentials fail before relay, decryption or a Sent copy", async () => {
  for (const patch of [
    { smtp_host: "smtp.example.org" }, { imap_host: "imap.example.org", imap_port: 993 },
    { imap_password: "changed" }, { oauth_refresh_token: "changed" }, { email_address: "user@example.org" },
    { status: "revoked" },
  ]) {
    await assertRejects(() => send({ ...box, ...patch }, message), Error, "Invalid isolated mailbox");
  }
});
