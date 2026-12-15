import assert from "node:assert/strict";
import { FakeImapServer } from "../../../supabase/functions/mcp-server/imap-fake-server.ts";
import { ImapClient } from "../../../supabase/functions/mcp-server/imap-client.ts";
import { verify } from "./read.ts";

const note = [
  "MERIDIAN LEGAL - RENEWAL SCOPE NOTE",
  "===================================",
  "",
  "Term: 12 months from 1 November 2026.",
  "Notice period: 60 days, either side, in writing.",
  "Rate review: capped at CPI or 4 percent, whichever is lower.",
  "Data: Harbor Knowledge retains ownership of all benchmark inputs.",
  "Signature: countersign and return by 30 September 2026.",
  "",
].join("\n");

function fixture(body: string) {
  return {
    uid: 1,
    flags: [],
    raw: [
      "From: Meridian Legal <legal@meridian-legal.example>",
      "Subject: Renewal contract for signature, countersign by 30 September",
      "Date: 02 Sep 2026 09:00:00 +0000",
      "To: <staging-b@mcpemails.com>",
      "Message-ID: <note@meridian-legal.example>",
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="parts"',
      "",
      "--parts",
      "Content-Type: text/plain",
      "",
      "Attached are the renewal schedule and the scope note",
      "--parts",
      "Content-Type: text/csv",
      'Content-Disposition: attachment; filename="renewal-schedule.csv"',
      "",
      "one,two",
      "--parts",
      "Content-Type: text/plain",
      'Content-Disposition: attachment; filename="scope-note.txt"',
      "Content-Transfer-Encoding: base64",
      "",
      btoa(body),
      "--parts--",
      "",
    ].join("\r\n"),
  };
}

Deno.test("shared mail executors use read-only IMAP and check the seeded note's contents", async () => {
  const original = Object.getOwnPropertyDescriptor(ImapClient, "dial")!;
  const commands: string[] = [];
  let messages = [fixture(note)];
  Object.defineProperty(ImapClient, "dial", {
    ...original,
    value: () =>
      Promise.resolve(
        new FakeImapServer({
          mailboxes: [{ name: "INBOX", messages }],
          onCommand: (cmd) => commands.push(cmd),
        }).client(),
      ),
  });
  try {
    await assert.rejects(() => verify("bad\npassword"), /credential/);
    assert.equal(commands.length, 0);
    await verify("fixture");
    assert(commands.some((c) => c.startsWith("EXAMINE ")));
    assert(commands.some((c) => c.includes("BODY.PEEK")));
    assert(
      !commands.some((c) =>
        /^(?:UID )?(?:SELECT|STORE|APPEND|DELETE|MOVE|COPY|EXPUNGE)\b/.test(c)
      ),
    );
    messages = [fixture("unexpected bytes")];
    await assert.rejects(() => verify("fixture"), /digest/);
    messages = [fixture(note), { ...fixture(note), uid: 2 }];
    await assert.rejects(() => verify("fixture"), /search/);
  } finally {
    Object.defineProperty(ImapClient, "dial", original);
  }
});
