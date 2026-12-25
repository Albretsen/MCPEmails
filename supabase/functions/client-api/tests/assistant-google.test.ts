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

Deno.test("a workspace without Google sign-in keeps its list, and its key names only that list", () => {
  const result = withoutGoogleInboxes(mixed.slice(1), keyRow());
  assertEquals(result.inboxes.length, 2);
  // Unrestricted here would let in a Google mailbox the list did not have yet.
  assertEquals(result.key?.inbox_ids, ["i", "o"]);
});

Deno.test("an empty or unloaded inbox list leaves no key and runs nothing", async () => {
  const { inboxes, key } = withoutGoogleInboxes([], keyRow());
  assertEquals([inboxes, key], [[], null]);
  const ran: string[] = [];
  const run = (name: string) => {
    ran.push(name);
    return Promise.resolve({ result: {}, isError: false });
  };
  // Even with a runner, a mailbox that was not listed is refused by id and by address.
  assertEquals((await withoutGoogleTools([], run)("email_read", { inbox_id: "g" })).isError, true);
  assertEquals((await withoutGoogleTools([], run)("email_read", { inbox: "g@example.com" })).isError, true);
  assertEquals(ran, []);
});

Deno.test("a mailbox with no known provider, or outside the caller's own key, is left out", () => {
  const unknown = { ...box("u", "imap"), provider: undefined } as unknown as Inbox;
  assertEquals(withoutGoogleInboxes([unknown], keyRow()).key, null);
  assertEquals(withoutGoogleInboxes(mixed, { ...keyRow(), inbox_ids: ["g", "o"] }).key?.inbox_ids, ["o"]);
});

Deno.test("a mixed workspace loses the Google mailbox from the list and the key", () => {
  const { inboxes, key } = withoutGoogleInboxes(mixed, keyRow());
  assertEquals(inboxes.map((inbox) => inbox.inbox_id), ["i", "o"]);
  assertEquals(key?.inbox_ids, ["i", "o"]);
});

Deno.test("only Google mailboxes leaves no key, so no empty list can mean every inbox", () => {
  assertEquals(withoutGoogleInboxes([mixed[0]], keyRow()).key, null);
});

Deno.test("a call that names the Google mailbox by id or address, or has no key, never runs", async () => {
  const ran: string[] = [];
  const run = (name: string) => {
    ran.push(name);
    return Promise.resolve({ result: {}, isError: false });
  };
  const { inboxes: open } = withoutGoogleInboxes(mixed, keyRow());
  const tools = withoutGoogleTools(open, run);
  for (
    const args of [
      { inbox_id: "g" },
      { inbox_id: "g@example.com" },
      { inbox: "g@example.com" },
      { inbox: " G@Example.com " },
      { inbox_id: "i", inbox: "g@example.com" },
    ]
  ) assertEquals((await tools("email_read", args)).isError, true, JSON.stringify(args));
  assertEquals((await withoutGoogleTools([], null)("email_read", {})).isError, true);
  assertEquals(ran, []);
  assertEquals((await tools("email_read", { inbox_id: "i" })).isError, false);
  assertEquals((await tools("email_read", { inbox: "O@example.com" })).isError, false);
  assertEquals((await tools("contact_search", {})).isError, false);
  assertEquals(ran, ["email_read", "email_read", "contact_search"]);
});
