// include_folders: ["*"] (blind test 2026-12-13). See include-folders-all.ts.
// The expansion rule runs for real; its wiring in index.ts is pinned by source
// scan, as search-latency-20261015.test.ts does.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  ALL_FOLDERS_MAX,
  allFoldersCappedNote,
  allFoldersExtrasDroppedNote,
  hasAllFoldersToken,
  imapAllFolders,
  withoutAllFoldersToken,
} from "./include-folders-all.ts";
import { imapFolderRoles } from "./folder-overrides.ts";
import type { MailboxListEntry } from "./imap-folder-target.ts";

const INDEX = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const fnBody = (name: string): string => {
  const start = INDEX.indexOf(`async function ${name}(`);
  assert(start >= 0, `${name} not found`);
  return INDEX.slice(start, INDEX.indexOf("\n}\n", start));
};

function mb(name: string, ...flags: string[]): MailboxListEntry {
  return { name, delimiter: ".", flags };
}

const LAYOUT = [
  mb("Archive", "\\Archive"),
  mb("INBOX"),
  mb("Junk", "\\Junk"),
  mb("Sent", "\\Sent"),
  mb("Trash", "\\Trash"),
  mb("Drafts", "\\Drafts"),
  mb("[Folders]", "\\Noselect", "\\HasChildren"),
  mb("Projects"),
  mb("Old", "\\NonExistent"),
];

Deno.test("\"*\" is spotted with whitespace, and removed from the rest of the list", () => {
  assert(hasAllFoldersToken([" * "]));
  assert(!hasAllFoldersToken(["inbox", "**"]));
  assertEquals(withoutAllFoldersToken(["*", "trash", " * "]), ["trash"]);
});

Deno.test("IMAP \"*\": every selectable folder but trash and spam, INBOX first", () => {
  const roles = imapFolderRoles(LAYOUT, {});
  const all = imapAllFolders(LAYOUT, roles, []);
  assertEquals(all.folders, ["INBOX", "Archive", "Sent", "Drafts", "Projects"]);
  assertEquals(all.matched, 5);
});

Deno.test("IMAP \"*\" with trash named: trash is searched, right after INBOX", () => {
  const roles = imapFolderRoles(LAYOUT, {});
  assertEquals(imapAllFolders(LAYOUT, roles, ["Trash"]).folders, ["INBOX", "Trash", "Archive", "Sent", "Drafts", "Projects"]);
});

Deno.test("IMAP \"*\": a trash or spam folder found by role only (no flag) is still left out", () => {
  const layout = [mb("INBOX"), mb("Papierkorb"), mb("Spam"), mb("Kunden")];
  const roles = imapFolderRoles(layout, { trash: "Papierkorb" });
  assertEquals(imapAllFolders(layout, roles, []).folders, ["INBOX", "Kunden"]);
});

Deno.test("IMAP \"*\": capped, and the cap is said in a note", () => {
  const many = [mb("INBOX"), ...Array.from({ length: 70 }, (_, i) => mb(`F${i}`))];
  const all = imapAllFolders(many, imapFolderRoles(many, {}), ["F69"]);
  assertEquals(all.folders.length, ALL_FOLDERS_MAX);
  assertEquals(all.folders.slice(0, 2), ["INBOX", "F69"]);
  assertEquals(all.matched, 71);
  const note = allFoldersCappedNote(all.matched, all.folders.length);
  assertStringIncludes(note, "matched 71 folders");
  assertStringIncludes(note, `covered the first ${ALL_FOLDERS_MAX}`);
  assert(!/\u2014/.test(note + allFoldersExtrasDroppedNote("gmail") + allFoldersExtrasDroppedNote("outlook")));
});

Deno.test("email_search expands \"*\" before resolving; the sweep tools refuse it", () => {
  const search = fnBody("executeSearchEmails");
  assertStringIncludes(search, "scope = await resolveSearchFolders(inbox, includeFolders, session);");
  assertStringIncludes(search, "notes: [...scope.notes, ...(found.notes ?? [])]");
  const scope = fnBody("resolveSearchFolders");
  // Gmail and Outlook: the omitted default, no folder list.
  assertStringIncludes(scope, 'if (inbox.provider === "gmail" || inbox.provider === "outlook") {');
  assertStringIncludes(scope, "return { folders: [], notes: extras ? [allFoldersExtrasDroppedNote(inbox.provider)] : [] };");
  // IMAP: ONE LIST, shared with the named entries' resolution.
  assertEquals(scope.split("imapMailboxListing(").length - 1, 1);
  assertStringIncludes(scope, "resolveIncludeFolders(inbox, named, session, listing)");
  // A "*" that reaches the shared resolver came from search_and_move / search_and_delete.
  const resolve = fnBody("resolveIncludeFolders");
  assertStringIncludes(resolve, "if (f.trim() === ALL_FOLDERS_TOKEN) {");
  assertStringIncludes(resolve, "message: allFoldersRefusedMessage(),");
});

Deno.test("search rows carry rfc_message_id on every provider, from data the call already fetches", () => {
  assertStringIncludes(fnBody("searchImapMessages"), "rfc_message_id: bareMessageId(s.envelope.messageId),");
  const gmail = fnBody("searchGmailMessages");
  assertStringIncludes(gmail, 'rfc_message_id: bareMessageId(hdrs["message-id"]),');
  assertStringIncludes(gmail, 'gmailPageMetadata(accessToken, pageRefs, "summary", true)');
  const outlook = fnBody("searchOutlookMessages");
  assertStringIncludes(outlook, "rfc_message_id: bareMessageId(msg.internetMessageId),");
  assertStringIncludes(outlook, '"internetMessageId"');
});
