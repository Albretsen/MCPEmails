// email_read on IMAP returns the message's user keywords as `labels`: they are
// what an automation's label action writes there. Until 2026-12-13 it returned
// `labels: []` on every IMAP message, so a blind test could only prove a rule's
// label with a raw KEYWORD search.
//
// Run: deno test supabase/functions/mcp-server/imap-user-keywords.test.ts

import { assertEquals } from "jsr:@std/assert@1";
import { imapUserKeywords } from "./imap-client.ts";

Deno.test("imapUserKeywords keeps user keywords, drops system flags", () => {
  assertEquals(imapUserKeywords(["\\Seen", "\\Flagged", "BTT2rule", "\\Recent"]), ["BTT2rule"]);
  assertEquals(imapUserKeywords([]), []);
  assertEquals(imapUserKeywords(["\\Seen", "\\Answered", "\\Draft", "\\Deleted"]), []);
});

Deno.test("imapUserKeywords drops client-state keywords", () => {
  assertEquals(
    imapUserKeywords(["$Forwarded", "$MDNSent", "$Junk", "$NotJunk", "NonJunk", "Junk", "$MailFlagBit1", "Invoices"]),
    ["Invoices"],
  );
});

Deno.test("imapUserKeywords keeps case and order, once per keyword", () => {
  assertEquals(imapUserKeywords(["Work", "$label1", "work", "Todo"]), ["Work", "$label1", "Todo"]);
});
