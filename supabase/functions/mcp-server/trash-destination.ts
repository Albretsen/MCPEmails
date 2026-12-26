/**
 * Is this folder the mailbox's Trash?
 *
 * A connection without `delete:email` may organise mail but not delete it, and
 * every provider empties its Trash on a timer, so putting mail there is a
 * delete. The move and copy tools need only `manage:folders`; this module is
 * what they ask before accepting a destination. index.ts does the provider
 * reads and turns a yes into the refusal email_delete gives.
 *
 * SPAM IS NOT TRASH, on purpose. Filing unwanted mail as junk is ordinary
 * organising, the same decision triage-forbidden-destinations.ts records for
 * automations (2026-10-20).
 *
 * A folder INSIDE Trash counts as Trash: providers purge it with the rest.
 */

import { nameKey } from "./imap-folder-target.ts";
import { isForbiddenMoveDestination, purgedRoleFromFlags } from "./triage-forbidden-destinations.ts";

/** The scope that lets a connection put mail in Trash. */
export const DELETE_SCOPE = "delete:email";

/** The operations that file mail in `destination_folder_id`. */
export const DESTINATION_OPERATIONS: ReadonlySet<string> = new Set([
  "email_move",
  "email_move_batch",
  "email_copy",
  "email_copy_batch",
  "email_search_and_move",
]);

/** Graph well-known folders deleted mail lives in ("recoverableitemsdeletions", ...). */
const OUTLOOK_DELETED_RE = /^(?:deleteditems|recoverableitems[a-z]*)$/;

/** Graph well-known names that are certainly not Trash, so nothing is looked up. */
export const OUTLOOK_NOT_TRASH: ReadonlySet<string> = new Set([
  "inbox",
  "sentitems",
  "drafts",
  "archive",
  "junkemail",
]);

const key = (value: string): string => nameKey(value).trim();

/** Values that mean Trash whatever the provider: decided before the inbox is even resolved. */
export function isTrashOnEveryProvider(destination: unknown): boolean {
  if (typeof destination !== "string") return false;
  const k = key(destination);
  return k === "trash" || k === "deleteditems";
}

/**
 * Is `destination`, as written or as resolved, Trash by its name alone? No
 * provider read. On Gmail and Outlook only the provider's own ids and aliases
 * count: a Gmail label called "Papierkorb" is an ordinary label, and Outlook
 * folders are compared by id afterwards.
 */
export function isTrashByName(provider: string, destination: string): boolean {
  const k = key(destination);
  switch (provider) {
    case "gmail":
      return k === "trash";
    case "outlook":
      return k === "trash" || OUTLOOK_DELETED_RE.test(k);
    default:
      return isForbiddenMoveDestination(destination);
  }
}

export interface TrashMailbox {
  name: string;
  flags: readonly string[];
  delimiter?: string;
}

/**
 * Is this IMAP mailbox Trash, or inside it? By the \Trash flag, by a known name
 * in any language, or by being `override`, the folder the user picked as Trash
 * in the dashboard (where email_delete puts mail).
 */
export function isImapTrashMailbox(
  name: string,
  mailboxes: readonly TrashMailbox[],
  override: string | null = null,
): boolean {
  const roots = new Set(mailboxes.filter((m) => purgedRoleFromFlags(m.flags)).map((m) => key(m.name)));
  if (override) roots.add(key(override));
  const delimiter = mailboxes.find((m) => key(m.name) === key(name))?.delimiter ||
    mailboxes.find((m) => m.delimiter)?.delimiter || "/";
  const parts = name.split(delimiter);
  for (let i = parts.length; i > 0; i--) {
    const path = parts.slice(0, i).join(delimiter);
    if (path && (roots.has(key(path)) || isForbiddenMoveDestination(path))) return true;
  }
  return false;
}
