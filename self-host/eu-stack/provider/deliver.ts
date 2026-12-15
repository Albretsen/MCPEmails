// Explicit one-shot German staging send. No address, message, attachment or
// provider can be supplied by the operator. Leave the receipt in the inbox.
import { ImapClient } from "../../../supabase/functions/mcp-server/imap-client.ts";
import { runWithImapReadOnly } from "../../../supabase/functions/mcp-server/imap-read-only.ts";
import { buildMimeMessage } from "../../../supabase/functions/mcp-server/mime-build.ts";
import {
  getHeaderAll,
  parseEmail,
} from "../../../supabase/functions/mcp-server/mime.ts";
import { sendViaSmtp } from "../../../supabase/functions/mcp-server/smtp-client.ts";
import { relayConfigured } from "../../../supabase/functions/mcp-server/smtp-relay.ts";
import { restrictDiagnostics } from "../../../supabase/functions/mcp-server/core-diagnostics.ts";

const email = "staging-b@mcpemails.com";

export async function credential() {
  if (
    Deno.args.length || Deno.env.get("STAGING_DELIVERY") !== "staging-b-self" ||
    Deno.env.get("OUTBOUND_RECIPIENT_ALLOWLIST") !== email ||
    relayConfigured() ||
    Deno.stdin.isTerminal()
  ) throw Error("configuration");
  const password = await new Response(Deno.stdin.readable).text();
  if (!password || password.length > 512 || /[\r\n\0]/.test(password)) {
    throw Error("credential");
  }
  return password;
}

export function fixture() {
  const id = crypto.randomUUID();
  return {
    to: [email],
    subject: "EU staging receipt " + id,
    body: "Synthetic delivery check " + id,
    attachments: [{
      filename: "synthetic.txt",
      mime_type: "text/plain",
      data: btoa("Receipt " + id + "\n"),
    }],
  };
}
type Message = ReturnType<typeof fixture>;

export function mime(message: Message) {
  return buildMimeMessage({
    from: email,
    to: [email],
    messageId: crypto.randomUUID(),
    subject: message.subject,
    textBody: message.body,
    attachments: message.attachments.map(({ filename, mime_type, data }) => ({
      filename,
      mimeType: mime_type,
      data,
    })),
  });
}

export function assertReceipt(raw: string, message: Message) {
  const parsed = parseEmail(raw);
  const file = parsed.attachments[0];
  const expected = message.attachments[0];
  for (const field of ["from", "to"]) {
    const values = getHeaderAll(parsed.headers, field);
    if (
      values.length !== 1 || ![email, "<" + email + ">"].includes(values[0])
    ) throw Error("address");
  }
  const subjects = getHeaderAll(parsed.headers, "subject");
  if (
    getHeaderAll(parsed.headers, "cc").length ||
    getHeaderAll(parsed.headers, "bcc").length ||
    subjects.length !== 1 || subjects[0] !== message.subject ||
    parsed.text?.trim() !== message.body || parsed.attachments.length !== 1 ||
    file.filename !== expected.filename ||
    file.mimeType !== expected.mime_type ||
    btoa(String.fromCharCode(...file.content)) !== expected.data
  ) throw Error("receipt");
}

export async function verifyDelivery(password: string, message: Message) {
  if (!/^EU staging receipt [0-9a-f-]{36}$/.test(message.subject)) {
    throw Error("subject");
  }
  const imap = await ImapClient.connect({
    host: "imap.migadu.com",
    port: 993,
    security: "tls",
    relayMode: "direct",
    email,
    password,
  });
  try {
    await runWithImapReadOnly(true, async () => {
      const deadline = Date.now() + 90_000;
      do {
        await imap.selectMailbox("INBOX");
        const ids = await imap.uidSearch('SUBJECT "' + message.subject + '"');
        if (ids.length > 1) throw Error("duplicate");
        if (ids.length === 1) {
          const item = await imap.fetchMessageRaw(ids[0], {
            maxLiteralBytes: 65536,
          });
          if (!item) throw Error("missing");
          assertReceipt(item.raw, message);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      } while (Date.now() < deadline);
      throw Error("timeout");
    });
  } finally {
    await imap.logout();
  }
}

if (import.meta.main) {
  const report = console.log.bind(console);
  restrictDiagnostics(console);
  let phase = "configuration";
  try {
    const password = await credential();
    const message = fixture();
    const rawMessage = mime(message);
    assertReceipt(rawMessage, message);
    phase = "SMTP submission (delivery may have occurred)";
    await sendViaSmtp({
      host: "smtp.migadu.com",
      port: 465,
      security: "tls",
      relayMode: "direct",
      email,
      password,
    }, { from: email, recipients: [email], rawMessage });
    phase = "IMAP verification after SMTP acceptance";
    report("PASS Migadu SMTP accepted one synthetic self-delivery");
    await verifyDelivery(password, message);
    report(
      "PASS Migadu IMAP matched subject, sender, recipient, body and attachment bytes",
    );
  } catch {
    report("FAIL synthetic self-delivery: " + phase);
    Deno.exit(1);
  }
}
