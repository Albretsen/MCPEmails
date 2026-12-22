// ---------------------------------------------------------------------------
// include_folders means "these folders and no others" — on all three providers.
//
// ── What went wrong ────────────────────────────────────────────────────────
// `searchGmailMessages` and `searchOutlookMessages` both scoped the search when
// `include_folders` held exactly ONE entry and both fell through to the whole
// mailbox for two or more:
//
//   if (includeFolders.length === 1) { …scope… } else { …everything… }
//
// So zero entries and five entries ran identical code. A caller who narrowed
// the search to {Receipts, Invoices} got their inbox, spam and trash back with
// no error and no note, and every Outlook row said `folder: "INBOX"` whether or
// not that was where the message lived. `searchImapMessages` had it right the
// whole time — select each mailbox, merge, sort by date — which is the shape
// both fixes are measured against here.
//
// ── Why half of this is a source scan ──────────────────────────────────────
// index.ts calls `Deno.serve` at module load and exports nothing, so a test
// cannot import either search function and run it. That is a standing
// constraint in this directory, not a choice made for this change; see the same
// note at the top of search-phase-wiring.test.ts.
//
// So the split is the usual one. The DECISIONS — which query Gmail sends, which
// folders Outlook fans out over, how the legs merge into one page — are pure
// functions in search-folder-scope.ts and are run for real below, against
// fixtures that include messages from folders the caller did not list. The
// source scan then pins that each provider function wires those decisions up,
// and in particular that neither `else` branch can widen a scoped search back
// to the whole mailbox again.
//
// Run: deno test --allow-all supabase/functions/mcp-server/
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  applyGmailFolderScope,
  gmailLabelIdsNeedingNames,
  gmailLabelQueryTerm,
  gmailResultFolder,
  mergeOutlookFolderPages,
  planGmailFolderScope,
  OUTLOOK_FOLDER_FANOUT_CAP,
  type OutlookFolderPage,
  planOutlookFolderFanout,
} from "./search-folder-scope.ts";

const SOURCE = await Deno.readTextFile(new URL("./index.ts", import.meta.url));

/**
 * The body of one top-level `async function name(` in index.ts, from its
 * signature to the first line that closes it at column zero.
 *
 * Crude on purpose: the scans below ask only whether a particular call or
 * branch is present inside one function, and a brace-matching parser would be
 * more machinery than that question is worth.
 */
function functionBody(name: string): string {
  const start = SOURCE.indexOf(`async function ${name}(`);
  assert(start !== -1, `index.ts no longer declares ${name}`);
  const end = SOURCE.indexOf("\n}\n", start);
  assert(end !== -1, `could not find the end of ${name}`);
  return SOURCE.slice(start, end);
}

// ---------------------------------------------------------------------------
// Gmail — the constraint goes into the query, because labelIds is an AND.
// ---------------------------------------------------------------------------

Deno.test("no include_folders leaves the Gmail query exactly as the translator built it", () => {
  assertEquals(planGmailFolderScope([]), { query: null, byId: [] });
  assertEquals(
    applyGmailFolderScope("from:alice subject:invoice", null),
    "from:alice subject:invoice",
  );
});

Deno.test("one include_folders entry scopes Gmail to that label and to nothing else", () => {
  assertEquals(planGmailFolderScope(["INBOX"]).query, "in:inbox");
  assertEquals(
    planGmailFolderScope(["Label_7"], { Label_7: "Receipts" }).query,
    "label:Receipts",
  );
});

Deno.test("several include_folders entries become Gmail's brace-OR over exactly those labels", () => {
  const { query: scope } = planGmailFolderScope(["INBOX", "SENT", "Label_7"], {
    Label_7: "Receipts",
  });
  assertEquals(scope, "{in:inbox in:sent label:Receipts}");
});

Deno.test("a Gmail label set names every requested label and no unrequested one", () => {
  const { query: scope } = planGmailFolderScope(["Label_7", "Label_9"], {
    Label_7: "Receipts",
    Label_9: "Invoices",
    Label_11: "Personal",
  });
  assert(scope !== null);
  assertStringIncludes(scope, "label:Receipts");
  assertStringIncludes(scope, "label:Invoices");
  assert(!scope.includes("Personal"), "an unlisted label leaked into the query");
  assert(!scope.includes("in:inbox"), "the inbox was added to a search that never asked for it");
});

Deno.test("a Gmail label name with spaces or a slash is quoted rather than left to split the query", () => {
  assertEquals(
    gmailLabelQueryTerm("Label_7", { Label_7: "Q3 Receipts" }),
    'label:"Q3 Receipts"',
  );
  assertEquals(
    gmailLabelQueryTerm("Label_8", { Label_8: "Work/2026" }),
    'label:"Work/2026"',
  );
});

Deno.test("a Gmail label whose name holds query syntax is selected by id, never written in the query", () => {
  for (
    const name of [
      "A OR B",
      "A|B",
      "{A B}",
      "Clients (2026)",
      "[Imap]/Archive",
      "in:inbox",
      'The "Best" Clients',
      '""',
      "()",
      "🎉",
    ]
  ) {
    const names = { Label_7: name, Label_9: "Invoices" };
    assertEquals(gmailLabelQueryTerm("Label_7", names), null, name);
    assertEquals(
      planGmailFolderScope(["INBOX", "Label_7", "Label_9"], names),
      { query: "{in:inbox label:Invoices}", byId: ["Label_7"] },
      name,
    );
  }
  assertEquals(
    planGmailFolderScope(["Label_1", "Label_2"], { Label_1: "A OR B", Label_2: "C|D" }),
    { query: null, byId: ["Label_1", "Label_2"] },
  );
});

Deno.test("ordinary Gmail label names keep the spelling they have always had", () => {
  for (
    const [name, term] of [
      ["to-do", "label:to-do"],
      ["A or B", 'label:"A or B"'],
      ["R&D, misc.", 'label:"R&D, misc."'],
      ["Größe/2026", 'label:"Größe/2026"'],
      ["請求書", 'label:"請求書"'],
      ["ORDERS", "label:ORDERS"],
    ]
  ) assertEquals(gmailLabelQueryTerm("Label_7", { Label_7: name }), term);
});

Deno.test("a Gmail label set reaching Trash or Spam asks for in:anywhere, which Gmail otherwise omits", () => {
  assertEquals(planGmailFolderScope(["INBOX", "TRASH"]).query, "{in:inbox in:trash} in:anywhere");
  assertEquals(planGmailFolderScope(["SPAM", "SENT"]).query, "{in:spam in:sent} in:anywhere");
  // Nothing hidden in the set, nothing added: in:anywhere would be noise.
  assertEquals(planGmailFolderScope(["INBOX", "SENT"]).query, "{in:inbox in:sent}");
});

Deno.test("Gmail drafts and the inbox categories use the operators Gmail actually publishes", () => {
  assertEquals(gmailLabelQueryTerm("DRAFT"), "in:drafts");
  assertEquals(gmailLabelQueryTerm("STARRED"), "is:starred");
  assertEquals(gmailLabelQueryTerm("CATEGORY_PROMOTIONS"), "category:promotions");
});

Deno.test("the Gmail folder scope binds to the whole query, not to the last OR alternative", () => {
  // `raw` is appended to the translated query verbatim and may carry a
  // top-level OR. Joined with a bare space the brace group would attach to
  // "from:david" alone and the search would return other folders' mail.
  assertEquals(
    applyGmailFolderScope("from:amy OR from:david", "{in:inbox in:sent}"),
    "(from:amy OR from:david) {in:inbox in:sent}",
  );
  // An empty query needs no parentheses around nothing.
  assertEquals(applyGmailFolderScope("", "{in:inbox in:sent}"), "{in:inbox in:sent}");
});

Deno.test("a Gmail label set of system labels alone costs no labels.list round trip", () => {
  assertEquals(gmailLabelIdsNeedingNames(["INBOX", "SENT", "TRASH"]), []);
  assertEquals(gmailLabelIdsNeedingNames(["INBOX", "Label_7"]), ["Label_7"]);
});

Deno.test("a Gmail result is reported under a folder the caller asked for", () => {
  // The message carries three labels; two of them were requested. The first
  // requested one wins, so the answer is stable in the caller's own order.
  assertEquals(
    gmailResultFolder(["UNREAD", "Label_9", "Label_7"], ["Label_7", "Label_9"], "INBOX"),
    "Label_7",
  );
  // Nothing intersects (an unscoped search): fall back, never invent.
  assertEquals(gmailResultFolder(["SENT"], [], "SENT"), "SENT");
});

// ---------------------------------------------------------------------------
// Outlook — one request per folder, merged, with the cap reported.
// ---------------------------------------------------------------------------

Deno.test("an Outlook search under the fan-out cap covers every listed folder and says nothing", () => {
  const plan = planOutlookFolderFanout(["inbox", "sentitems", "archive"]);
  assertEquals(plan.searched, ["inbox", "sentitems", "archive"]);
  assertEquals(plan.skipped, []);
  assertEquals(plan.note, null);
});

Deno.test("no include_folders leaves the Outlook fan-out empty, which is the whole-mailbox case", () => {
  const plan = planOutlookFolderFanout([]);
  assertEquals(plan.searched, []);
  assertEquals(plan.note, null);
});

Deno.test("an Outlook folder list over the cap is narrowed, never widened, and names both halves", () => {
  const folders = ["a", "b", "c", "d", "e", "f", "g"];
  const plan = planOutlookFolderFanout(folders, OUTLOOK_FOLDER_FANOUT_CAP);
  assertEquals(plan.searched.length, OUTLOOK_FOLDER_FANOUT_CAP);
  assertEquals(plan.searched, folders.slice(0, OUTLOOK_FOLDER_FANOUT_CAP));
  assertEquals(plan.skipped, folders.slice(OUTLOOK_FOLDER_FANOUT_CAP));

  const note = plan.note ?? "";
  assert(note !== "", "going over the cap has to be reported");
  for (const f of plan.skipped) {
    assertStringIncludes(note, f);
  }
  for (const f of plan.searched) {
    assertStringIncludes(note, f);
  }
  assertStringIncludes(note, "NOT searched");
  // The caller has to be able to tell that the coverage is short, not wrong.
  assertStringIncludes(note, "narrower");
});

/** A Graph page fixture: `folder` is the leg, `messages` what it returned. */
function page(
  folder: string,
  dates: string[],
  opts: { count?: number | null; hasNextPage?: boolean } = {},
): OutlookFolderPage<{ id: string; receivedDateTime: string }> {
  return {
    folder,
    messages: dates.map((d, i) => ({ id: `${folder}-${i}`, receivedDateTime: d })),
    count: opts.count ?? null,
    hasNextPage: opts.hasNextPage ?? false,
  };
}

const dateOf = (m: { receivedDateTime: string }) => m.receivedDateTime;

Deno.test("an Outlook fan-out returns the folders' messages interleaved newest first", () => {
  const merged = mergeOutlookFolderPages(
    [
      page("inbox", ["2026-09-10T00:00:00Z", "2026-09-06T00:00:00Z"]),
      page("archive", ["2026-09-12T00:00:00Z", "2026-09-08T00:00:00Z"]),
    ],
    0,
    10,
    dateOf,
  );
  assertEquals(
    merged.page.map((r) => r.message.id),
    ["archive-0", "inbox-0", "archive-1", "inbox-1"],
  );
  // Each row keeps the folder its leg asked for, so the caller can see the mix.
  assertEquals(merged.page.map((r) => r.folder), ["archive", "inbox", "archive", "inbox"]);
});

Deno.test("no Outlook result comes from a folder outside include_folders", () => {
  const requested = ["inbox", "archive"];
  const merged = mergeOutlookFolderPages(
    [
      page("inbox", ["2026-09-10T00:00:00Z"]),
      page("archive", ["2026-09-11T00:00:00Z"]),
    ],
    0,
    10,
    dateOf,
  );
  for (const row of merged.page) {
    assert(
      requested.includes(row.folder),
      `a message surfaced under ${row.folder}, which was never requested`,
    );
  }
});

Deno.test("Outlook pagination still walks the merged order rather than one folder at a time", () => {
  const pages = [
    page("inbox", ["2026-09-10T00:00:00Z", "2026-09-06T00:00:00Z"]),
    page("archive", ["2026-09-12T00:00:00Z", "2026-09-08T00:00:00Z"]),
  ];
  const first = mergeOutlookFolderPages(pages, 0, 2, dateOf);
  const second = mergeOutlookFolderPages(pages, 2, 2, dateOf);
  assertEquals(first.page.map((r) => r.message.id), ["archive-0", "inbox-0"]);
  assertEquals(second.page.map((r) => r.message.id), ["archive-1", "inbox-1"]);
  // The first window is short of the pool, so there is demonstrably more.
  assertEquals(first.hasMore, true);
  assertEquals(second.hasMore, false);
});

Deno.test("Outlook reports a total only when every leg supplied an exact count", () => {
  // $filter legs carry @odata.count, and Outlook folders are disjoint, so the
  // sum is exact rather than an estimate.
  const counted = mergeOutlookFolderPages(
    [
      page("inbox", ["2026-09-10T00:00:00Z"], { count: 12 }),
      page("archive", ["2026-09-11T00:00:00Z"], { count: 30 }),
    ],
    0,
    10,
    dateOf,
  );
  assertEquals(counted.total, 42);

  // A $search leg cannot ask for a count, and a partial sum would read as a
  // whole one. Null stays null — the deliberate behaviour this provider has
  // always had rather than a fabricated number.
  const searched = mergeOutlookFolderPages(
    [
      page("inbox", ["2026-09-10T00:00:00Z"], { count: 12 }),
      page("archive", ["2026-09-11T00:00:00Z"], { count: null }),
    ],
    0,
    10,
    dateOf,
  );
  assertEquals(searched.total, null);
});

Deno.test("an Outlook leg with more mail behind it keeps has_more true", () => {
  const merged = mergeOutlookFolderPages(
    [
      page("inbox", ["2026-09-10T00:00:00Z"], { hasNextPage: true }),
      page("archive", ["2026-09-11T00:00:00Z"]),
    ],
    0,
    10,
    dateOf,
  );
  assertEquals(merged.page.length, 2);
  assertEquals(merged.hasMore, true);
});

Deno.test("an Outlook message with no usable date sorts last instead of jumping the page", () => {
  const merged = mergeOutlookFolderPages(
    [
      page("inbox", ["", "2026-09-06T00:00:00Z"]),
      page("archive", ["2026-09-12T00:00:00Z"]),
    ],
    0,
    10,
    dateOf,
  );
  assertEquals(
    merged.page.map((r) => r.message.id),
    ["archive-0", "inbox-1", "inbox-0"],
  );
});

// ---------------------------------------------------------------------------
// The wiring in index.ts, which a test cannot import and run.
// ---------------------------------------------------------------------------

Deno.test("searchGmailMessages searches the named labels in one query and every other one by id", () => {
  const body = functionBody("searchGmailMessages");
  assertStringIncludes(body, "planGmailFolderScope(includeFolders, labelNamesById)");
  assertStringIncludes(body, "applyGmailFolderScope(baseQuery, scope.query)");
  assertStringIncludes(
    body,
    "for (const labelId of scope.byId) legs.push({ q: baseQuery, labelId });",
  );
  assertStringIncludes(
    body,
    "legs.push({ q: baseQuery, labelId: gmailFolderToLabel(includeFolders[0]) });",
  );
});

Deno.test("searchGmailMessages has no branch left that drops the folder scope", () => {
  const body = functionBody("searchGmailMessages");
  // The scope is computed for every list > 1 and applied unconditionally; there
  // is no `else` that quietly hands Gmail an unscoped `q`.
  assertStringIncludes(body, "const scopeInQuery = includeFolders.length > 1;");
  assert(
    !/fall back to full-inbox search/.test(body),
    "the widening fallback comment is back, which means the branch probably is too",
  );
});

Deno.test("searchOutlookMessages reaches /me/messages only when no folder was listed", () => {
  const body = functionBody("searchOutlookMessages");
  assertStringIncludes(body, "planOutlookFolderFanout(canonical.ids");
  assertStringIncludes(body, "graphCanonicalFanoutFolders(accessToken, includeFolders");
  assertStringIncludes(body, "fanout.searched.length === 0");
  assertStringIncludes(body, "/me/mailFolders/");
  assertEquals(
    // graphFetch takes paths relative to the v1.0 root since 2026-09-25, so the
    // whole-mailbox endpoint is the bare string literal "/me/messages".
    body.match(/"\/me\/messages"/g)?.length,
    1,
    "the whole-mailbox URL appears on more than the unscoped branch",
  );
  assert(
    !/includeFolders\.length === 1/.test(body),
    "the single-folder special case is back, which is what the fan-out replaced",
  );
});

Deno.test("searchOutlookMessages issues one request per folder and merges them", () => {
  const body = functionBody("searchOutlookMessages");
  assertStringIncludes(body, "legs.map(");
  assertStringIncludes(body, "await Promise.all(");
  assertStringIncludes(body, "mergeOutlookFolderPages(");
  // Each row is reported under the leg it came from, not a hardcoded INBOX.
  assert(
    !/const folder = includeFolders\.length === 1 \? includeFolders\[0\] : "INBOX"/.test(body),
    "every row is being stamped INBOX again",
  );
});

Deno.test("searchOutlookMessages publishes the capped fan-out on the standard notes key", () => {
  const body = functionBody("searchOutlookMessages");
  assertStringIncludes(body, "fanout.note ? { notes: [fanout.note] } : {}");
});

// ---------------------------------------------------------------------------
// The advertised schema — what a caller is told `include_folders` covers.
//
// The behaviour above is only half of this argument. The other half is the one
// sentence in tools/list that says what happens when the list is omitted, and
// that sentence is how the public docs came to claim an omitted list searches
// every folder: email_search stated the default, email_search_and_move stated
// half of it, and email_search_and_delete said "Folder names to search." and
// nothing else. Three tools, one resolver (resolveIncludeFolders), three
// different stories. They now share INCLUDE_FOLDERS_DESCRIPTION, and these
// tests fail the moment one of them grows a private copy again.
// ---------------------------------------------------------------------------

/**
 * The concatenated string literal of a top-level `const NAME = "..." + ...;`.
 *
 * Ends on the first `";` that closes a line, not on the first semicolon: this
 * particular constant has one inside the sentence it declares.
 */
function sourceStringConstant(name: string): string {
  const start = SOURCE.indexOf(`const ${name} =`);
  assert(start !== -1, `index.ts no longer declares ${name}`);
  const end = SOURCE.indexOf('";\n', start);
  assert(end !== -1, `could not find the end of ${name}`);
  return [...SOURCE.slice(start, end + 1).matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("");
}

/**
 * The advertised `include_folders` description of one registry tool.
 *
 * Resolves the shared constant when the tool uses it, and falls back to reading
 * a literal — so a tool that stops sharing is measured on what it actually
 * says rather than failing to be found.
 */
function includeFoldersDescription(tool: string): string {
  const start = SOURCE.indexOf(`\n    name: "${tool}",`);
  assert(start !== -1, `index.ts no longer registers ${tool}`);
  const next = SOURCE.indexOf('\n    name: "', start + 1);
  const entry = SOURCE.slice(start, next === -1 ? SOURCE.length : next);
  const block = /include_folders: \{[\s\S]*?description:\s*([\s\S]*?),\n/.exec(entry);
  assert(block, `${tool} no longer advertises include_folders`);
  const expr = block[1].trim();
  if (expr === "INCLUDE_FOLDERS_DESCRIPTION") return sourceStringConstant("INCLUDE_FOLDERS_DESCRIPTION");
  return [...expr.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("");
}

/**
 * Every tool that advertises the argument. email_read is absent on purpose: it
 * is a consolidated tool, and buildConsolidatedSchema copies the property
 * object straight off the legacy email_search entry, so it publishes this exact
 * text without a second copy to check.
 */
const INCLUDE_FOLDERS_TOOLS = [
  "email_search",
  "email_search_and_move",
  "email_search_and_delete",
];

Deno.test("every tool that takes include_folders says what an omitted list covers", () => {
  for (const tool of INCLUDE_FOLDERS_TOOLS) {
    const description = includeFoldersDescription(tool);
    // The default IS the fact that went missing: on generic IMAP an omitted
    // list is INBOX and nothing else, which narrows every sweep silently.
    assertStringIncludes(description, "INBOX only");
    assertStringIncludes(description, "archive or sent");
    // And the two providers where that is not true, both of them. Naming only
    // Gmail is what the text said until 2026-09-14; Outlook searches every
    // folder as well, and a caller who reads "IMAP only" of an Outlook inbox
    // adds folders they never needed to name.
    assertStringIncludes(description, "Gmail");
    assertStringIncludes(description, "Outlook");
  }
});

Deno.test("the three include_folders descriptions are one sentence, not three variants", () => {
  const [first, ...rest] = INCLUDE_FOLDERS_TOOLS.map(includeFoldersDescription);
  for (const other of rest) {
    assertEquals(other, first, "a tool has grown its own copy of the folder-scope text");
  }
  // Shared by reference, not by coincidence: every advertised block names the
  // constant, so there is no literal left to drift.
  const blocks = [...SOURCE.matchAll(/\n\s+include_folders: \{([\s\S]*?)\n\s+\},/g)];
  assertEquals(blocks.length, INCLUDE_FOLDERS_TOOLS.length, "an include_folders schema appeared or vanished");
  for (const block of blocks) {
    assertStringIncludes(block[1], "description: INCLUDE_FOLDERS_DESCRIPTION");
  }
});

Deno.test("include_folders points at folder_list and does not promise that an alias resolves", () => {
  // Measured 2026-10-02: 87% of the folder_not_found errors on this argument
  // came from a model that passed a bare alias without listing folders first,
  // which is what "(names and aliases resolve for you)" told it to do. Names
  // come from folder_list; an alias works where the mailbox has that role.
  const description = sourceStringConstant("INCLUDE_FOLDERS_DESCRIPTION");
  assertStringIncludes(description, "folder_list");
  assertStringIncludes(description, "where the mailbox has that role");
  assert(
    !/aliases resolve for you/i.test(description),
    "the description promises again that every alias resolves",
  );
  // Tool descriptions are paid for on every tools/list. The sentence it
  // replaced was 305 characters; this is a ceiling, not a target. Raised from
  // 325 on 2026-12-13 for the one sentence on "*" (include-folders-all.ts).
  assert(description.length <= 370, `include_folders grew to ${description.length} characters`);
});

Deno.test("email_list's folder description says the same thing", () => {
  const start = SOURCE.indexOf('\n    name: "email_list",');
  assert(start !== -1, "index.ts no longer registers email_list");
  const entry = SOURCE.slice(start, SOURCE.indexOf('\n    name: "', start + 1));
  const block = /\n\s+folder: \{[\s\S]*?description:\s*([\s\S]*?),\n\s+\},/.exec(entry);
  assert(block, "email_list no longer advertises folder");
  const description = [...block[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("");
  assertStringIncludes(description, "folder_list");
  assertStringIncludes(description, "where the mailbox has that role");
  assert(!/aliases resolve for\s*you/i.test(description));
  assert(description.length <= 225, `folder grew to ${description.length} characters`);
});

Deno.test("every not-found raised in index.ts tells the message which alias failed and what the host is", () => {
  // The message can only leave out the alias that failed, and only call a
  // Gmail-over-IMAP inbox Gmail, if the call sites hand it those two facts.
  const resolver = functionBody("resolveFolderId");
  assertStringIncludes(resolver, "failedAlias: alias.aliases[0],");
  assertStringIncludes(resolver, "failedAlias: alias?.aliases[0],");
  assertEquals(resolver.split("imapHost: inbox.imap_host,").length - 1, 2);
  const list = functionBody("executeListInbox");
  assertStringIncludes(list, "failedAlias: lookupCanonicalAlias(folder)?.aliases[0],");
  assertStringIncludes(list, "imapHost: inbox.imap_host,");
});

Deno.test("no advertised description names a list action on the folder tool", () => {
  // `folder` has had no list action since the read/write split: listing is
  // `folder_list`. A description that says otherwise sends a model to a call
  // that is refused.
  const code = SOURCE.split("\n").filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line)).join("\n");
  assert(!code.includes("folder action: list"), "a string still says 'folder action: list'");
  assert(!code.includes("Folder id from action: list"), "folder_id still points at a list action");
});

// ---------------------------------------------------------------------------
// The cap note has to reach the two tools that rebuild their own result.
// ---------------------------------------------------------------------------

Deno.test("executeSearchAndMove carries the search phase's notes onto the move result", () => {
  const body = functionBody("executeSearchAndMove");
  // Both success paths: the sweep that moved mail, and the one that matched
  // nothing — which is the path where an unreported cap reads as "your mailbox
  // does not contain that" rather than "three folders were not looked at".
  assertStringIncludes(body, "attachResultNotes(moveResult, searchResult.notes)");
  assertStringIncludes(body, "attachResultNotes(emptyResult, searchResult.notes)");
  assert(
    !body.includes("\n    return formatBulkResult("),
    "the bulk result is returned directly again, so the search's notes are dropped",
  );
});

Deno.test("executeSearchAndDelete carries the search phase's notes onto the delete result", () => {
  const body = functionBody("executeSearchAndDelete");
  assertStringIncludes(body, "attachResultNotes(deleteResult, searchResult.notes)");
  assertStringIncludes(body, "attachResultNotes(emptyResult, searchResult.notes)");
  assert(
    !body.includes("\n    return formatBulkResult("),
    "the bulk result is returned directly again, so the search's notes are dropped",
  );
});

Deno.test("the Outlook cap note names folders by label, never by Graph id", () => {
  const ids = ["AAMkAD-inbox==", "AAMkAD-sent==", "AAMkAD-a==", "AAMkAD-b==", "AAMkAD-c==", "AAMkAD-d=="];
  const labels = new Map([
    ["AAMkAD-inbox==", "INBOX"],
    ["AAMkAD-sent==", "Sendte elementer"],
    ["AAMkAD-a==", "Kvitteringer/2024"],
    ["AAMkAD-b==", "Kunder"],
    ["AAMkAD-c==", "Arkiv"],
  ]);
  const plan = planOutlookFolderFanout(ids, OUTLOOK_FOLDER_FANOUT_CAP, labels);
  assertEquals(plan.searched, ids.slice(0, 4), "the legs still use ids");
  const note = plan.note ?? "";
  assertStringIncludes(note, "INBOX, Sendte elementer, Kvitteringer/2024, Kunder.");
  assertStringIncludes(note, "NOT searched: Arkiv, AAMkAD-d==.");
  assert(!note.includes("AAMkAD-inbox=="), "a labelled id is not printed");
});

Deno.test("the same folder listed twice takes one fan-out slot", () => {
  const plan = planOutlookFolderFanout(["DEL", "a", "DEL", "b", "c"], OUTLOOK_FOLDER_FANOUT_CAP);
  assertEquals(plan.searched, ["DEL", "a", "b", "c"]);
  assertEquals(plan.skipped, []);
  assertEquals(plan.note, null);
});
