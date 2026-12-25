// The built-in assistant uses a model vendor MCPEmails chose, so mailboxes
// connected with Google sign-in must never reach it.
import { assertEquals } from "jsr:@std/assert@1";
import type { Inbox } from "../assistant-deps.ts";
import { withoutGoogleInboxes, withoutGoogleTools } from "../assistant-wiring.ts";
import { keyRow } from "./helpers.ts";

const box = (inbox_id: string, provider: Inbox["provider"]): Inbox => ({
  inbox_id,
  provider,
  email_address: `${inbox_id}@example.com`,
  display_name: inbox_id,
  service: null,
  sender_identities: [],
  sender_identity_status: "available",
});
const mixed = [box("g", "gmail"), box("i", "imap"), box("o", "outlook")];

Deno.test("a workspace without Google sign-in keeps its key and list", () => {
  const key = keyRow();
  const result = withoutGoogleInboxes(mixed.slice(1), key);
  assertEquals(result.key, key);
  assertEquals(result.inboxes.length, 2);
});

Deno.test("a mixed workspace loses the Google mailbox from the list and the key", () => {
  const { inboxes, key } = withoutGoogleInboxes(mixed, keyRow());
  assertEquals(inboxes.map((inbox) => inbox.inbox_id), ["i", "o"]);
  assertEquals(key?.inbox_ids, ["i", "o"]);
});

Deno.test("only Google mailboxes leaves no key, so no empty list can mean every inbox", () => {
  assertEquals(withoutGoogleInboxes([mixed[0]], keyRow()).key, null);
});

Deno.test("a call that names the Google mailbox, or has no key, never runs", async () => {
  const ran: string[] = [];
  const run = (name: string) => {
    ran.push(name);
    return Promise.resolve({ result: {}, isError: false });
  };
  assertEquals((await withoutGoogleTools(mixed, run)("email_read", { inbox_id: "g" })).isError, true);
  assertEquals((await withoutGoogleTools([mixed[0]], null)("email_read", {})).isError, true);
  assertEquals(ran, []);
  assertEquals((await withoutGoogleTools(mixed, run)("email_read", { inbox_id: "i" })).isError, false);
  assertEquals(ran, ["email_read"]);
});
