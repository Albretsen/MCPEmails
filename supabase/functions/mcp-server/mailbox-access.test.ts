import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  isReadOnlyFor,
  namedInbox,
  operationAccess,
  READ_LEVEL_OPERATIONS,
  readOnlyRefusalText,
  sendLevelInboxIds,
} from "./mailbox-access.ts";
import { effectiveSendInboxIds, NO_INBOX_ID, parseCredentialScope } from "./inbox-visibility.ts";

const S = "11111111-1111-4111-8111-111111111111"; // support@ (read-only for Kari)
const P = "22222222-2222-4222-8222-222222222222"; // Kari's own mailbox

// Every dispatch name the executor knows that is NOT read-level, stated on
// purpose. A new executor must be added to one of the two lists.
const SEND_LEVEL = [
  "email_send", "email_reply", "email_forward", "email_archive", "email_flag", "email_move", "email_move_batch",
  "email_copy", "email_copy_batch", "email_delete", "email_delete_batch", "email_search_and_move",
  "email_search_and_delete", "folder_create", "folder_rename", "folder_delete", "draft_send",
  "schedule_create", "schedule_cancel", "reminder_follow_up", "reminder_snooze", "reminder_done",
  "reminder_cancel", "signature_set",
];

Deno.test("parity: every executor dispatch name is classified", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const start = source.indexOf("async function runExecutor(");
  const end = source.indexOf("\nasync function handleToolsCall(", start);
  assert(start > 0 && end > start);
  const names = new Set([...source.slice(start, end).matchAll(/dispatchName === "([a-z_]+)"/g)].map((m) => m[1]));
  assert(names.size > 30, "found the dispatch chain");
  const unclassified = [...names].filter((n) => !READ_LEVEL_OPERATIONS.has(n) && !SEND_LEVEL.includes(n));
  assertEquals(unclassified, []);
  for (const n of SEND_LEVEL) assertEquals(operationAccess(n), "send", n);
});

Deno.test("read and draft are read-level; anything unknown needs send (fail closed)", () => {
  for (const n of ["email_read", "email_search", "draft_create", "draft_reply", "draft_update", "inbox_list"]) {
    assertEquals(operationAccess(n), "read", n);
  }
  for (const n of ["email_send", "draft_send", "schedule_create", "email_delete", "approval_decide", "bulk_execute",
    "subscriptions_cleanup", "automation_create", "something_new"]) {
    assertEquals(operationAccess(n), "send", n);
  }
});

Deno.test("namedInbox: uuid, address, or nothing", () => {
  assertEquals(namedInbox({ inbox_id: S.toUpperCase() }), { id: S });
  assertEquals(namedInbox({ inbox: "Support@Acme.test" }), { address: "support@acme.test" });
  assertEquals(namedInbox({ inbox_id: "all" }), null);
  assertEquals(namedInbox(null), null);
});

Deno.test("sendLevelInboxIds narrows to what the person can send from", () => {
  assertEquals(sendLevelInboxIds([S, P], null, NO_INBOX_ID), [S, P], "nothing read-only: unchanged");
  assertEquals(sendLevelInboxIds([S, P], [P], NO_INBOX_ID), [P]);
  assertEquals(sendLevelInboxIds([S], [], NO_INBOX_ID), [NO_INBOX_ID], "an empty send list sends from nothing");
  assertEquals(sendLevelInboxIds(null, [P], NO_INBOX_ID), [P], "an all-inboxes key gets the send list");
  assertEquals(sendLevelInboxIds([S], [P], NO_INBOX_ID), [NO_INBOX_ID], "a key never widens past its own list");
});

Deno.test("isReadOnlyFor", () => {
  assert(isReadOnlyFor(S, [S, P], [P]));
  assert(!isReadOnlyFor(P, [S, P], [P]));
  assert(!isReadOnlyFor(S, [S, P], null), "no send list: nothing is read-only");
  assert(!isReadOnlyFor("33333333-3333-4333-8333-333333333333", [S], [P]), "not readable is not read-only");
});

Deno.test("scope parsing: send list present only when something is read-only; malformed fails closed", () => {
  const plain = parseCredentialScope({ restricted: true, inbox_ids: [S, P] });
  assertEquals(effectiveSendInboxIds(plain), null);
  const kari = parseCredentialScope({ restricted: true, inbox_ids: [S], send_restricted: true, send_inbox_ids: [] });
  assertEquals(effectiveSendInboxIds(kari), [NO_INBOX_ID]);
  const bad = parseCredentialScope({ restricted: false, inbox_ids: null, send_restricted: true, send_inbox_ids: "x" });
  assertEquals(effectiveSendInboxIds(bad), [NO_INBOX_ID]);
  assertEquals(effectiveSendInboxIds(null), [NO_INBOX_ID], "an unreadable scope sends from nothing");
});

Deno.test("the refusal says what works and who can change it", () => {
  const text = readOnlyRefusalText(["support@acme.test"], true);
  assert(text.includes("You can read support@acme.test but you cannot send"));
  assert(text.includes("Nothing was sent or changed"));
  assert(text.includes("owner or admin"));
});
