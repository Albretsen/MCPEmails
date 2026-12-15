// No keys for the database or access to the internal network.
import { assertReceipt, credential, mime, verifyDelivery } from "./deliver.ts";
import { restrictDiagnostics } from "../../../supabase/functions/mcp-server/core-diagnostics.ts";
import { sendViaSmtp } from "../../../supabase/functions/mcp-server/smtp-client.ts";
import { check } from "./durable-message.ts";

const report = console.log.bind(console);
restrictDiagnostics(console);
const email = "staging-b@mcpemails.com";
try {
  const message = JSON.parse(await Deno.readTextFile("/handoff/request"));
  check(message);
  const rawMessage = mime(message);
  assertReceipt(rawMessage, message);
  if (Deno.env.get("STAGING_DELIVERY") === "offline") {
    report("PASS offline MIME check only");
    Deno.exit(0);
  }
  const password = await credential();
  await sendViaSmtp({
    host: "smtp.migadu.com",
    port: 465,
    security: "tls",
    relayMode: "direct",
    email,
    password,
  }, { from: email, recipients: [email], rawMessage });
  report("PASS Migadu accepted durable self-delivery");
  await verifyDelivery(password, message);
  report("PASS durable IMAP receipt including attachment bytes");
} catch {
  report("FAIL durable delivery, do not retry automatically");
  Deno.exit(1);
}
