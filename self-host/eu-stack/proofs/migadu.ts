// Only the existing, synthetic reviewer corpus. No addresses, passwords,
// free-form searches or endpoints are accepted as arguments.
import { ImapClient } from "../../../supabase/functions/mcp-server/imap-client.ts";
import { runWithImapReadOnly } from "../../../supabase/functions/mcp-server/imap-read-only.ts";
import {
  getHeader,
  parseEmail,
} from "../../../supabase/functions/mcp-server/mime.ts";
import { restrictDiagnostics } from "../../../supabase/functions/mcp-server/core-diagnostics.ts";

const report = console.log.bind(console);
restrictDiagnostics(console);
let step = "credential";
try {
  const password = await new Response(Deno.stdin.readable).text();
  if (!password || password.length > 512 || /[\r\n]/.test(password)) {
    throw Error();
  }
  step = "TLS login";
  const imap = await ImapClient.connect({
    host: "imap.migadu.com",
    email: "staging-b@mcpemails.com",
    password,
    port: 993,
    security: "tls",
  });
  try {
    const ref = await runWithImapReadOnly(true, async () => {
      step = "read-only mailbox";
      await imap.selectMailbox("INBOX");
      step = "synthetic search";
      const sender = "billing@northwind-supplies.example";
      const subject = "Invoice 2026-0841 is due 15 October";
      const ids = await imap.uidSearch(
        'FROM "' + sender + '" SUBJECT "' + subject + '"',
      );
      if (ids.length !== 1) throw Error();
      step = "synthetic MIME match";
      const item = await imap.fetchMessageRaw(ids[0], {
        maxLiteralBytes: 65536,
      });
      if (!item) throw Error();
      const parsed = parseEmail(item.raw);
      if (
        getHeader(parsed.headers, "from") !==
          "Northwind Supplies Billing <" + sender + ">" ||
        getHeader(parsed.headers, "subject") !== subject ||
        !parsed.text?.includes("September consumables order")
      ) throw Error();
      return getHeader(parsed.headers, "subject")!.split(" ")[1];
    });
    if (Deno.args[0] === "invoice") report(ref);
  } finally {
    await imap.logout();
  }
  if (!Deno.args.length) {
    report("PASS Migadu IMAP TLS, read-only synthetic search and MIME match");
  }
} catch {
  report("FAIL " + step);
  Deno.exit(1);
}
