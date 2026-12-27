/**
 * The one access decision for a mailbox operation: "can read" or "can send"
 * (Linear MCPE-3, migration 20261201220000_mailbox_access_read_send).
 *
 *   can read   read, search, list, download, and DRAFT (create, reply, edit,
 *              delete a draft; drafts are the reader's own work and send
 *              nothing).
 *   can send   everything else that acts on the mailbox: send, reply,
 *              forward, send a draft, schedule, cancel a schedule, delete,
 *              move, copy, flag, archive, folders, automations, reminders,
 *              signature, approvals, bulk plans, unsubscribe.
 *
 * Fail closed: an operation not listed in READ_LEVEL_OPERATIONS needs "can
 * send". A new read tool must be added here on purpose (the parity test in
 * mailbox-access.test.ts lists every dispatch name the executor knows).
 *
 * Both callers of the tool layer use it, through `runExecutor` in index.ts:
 *   - the MCP server, for every tools/call;
 *   - client-api (the web mail client), which runs the same executors.
 * The key row carries `inbox_ids` (what the person may read, from
 * `credential_inbox_scope`) and, when something is read-only for them,
 * `send_inbox_ids` (what they may send from). A send-level call runs with
 * `inbox_ids` narrowed to `send_inbox_ids`, so every resolver below refuses a
 * read-only mailbox; a call that NAMES one is refused here first, with a
 * message that says why.
 */

export type MailboxAccess = "read" | "send";

/** Dispatch names (and client-api specials) that only read or draft. */
export const READ_LEVEL_OPERATIONS: ReadonlySet<string> = new Set([
  // Reading
  "inbox_list",
  "email_list",
  "email_read",
  "email_read_batch",
  "email_thread",
  "email_search",
  // A watch manages a credential's private queue. It never writes to mail.
  "email_watch",
  "email_watch_list",
  "email_watch_create",
  "email_watch_pause",
  "email_watch_resume",
  "email_watch_ack",
  "email_watch_delete",
  "email_attachment",
  "email_extract",
  "email_original",
  // Reads MCPEmails' own send records (send-status.ts), never the mailbox.
  "invoice_status",
  "send_status",
  // Reads one message and writes only into the caller's own Drive/OneDrive.
  "email_save_to_cloud",
  "folder_list",
  "contact_search",
  "signature_get",
  "schedule_list",
  "reminder_list",
  "automation_list",
  "automation_get",
  "automation_runs",
  "automation_preview",
  "subscriptions_scan",
  "approval_review",
  // Drafting
  "draft_list",
  "draft_read",
  "draft_create",
  "draft_reply",
  "draft_update",
  "draft_delete",
  "draft_upload_link",
  "draft_editor_save",
  "draft_editor_hide",
  // client-api's own read paths (mail/ops.ts `special`)
  "thread",
  "status",
  "attachment",
]);

export function operationAccess(dispatchName: string): MailboxAccess {
  return READ_LEVEL_OPERATIONS.has(dispatchName) ? "read" : "send";
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The inbox a call names: `inbox_id` (a uuid) or `inbox` (an address). */
export function namedInbox(rawArgs: unknown): { id: string } | { address: string } | null {
  if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) return null;
  const args = rawArgs as Record<string, unknown>;
  const id = args["inbox_id"];
  if (typeof id === "string" && UUID_RE.test(id.trim())) return { id: id.trim().toLowerCase() };
  const address = args["inbox"];
  if (typeof address === "string" && address.includes("@")) return { address: address.trim().toLowerCase() };
  if (typeof id === "string" && id.includes("@")) return { address: id.trim().toLowerCase() };
  return null;
}

/**
 * The allow-list a send-level call runs with. `readIds` null = every inbox
 * the key reaches. `sendIds` null/undefined = nothing is read-only.
 */
export function sendLevelInboxIds(
  readIds: string[] | null,
  sendIds: string[] | null | undefined,
  noInboxId: string,
): string[] | null {
  if (sendIds === null || sendIds === undefined) return readIds;
  const send = sendIds.filter((id) => id !== noInboxId).map((id) => id.toLowerCase());
  const narrowed = readIds === null || readIds.length === 0
    ? send
    : send.filter((id) => readIds.some((r) => r.toLowerCase() === id));
  return narrowed.length > 0 ? narrowed : [noInboxId];
}

/** Read-only for this key: readable, and not in the send list. */
export function isReadOnlyFor(
  inboxId: string,
  readIds: string[] | null,
  sendIds: string[] | null | undefined,
): boolean {
  if (sendIds === null || sendIds === undefined) return false;
  const id = inboxId.toLowerCase();
  const readable = readIds === null || readIds.length === 0 || readIds.some((r) => r.toLowerCase() === id);
  return readable && !sendIds.some((s) => s.toLowerCase() === id);
}

export const MAILBOX_READ_ONLY_CODE = "mailbox_read_only";

/**
 * The refusal a person reads in ChatGPT, Claude or the web client. `addresses`
 * are the read-only mailboxes involved (one when the call named it).
 */
export function readOnlyRefusalText(addresses: string[], named: boolean): string {
  const list = addresses.length > 0 ? addresses.join(", ") : "this mailbox";
  const head = named
    ? `You can read ${list} but you cannot send from it or change it.`
    : `You can read ${list} but you cannot send from or change any of your mailboxes.`;
  return (
    `${head} Nothing was sent or changed. Reading, searching and saving drafts work; ` +
    "sending, replying, forwarding, scheduling, moving, deleting and other changes need \"can send\" " +
    "on the mailbox. Tell the user this, and that a workspace owner or admin can give them \"can send\" " +
    "in the MCPEmails dashboard under Members. A draft saved now can be sent later by someone who can send."
  );
}
