// ---------------------------------------------------------------------------
// include-folders-all.ts - `include_folders: ["*"]`, every folder in one value.
//
// WHY. A blind agent test (2026-12-13) had no way to say "search everywhere"
// on an IMAP inbox: an omitted include_folders is INBOX only, on purpose, and
// the agent had to list folders and name each one. Gmail and Outlook already
// cover every folder but the trash (and Gmail Spam) when it is omitted.
//
// WHAT. `"*"` in include_folders, on email_search only:
//
//   * IMAP: every selectable mailbox (not \Noselect / \NonExistent) except the
//     trash and spam folders, which are searched only when also named. INBOX
//     goes first, then the entries named beside "*", then the rest in LIST
//     order, so the per-folder deadline (imap-search-budget.ts) reaches the
//     likeliest folders before it stops. At most ALL_FOLDERS_MAX folders; a
//     trimmed list is said in a note. `searched_folders` names what ran.
//   * Gmail and Outlook: the omitted default, which is already "every folder
//     but the trash (and Gmail Spam)". Entries named beside it cannot be added
//     to that query, so they are dropped with a note.
//
// The two search_and_* tools refuse it: they act on what they find, and a
// move or delete over every folder is not something to reach by one token.
//
// Pure, so a test can run it; index.ts does the LIST and the roles read.
// ---------------------------------------------------------------------------

/** The include_folders entry that stands for every folder. */
export const ALL_FOLDERS_TOKEN = "*";

/**
 * Most folders `"*"` expands to on IMAP. Each one is a serial SELECT + SEARCH
 * + FETCH, and the 30-second deadline stops long before this on most servers;
 * the cap keeps a 300-folder account from producing a note that lists 290
 * unreached names.
 */
export const ALL_FOLDERS_MAX = 50;

/** True when the list holds `"*"`. */
export function hasAllFoldersToken(entries: readonly string[]): boolean {
  return entries.some((e) => e.trim() === ALL_FOLDERS_TOKEN);
}

/** The list without `"*"` (blank entries are left for the resolver to skip). */
export function withoutAllFoldersToken(entries: readonly string[]): string[] {
  return entries.filter((e) => e.trim() !== ALL_FOLDERS_TOKEN);
}

interface ListedMailbox {
  name: string;
  flags: readonly string[];
}

const UNSELECTABLE = new Set(["\\noselect", "\\nonexistent"]);
const SKIPPED_FLAGS = new Set(["\\trash", "\\junk"]);

/**
 * The IMAP mailboxes `"*"` searches, in search order, and how many it found
 * before the cap.
 *
 * @param listing  the server's LIST
 * @param roles    imapFolderRoles over that listing (the user's picks included)
 * @param named    the other include_folders entries, already resolved to
 *                 mailbox names; a trash or spam folder named here is searched
 */
export function imapAllFolders(
  listing: readonly ListedMailbox[],
  roles: ReadonlyMap<string, string>,
  named: readonly string[],
  max = ALL_FOLDERS_MAX,
): { folders: string[]; matched: number } {
  const explicit = new Set(named);
  const searchable = listing.filter((mb) => {
    const flags = mb.flags.map((f) => f.toLowerCase());
    if (flags.some((f) => UNSELECTABLE.has(f))) return false;
    if (explicit.has(mb.name)) return true;
    const role = roles.get(mb.name);
    if (role === "trash" || role === "spam") return false;
    return !flags.some((f) => SKIPPED_FLAGS.has(f));
  }).map((mb) => mb.name);
  const inbox = searchable.filter((n) => n.toUpperCase() === "INBOX");
  const ordered: string[] = [];
  for (const name of [...inbox, ...named, ...searchable]) {
    if (!ordered.includes(name)) ordered.push(name);
  }
  return { folders: ordered.slice(0, max), matched: ordered.length };
}

/** The note for a `"*"` list cut at the cap. */
export function allFoldersCappedNote(matched: number, searched: number): string {
  return `include_folders "*" matched ${matched} folders; this search covered the first ` +
    `${searched} (INBOX and any folders named beside "*" first), and see searched_folders ` +
    `for which. To search the others, name them in include_folders.`;
}

/** The note for Gmail and Outlook when entries came with `"*"`. */
export function allFoldersExtrasDroppedNote(provider: "gmail" | "outlook"): string {
  const scope = provider === "gmail"
    ? "Gmail searches every folder except Trash and Spam"
    : "Outlook searches every folder except Deleted Items";
  return `With include_folders "*", ${scope}, the same as omitting include_folders, ` +
    `so the other entries given with it changed nothing. To search the trash, name it without "*".`;
}

/** The refusal text for search_and_move / search_and_delete. */
export function allFoldersRefusedMessage(): string {
  return `include_folders "*" is for searching only. Name the folders to move or delete from.`;
}
