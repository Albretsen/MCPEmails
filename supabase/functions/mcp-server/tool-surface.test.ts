// ---------------------------------------------------------------------------
// The tool surface: what `tools/list` advertises, and what `tools/call` still
// accepts.
//
// These are two different sets on purpose, and the gap between them is a
// back-compatibility obligation rather than an oversight.
//
// WHY THE GAP EXISTS. Anthropic's connector review criteria reject a tool that
// mixes safe and unsafe operations behind one name, and require the halves to
// be separate TOOLS rather than separately documented actions. Five tools were
// non-compliant: `folder`, `draft`, `schedule`, `signature` and `automation`
// each carried a read action in among their writes.
//
// THE SECOND REASON, and it is not about reads at all. Annotations are per
// TOOL, and a client decides whether to interrupt the user from
// `destructiveHint`: read-only tools may run without per-call confirmation,
// destructive ones always prompt, with no per-action grade and no user
// override. `email_organize` therefore had to be annotated for
// `search_and_move`, the one action of the seven that acts on everything a
// caller-supplied filter matches, and `archive` and `flag` paid for it with a
// permission prompt on every message of every morning triage. So that action
// moved out too, by the same mechanism, and `email_search_and_move` carries
// the destructive flag alone.
//
// WHY THE GAP CANNOT BE CLOSED. claude.ai caches a connector's tool SET at
// connect time. Every user connected before 2026-09-09 holds those names with
// their ORIGINAL action enums. Moving the actions rather than copying them
// would break the first `folder{action:"list"}` or
// `email_organize{action:"search_and_move"}` that any of those sessions makes,
// with no warning and no path to recovery short of every user reconnecting. So
// the split is advertised-only: the withheld halves are published under new
// names, and the old names keep accepting everything they ever did.
//
// That makes this file's second half the load-bearing one. The first half can
// only tell you the directory submission is well-formed; the second half is
// what tells you the paying customers connected right now still work.
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isAdvertisedTool } from "./advertised-schema.ts";
import { allowsLenientArguments } from "./consolidated-arguments.ts";
import { actionSelectorIndex, resolveActionSelector } from "./action-selector.ts";
import { retiredArgumentNames } from "./argument-aliases.ts";
import { serializeToolForList } from "./mcp-app-resources.ts";
import {
  buildDraftEditorEnvelope,
  buildPlainDraftRead,
  type NormalizedDraft,
} from "./mcp-app-drafts.ts";

// index.ts builds its registry at module load and reads env while doing it, so
// the environment has to be arranged BEFORE the import runs. A static import is
// hoisted above these calls, hence the dynamic one.
//
//   MCP_INTROSPECTION_ONLY  the mode the Dockerfile already uses to load this
//                           module with no Supabase credentials. Its whole
//                           point is looking at the tool surface.
//   MCP_SERVER_NO_LISTEN    skip the Deno.serve at the bottom of index.ts, so
//                           importing it here does not bind a port.
Deno.env.set("MCP_INTROSPECTION_ONLY", "1");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
const {
  CONSOLIDATED_ARGUMENT_INDEX,
  CONSOLIDATED_SPECS,
  dispatchExecutor,
  PER_OPERATION_LISTING,
  TOOL_ANNOTATIONS,
  TOOL_REGISTRY,
  validateInputSchema,
} = await import(
  "./index.ts"
);

/** Every tool `tools/list` emits for a key holding every scope. */
function advertisedTools() {
  return TOOL_REGISTRY.filter((tool) => isAdvertisedTool(tool.name));
}

function registryEntry(name: string) {
  const tool = TOOL_REGISTRY.find((candidate) => candidate.name === name);
  assert(tool, `${name} is missing from TOOL_REGISTRY`);
  return tool!;
}

/** The `action` enum as it reaches a client, via the real serializer. */
function advertisedActions(name: string): string[] {
  const listed = serializeToolForList(registryEntry(name)) as {
    inputSchema: { properties?: Record<string, { enum?: string[] }> };
  };
  return listed.inputSchema.properties?.action?.enum ?? [];
}

/** The `action` enum the validator enforces, which is the wider one. */
function acceptedActions(name: string): string[] {
  const schema = registryEntry(name).inputSchema as {
    properties?: Record<string, { enum?: string[] }>;
  };
  return schema.properties?.action?.enum ?? [];
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. The advertised surface
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("tools/list advertises exactly the post-split surface", () => {
  assertEquals(
    advertisedTools().map((tool) => tool.name),
    [
      "inbox_list",
      "email_read",
      "email_save_to_cloud",
      "email_organize",
      "email_search_and_move",
      "email_delete",
      "email_compose",
      "folder_list",
      "folder",
      "draft_list",
      "draft",
      "schedule_list",
      "schedule",
      // Pro (reminders): registered here, hidden from every workspace by the
      // Pro gate until pro_features_enabled / pro_features_public (see the
      // reminders tests for the hidden listing).
      "inbox_memory",
      "inbox_memory_update",
      "reminder_list",
      "reminder",
      "signature_get",
      "signature_set",
      "automation_read",
      "automation",
      "contact_search",
      "approval_review",
      "approval_decide",
      "approval_update",
      "approval_schedule",
      "bulk_execute",
      "bulk_cancel",
      // The draft-editor card's tools (contract §8), listed unconditionally.
      // App-only like the six above where the editor is on. `draft_read` is
      // also the plain single-draft read where it is not.
      "draft_read",
      "draft_editor_save",
      "draft_editor_hide",
      // Subscription cleanup. In the registry for every client; tools/list
      // drops both for a workspace without subscription_cleanup_enabled.
      "subscriptions_scan",
      "subscriptions_cleanup",
      "card_automation",
    ],
  );
});

Deno.test("`signature` is registered and callable but never listed", () => {
  assert(!isAdvertisedTool("signature"), "signature is withheld from tools/list");
  assert(
    !advertisedTools().some((tool) => tool.name === "signature"),
    "and really is absent from the advertised list",
  );
  // The point of withholding rather than deleting.
  assert(registryEntry("signature"), "but it is still in the registry, so it still dispatches");
});

Deno.test("no advertised tool mixes read and write operations", () => {
  // The review criterion itself, expressed against the annotations the
  // directory reads. For a consolidated tool, every action it ADVERTISES must
  // agree with the tool's own readOnlyHint: a read-only tool may keep an
  // action enum, but a tool that writes must not advertise a way to only read.
  //
  // Derived from TOOL_ANNOTATIONS, which is the per-operation table the legacy
  // tools already publish, so this cannot drift from what the operations are.
  for (const tool of advertisedTools()) {
    const spec = CONSOLIDATED_SPECS[tool.name];
    if (!spec) continue; // inbox_list, contact_search, the app-only tools.
    const toolIsReadOnly = tool.annotations?.readOnlyHint === true;
    for (const [actionName, action] of Object.entries(spec.actions)) {
      if (action.advertised === false) continue;
      const operation = TOOL_ANNOTATIONS[action.legacy];
      assert(operation, `${action.legacy} has no annotations to check`);
      assertEquals(
        operation.readOnlyHint,
        toolIsReadOnly,
        `${tool.name} is ${toolIsReadOnly ? "read-only" : "a write tool"} but advertises ` +
          `'${actionName}' (${action.legacy}), which is ` +
          `${operation.readOnlyHint ? "read-only" : "a write"}`,
      );
    }
  }
});

Deno.test("the write tools advertise their writes and nothing else", () => {
  // The reversible six. `search_and_move` is deliberately absent: it is the one
  // that made the whole tool destructive, and it ships as email_search_and_move.
  assertEquals(advertisedActions("email_organize"), [
    "move",
    "move_batch",
    "copy",
    "copy_batch",
    "flag",
    "archive",
  ]);
  assertEquals(advertisedActions("folder"), ["create", "rename", "delete"]);
  assertEquals(advertisedActions("draft"), ["create", "reply", "update", "send", "delete", "upload_link"]);
  assertEquals(advertisedActions("inbox_memory_update"), [
    "review_start",
    "review_finish",
    "review_discard",
    "shortcut_save",
    "shortcut_remove",
    "shortcut_use",
  ]);
  assertEquals(advertisedActions("schedule"), ["create", "cancel"]);
  assertEquals(advertisedActions("automation"), [
    "create",
    "update",
    "enable",
    "disable",
    "delete",
  ]);
});

Deno.test("inbox memory writes keep their per-operation schemas and handlers", () => {
  const schema = registryEntry("inbox_memory_update").inputSchema;
  const id = "b7d7a1b9-9601-49a5-a557-6c04448e7fc3";
  const examples = {
    review_start: {},
    review_finish: { id },
    review_discard: { id },
    shortcut_save: { kind: "document", name: "Receipts", query: "receipt", days: 30 },
    shortcut_remove: { id },
    shortcut_use: { id },
  };
  for (const [action, args] of Object.entries(examples)) {
    const legacy = "inbox_" + action;
    assertEquals(CONSOLIDATED_SPECS.inbox_memory_update.actions[action].legacy, legacy);
    const operation = PER_OPERATION_LISTING.find((tool) => tool.name === legacy)!;
    assertEquals(validateInputSchema(operation.inputSchema, args), []);
    assertEquals(validateInputSchema(schema, { action, ...args }), []);
    if (action !== "review_start") assert(validateInputSchema(schema, { action }).length > 0);
  }
  assert(validateInputSchema(schema, { action: "review_finish", id, query: "receipt" }).length > 0);
  assert(validateInputSchema(schema, {}).length > 0);
  assert(validateInputSchema(registryEntry("inbox_memory").inputSchema, { action: "review_start" }).length > 0);
});

Deno.test("the read tools are read-only and carry no write action", () => {
  // A read-only tool MAY keep an action enum under the criteria, which is why
  // automation_read is one tool over four actions rather than four tools.
  assertEquals(advertisedActions("automation_read"), ["list", "get", "runs", "preview"]);
  // The other four have no selector at all: they are one operation each.
  for (const name of ["folder_list", "draft_list", "schedule_list", "signature_get"]) {
    assertEquals(advertisedActions(name), [], `${name} takes no action argument`);
  }
  for (const name of ["folder_list", "draft_list", "schedule_list", "signature_get", "automation_read"]) {
    assertEquals(
      registryEntry(name).annotations?.readOnlyHint,
      true,
      `${name} must be annotated read-only, the directory auto-permissions on it`,
    );
    assertEquals(registryEntry(name).annotations?.destructiveHint, false, `${name} destroys nothing`);
  }
});

/**
 * The actions a user runs dozens of times in a morning, on individual messages
 * they are looking at, and would never sit through a permission prompt for.
 *
 * Naming them here rather than asserting on `email_organize` alone is the
 * point: the failure this guards against is not "someone flipped a boolean",
 * it is "someone added a sweeping action to a triage tool and re-earned the
 * flag for the whole thing". Either way the tool bundling these stops being
 * auto-allowable and the product's core use case starts prompting again.
 */
const ROUTINE_TRIAGE_ACTIONS = ["archive", "flag", "move"];

Deno.test("no tool that bundles routine triage is annotated destructive", () => {
  let checked = 0;
  for (const tool of advertisedTools()) {
    const spec = CONSOLIDATED_SPECS[tool.name];
    if (!spec) continue;
    const bundled = ROUTINE_TRIAGE_ACTIONS.filter((action) =>
      spec.actions[action] && spec.actions[action].advertised !== false
    );
    if (bundled.length === 0) continue;
    checked += 1;
    assertEquals(
      tool.annotations?.destructiveHint,
      false,
      `${tool.name} advertises ${bundled.join(", ")} but is annotated destructive, so a ` +
        `client can never auto-allow it and every one of those calls prompts the user ` +
        `forever. Move the destructive action onto its own tool instead (advertised: ` +
        `false + a promoted registry entry), the way search_and_move was.`,
    );
  }
  // Guards the guard: a rename of any of these actions would otherwise turn
  // this test into a silent no-op.
  assert(checked > 0, "no tool matched ROUTINE_TRIAGE_ACTIONS; the action names have moved");
});

Deno.test("email_organize is annotated for what it can actually do", () => {
  const annotations = registryEntry("email_organize").annotations!;
  // Writes: it moves, copies, flags and archives. Never read-only.
  assertEquals(annotations.readOnlyHint, false);
  // Reversible and caller-enumerated: every advertised action acts only on ids
  // the caller passed, and is undone by another call.
  assertEquals(annotations.destructiveHint, false);
  // NOT idempotent, and deliberately so. move/move_batch/flag/archive converge
  // on a stated end state, but IMAP UID COPY and the Graph /copy endpoint each
  // create a new message per call, so a retried copy leaves two copies.
  assertEquals(annotations.idempotentHint, false);
  assertEquals(
    TOOL_ANNOTATIONS["email_copy"].idempotentHint,
    false,
    "email_organize's idempotentHint: false is justified by copy; if copy ever " +
      "became idempotent the tool-level hint should be revisited",
  );
});

Deno.test("the sweep carries the destructive flag email_organize gave up", () => {
  const annotations = registryEntry("email_search_and_move").annotations!;
  assertEquals(annotations.readOnlyHint, false);
  assertEquals(
    annotations.destructiveHint,
    true,
    "the whole point of the split is that this one still prompts",
  );
  // Idempotent: once the matches have moved they no longer match the search, so
  // a repeated call converges rather than compounding.
  assertEquals(annotations.idempotentHint, true);
});

Deno.test("the tools split out of a mixed one keep the right write annotations", () => {
  assertEquals(registryEntry("signature_set").annotations?.readOnlyHint, false);
  // True since 2026-10-13: it overwrites the stored signature, and OpenAI's
  // scan reads an overwrite as destructive whether or not it can be redone.
  assertEquals(registryEntry("signature_set").annotations?.destructiveHint, true);
  // folder deletes a label off every message carrying it, and draft discards an
  // unsent draft. Both were already flagged destructive and must stay so: the
  // client reads the annotation, not the prose.
  assertEquals(registryEntry("folder").annotations?.destructiveHint, true);
  assertEquals(registryEntry("draft").annotations?.destructiveHint, true);
  assertEquals(registryEntry("automation").annotations?.destructiveHint, true);
});

// ═══════════════════════════════════════════════════════════════════════════
// The three hints a directory submission is judged on
//
// OpenAI's plugin review rejected v1.0.0 on 2026-09-15 with "one or more of
// the tool's annotations do not appear to match the tool's behaviour", and the
// published rules it judges against are narrower than the MCP spec's prose:
//
//   readOnlyHint    true ONLY if the tool strictly fetches and changes nothing,
//                   "even in only select modes, through default parameters, or
//                   through indirect side effects".
//   destructiveHint true if it can cause an IRREVERSIBLE outcome, which
//                   explicitly includes "sending messages ... you can't undo".
//   openWorldHint   false when the tool "is limited to a bounded private
//                   account or workspace, even when that service is externally
//                   hosted". One connected mailbox is such an account.
//
// These tests hold the surface to those three sentences, because the booleans
// are submitted with a written justification per tool and a value that drifts
// out from under its justification is the thing that gets a plugin pulled.
// ═══════════════════════════════════════════════════════════════════════════

/** Tools that can reach a party outside the connected mailbox. */
// `subscriptions_cleanup` sends an RFC 8058 one-click POST to the sender's
// server, which is outside the account.
// `email_save_to_cloud` writes a file into the user's Google Drive or OneDrive.
const OPEN_WORLD_TOOLS = ["email_compose", "draft", "schedule", "automation", "subscriptions_cleanup", "email_save_to_cloud"];

Deno.test("openWorldHint is true only where the tool can reach outside the account", () => {
  for (const tool of advertisedTools()) {
    const expected = OPEN_WORLD_TOOLS.includes(tool.name);
    assertEquals(
      tool.annotations?.openWorldHint,
      expected,
      `${tool.name} publishes openWorldHint: ${tool.annotations?.openWorldHint}. ` +
        (expected
          ? `It sends to recipients outside the mailbox, so the hint must be true.`
          : `Everything it touches is one connected mailbox or this workspace's own ` +
            `rows, which the review rules call a bounded private account: the hint ` +
            `must be false. A blanket true across all 17 mail tools is what was ` +
            `rejected on 2026-09-15.`),
    );
  }
});

Deno.test("a tool that can send mail is annotated destructive", () => {
  // Nothing recalls a delivered message. The three tools that can put one on
  // the wire (directly, from a draft, or on a schedule) therefore carry the
  // flag, whatever else they do. `automation` is here too: its rules can be
  // given a forward action.
  for (const name of ["email_compose", "draft", "schedule", "automation"]) {
    assertEquals(
      registryEntry(name).annotations?.destructiveHint,
      true,
      `${name} can put a message on the wire and cannot take it back`,
    );
  }
});

Deno.test("email_read advertises nothing that writes", () => {
  // The hint and the schema have to agree. `mark_as_read` wrote the \Seen flag
  // at the provider from inside a readOnlyHint: true tool; it was retired
  // rather than the hint flipped, so the property must not come back to any
  // action of this tool. Checked against the SERIALIZED schema, which is what a
  // reviewer reads.
  assertEquals(registryEntry("email_read").annotations?.readOnlyHint, true);
  const listed = JSON.stringify(serializeToolForList(registryEntry("email_read")));
  assert(
    !listed.includes("mark_as_read"),
    "email_read advertises mark_as_read again; either drop it or stop claiming readOnlyHint",
  );
  // Still accepted on the wire, because every connected client cached the old
  // schema. Accepted and ignored, not accepted and honoured.
  assertEquals(retiredArgumentNames("email_read").includes("mark_as_read"), true);
});

Deno.test("every advertised tool states all four hints explicitly", () => {
  // "Confirm the annotations are explicitly set to true or false (not null) for
  // each tool" — the rejection mail, verbatim. An omitted hint reads as unknown.
  for (const tool of advertisedTools()) {
    for (
      const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]
    ) {
      assertEquals(
        typeof (tool.annotations as Record<string, unknown> | undefined)?.[hint],
        "boolean",
        `${tool.name} must state ${hint} as a boolean`,
      );
    }
  }
});

/**
 * The reviewer-facing justifications, parsed back out of the file they are
 * pasted from.
 *
 * `## <tool> (readOnly: X, destructive: Y, openWorld: Z)`, one heading per
 * advertised tool. Values only; the prose under each heading is what a human
 * reads and is not machine-checkable.
 */
function justificationValues(markdown: string): Record<string, Record<string, boolean>> {
  const values: Record<string, Record<string, boolean>> = {};
  const heading =
    /^## ([a-z_]+) \(readOnly: (true|false), destructive: (true|false), openWorld: (true|false)\)$/gm;
  for (const match of markdown.matchAll(heading)) {
    values[match[1]] = {
      readOnlyHint: match[2] === "true",
      destructiveHint: match[3] === "true",
      openWorldHint: match[4] === "true",
    };
  }
  return values;
}

Deno.test("the submitted justifications describe the annotations the server ships", async () => {
  // The rejection this guards against is not "a boolean is wrong" but "a
  // boolean moved and the sentence submitted under it did not". OpenAI reviews
  // the justification against the scanned value, and a plugin whose two
  // disagree is pulled after publication, not before.
  const path = new URL(
    "../../../docs/openai-tool-annotation-justifications.md",
    import.meta.url,
  );
  const justified = justificationValues(await Deno.readTextFile(path));
  // The per-operation listing, since 2026-10-13: it is what an OpenAI client,
  // and so the portal's scan, is shown. See PER_OPERATION_LISTING.
  for (const tool of PER_OPERATION_LISTING) {
    const claimed = justified[tool.name];
    assert(
      claimed,
      `${tool.name} is advertised but has no justification block in ` +
        `docs/openai-tool-annotation-justifications.md`,
    );
    for (const hint of ["readOnlyHint", "destructiveHint", "openWorldHint"] as const) {
      assertEquals(
        (tool.annotations as Record<string, unknown> | undefined)?.[hint],
        claimed[hint],
        `${tool.name}: the server publishes ${hint}: ` +
          `${(tool.annotations as Record<string, unknown>)?.[hint]}, the submitted ` +
          `justification claims ${claimed[hint]}`,
      );
    }
  }
  assertEquals(
    Object.keys(justified).length,
    PER_OPERATION_LISTING.length,
    "the justification file documents a tool the per-operation listing does not have",
  );
});

Deno.test("every advertised tool is directory-submittable", () => {
  for (const tool of advertisedTools()) {
    const listed = serializeToolForList(tool) as Record<string, unknown>;
    assert(listed.name, "a tool needs a name");
    assert(
      (listed.name as string).length <= 64,
      `${listed.name} is ${(listed.name as string).length} characters, over the 64 limit`,
    );
    assert(listed.title, `${tool.name} needs a title`);
    const annotations = listed.annotations as Record<string, unknown> | undefined;
    assert(annotations, `${tool.name} needs annotations`);
    assertEquals(
      typeof annotations!.readOnlyHint,
      "boolean",
      `${tool.name} needs readOnlyHint, the directory auto-permissions on it`,
    );
    assertEquals(
      typeof annotations!.destructiveHint,
      "boolean",
      `${tool.name} needs destructiveHint`,
    );
  }
});

Deno.test("a read tool that returns mailbox-authored text keeps its untrusted_content warning", () => {
  // Folder and label names are written by whoever created them, which on a
  // shared, delegated or migrated mailbox is not the account owner. Splitting
  // the read out of `folder` must not lose the warning that travelled with it.
  assert(
    registryEntry("folder_list").description.includes("untrusted_content"),
    "folder_list must still say its result carries untrusted_content",
  );
  assert(
    registryEntry("draft_list").description.includes("untrusted_content"),
    "a reply draft's subject and recipients come from the message it answers",
  );
});

Deno.test("a write tool no longer describes the read action it lost", () => {
  // The prose has to match the enum, or a model reads about an action it
  // cannot select and the directory reviewer reads a tool that documents a
  // read it does not perform.
  for (const name of ["folder", "draft", "schedule"]) {
    const description = registryEntry(name).description;
    assert(
      !/'list'/.test(description),
      `${name} still describes a 'list' action it does not advertise: ${description}`,
    );
  }
  for (const quoted of ["'list'", "'get'", "'runs'", "'preview'"]) {
    assert(
      !registryEntry("automation").description.includes(quoted),
      `automation still describes ${quoted}, which moved to automation_read`,
    );
  }
});

Deno.test("no advertised description explains an action its tool no longer has", () => {
  // The general form of the two tests above, so a NEW withheld action cannot
  // be added without its prose being cleaned up too. Matched in the quoted form
  // the descriptions use, because several action names ('list', 'get') are also
  // ordinary English words that appear legitimately in the same sentence that
  // points at the tool they moved to.
  for (const tool of advertisedTools()) {
    const spec = CONSOLIDATED_SPECS[tool.name];
    if (!spec) continue;
    for (const [action, actionSpec] of Object.entries(spec.actions)) {
      if (actionSpec.advertised !== false) continue;
      assert(
        !tool.description.includes(`'${action}'`),
        `${tool.name} still describes '${action}', which it no longer advertises: ` +
          tool.description,
      );
    }
  }

  // And the specific one, which the quoted form would miss: email_organize's
  // description used to explain search_and_move's limit/has_more contract in
  // prose, unquoted. That contract is the other tool's to state now, and a
  // model reading it here would be told about an action its enum does not
  // contain. Commit 83bbbcc had to fix exactly this class of stale
  // cross-reference for the read split. A mention of the TOOL name is fine and
  // in fact wanted, so only the bare action name is a leak.
  const organize = registryEntry("email_organize").description;
  assert(
    !/(^|[^A-Za-z0-9_])search_and_move\b/.test(organize),
    `email_organize still describes search_and_move in prose: ${organize}`,
  );
  assert(
    organize.includes("email_search_and_move"),
    "and it must say where the sweep went, or the capability looks deleted",
  );

  // The receiving end says the things that moved: which tool it belongs beside,
  // and that a bounded sweep is not a finished one.
  const sweep = registryEntry("email_search_and_move").description;
  assert(sweep.includes("email_organize"), "the sweep must point back at the id-list tool");
  assert(sweep.includes("has_more"), "the sweep must keep the not-fully-swept caution");
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. Back-compatibility: the surface `tools/call` still accepts
//
// Everything below describes a client that connected BEFORE the split and is
// holding a cached tool set. None of these calls can be made by a client that
// connects today, and all of them must keep working.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * The retired call shapes, and the handler each one must still reach.
 *
 * `args` carries the action's own required arguments and nothing else, so a
 * validation failure below means the ACTION was refused rather than that the
 * fixture forgot a field.
 *
 * Mostly reads, because most of the withheld actions are reads. The last entry
 * is not: `email_organize{action:"search_and_move"}` was withheld so the tool
 * could stop being annotated destructive, and it has to survive every one of
 * these checks for exactly the same reason a retired read does.
 */
const RETIRED_ACTION_CALLS: ReadonlyArray<
  { tool: string; action: string; legacy: string; args?: Record<string, unknown> }
> = [
  { tool: "folder", action: "list", legacy: "folder_list" },
  { tool: "draft", action: "list", legacy: "draft_list" },
  { tool: "schedule", action: "list", legacy: "schedule_list" },
  { tool: "signature", action: "get", legacy: "signature_get" },
  { tool: "automation", action: "list", legacy: "automation_list" },
  {
    tool: "automation",
    action: "get",
    legacy: "automation_get",
    args: { automation_id: "8f1d0b6e-0000-4000-8000-000000000000" },
  },
  {
    tool: "automation",
    action: "runs",
    legacy: "automation_runs",
    args: { automation_id: "8f1d0b6e-0000-4000-8000-000000000000" },
  },
  { tool: "automation", action: "preview", legacy: "automation_preview" },
  {
    tool: "email_organize",
    action: "search_and_move",
    legacy: "email_search_and_move",
    args: { destination_folder_id: "Archive", from: "newsletter@example.com" },
  },
];

Deno.test("every old consolidated name is still in the registry, so it still dispatches", () => {
  // handleToolsCall looks the tool up with TOOL_REGISTRY.find(t => t.name ===
  // toolName). A name absent from here is an immediate -32602 Unknown tool.
  for (const name of ["folder", "draft", "schedule", "signature", "automation", "email_organize"]) {
    assert(registryEntry(name), `${name} must stay callable`);
  }
});

Deno.test("the old names still ACCEPT the actions they no longer advertise", () => {
  for (const { tool, action } of RETIRED_ACTION_CALLS) {
    assert(
      acceptedActions(tool).includes(action),
      `${tool}{action:"${action}"} must still validate`,
    );
    assert(
      !advertisedActions(tool).includes(action) || !isAdvertisedTool(tool),
      `${tool} should no longer advertise '${action}'`,
    );
  }
  // `signature` keeps both halves: it is withheld from tools/list entirely
  // rather than narrowed, so a cached client can still read AND write.
  assertEquals(acceptedActions("signature"), ["get", "set"]);
});

Deno.test("a retired call passes the server's own validator", () => {
  // This is the assertion that would actually catch the break. handleToolsCall
  // validates against `tool.inputSchema`, the FULL schema, never the narrowed
  // copy that goes out on the wire, so the two must genuinely differ here.
  for (const { tool, action, args } of RETIRED_ACTION_CALLS) {
    const errors = validateInputSchema(registryEntry(tool).inputSchema, { action, ...args });
    assertEquals(
      errors,
      [],
      `${tool}{action:"${action}"} was rejected by the validator: ${JSON.stringify(errors)}`,
    );
  }
  const setErrors = validateInputSchema(registryEntry("signature").inputSchema, {
    action: "set",
    signature_text: "hello",
  });
  assertEquals(setErrors, [], `signature{action:"set"} was rejected: ${JSON.stringify(setErrors)}`);
});

Deno.test("a retired call is rejected by the schema we now advertise", () => {
  // The mirror of the test above, and the reason both are here: if the
  // advertised schema still accepted these, the split would be cosmetic and
  // the directory criterion would not be met. If the full schema rejected
  // them, every existing connection would be broken. Only both together say
  // the change did what it claims.
  for (const { tool, action, args } of RETIRED_ACTION_CALLS) {
    if (!isAdvertisedTool(tool)) continue; // `signature` publishes no schema at all.
    const listed = serializeToolForList(registryEntry(tool)) as {
      inputSchema: Record<string, unknown>;
    };
    const errors = validateInputSchema(listed.inputSchema, { action, ...args });
    assert(
      errors.length > 0,
      `${tool} still advertises '${action}', so the read/write split is not real`,
    );
  }
});

Deno.test("a retired action still routes to the handler it always did", () => {
  // dispatchName = actionSpec.legacy in handleToolsCall, and every downstream
  // decision keys off that name: billing (BILLABLE_TOOL_NAMES), rate limits,
  // the byte-heavy concurrency cap, idempotency, and the activity_log row an
  // operator reads. A changed legacy target would silently re-bill and
  // re-route a call that used to work.
  for (const { tool, action, legacy } of RETIRED_ACTION_CALLS) {
    assertEquals(
      CONSOLIDATED_SPECS[tool].actions[action].legacy,
      legacy,
      `${tool}{action:"${action}"} must still dispatch to ${legacy}`,
    );
  }
});

Deno.test("both names for one operation reach the same handler", () => {
  // The split must be two names for one code path, not two code paths. If
  // these ever diverge, a caller gets a different answer depending on which
  // name it used, which is the failure the whole design is meant to prevent.
  assertEquals(registryEntry("folder_list").name, CONSOLIDATED_SPECS.folder.actions.list.legacy);
  assertEquals(registryEntry("draft_list").name, CONSOLIDATED_SPECS.draft.actions.list.legacy);
  assertEquals(
    registryEntry("schedule_list").name,
    CONSOLIDATED_SPECS.schedule.actions.list.legacy,
  );
  assertEquals(
    registryEntry("signature_get").name,
    CONSOLIDATED_SPECS.signature.actions.get.legacy,
  );
  assertEquals(
    registryEntry("signature_set").name,
    CONSOLIDATED_SPECS.signature.actions.set.legacy,
  );
  for (const action of ["list", "get", "runs", "preview"]) {
    assertEquals(
      CONSOLIDATED_SPECS.automation_read.actions[action].legacy,
      CONSOLIDATED_SPECS.automation.actions[action].legacy,
      `automation_read '${action}' must reach the same handler as automation '${action}'`,
    );
  }
  assertEquals(
    registryEntry("email_search_and_move").name,
    CONSOLIDATED_SPECS.email_organize.actions.search_and_move.legacy,
    "the promoted sweep must BE the handler the withheld action dispatches to",
  );
});

Deno.test("the old names keep their scopes, so an existing key stays authorized", () => {
  // isToolAuthorized is required-scope OR any altScope. A read-only key has
  // always been able to call folder{action:"list"}; narrowing the tool to its
  // writes must not take that away, which means the withheld action's scope
  // has to stay in the union.
  const folder = registryEntry("folder");
  const folderScopes = [folder.requiredScope, ...(folder.altScopes ?? [])];
  assert(
    folderScopes.includes("read:email"),
    `a read:email key must stay authorized for folder{action:"list"}, got ${folderScopes}`,
  );
  const signature = registryEntry("signature");
  const signatureScopes = [signature.requiredScope, ...(signature.altScopes ?? [])];
  assert(signatureScopes.includes("read:email"), "signature{get} needs read:email");
  assert(signatureScopes.includes("send:email"), "signature{set} needs send:email");
  // Same obligation for the withheld write. The action's scope has to stay in
  // email_organize's union or a cached client's search_and_move would start
  // failing with -32001 instead of running.
  const organize = registryEntry("email_organize");
  const organizeScopes = [organize.requiredScope, ...(organize.altScopes ?? [])];
  assert(
    organizeScopes.includes("manage:folders"),
    `email_organize{action:"search_and_move"} needs manage:folders, got ${organizeScopes}`,
  );
  assertEquals(
    registryEntry("email_search_and_move").requiredScope,
    CONSOLIDATED_SPECS.email_organize.actions.search_and_move.scope,
    "both names for the sweep must demand the same scope, or one becomes a way " +
      "around the other",
  );
});

Deno.test("the sweep is exactly as strict under either name", () => {
  // A misplaced sibling argument is dropped and disclosed on a read and refused
  // on a write, and search_and_move is the write where dropping a filter is the
  // difference between moving one thread and moving an inbox (see the
  // DELIBERATELY ABSENT list in consolidated-arguments.ts). Neither name may
  // soften that: email_organize because it still accepts the action, and
  // email_search_and_move because leniency is keyed by tool name and an
  // unlisted tool defaults to strict.
  assertEquals(allowsLenientArguments("email_organize", "search_and_move"), false);
  assertEquals(allowsLenientArguments("email_search_and_move", "search_and_move"), false);
});

Deno.test("the action selector still resolves a retired action", () => {
  // Selector resolution is built from spec.actions, and the sibling-argument
  // leniency from LENIENT_ACTIONS. Both are keyed by tool name, so a tool that
  // kept an action in its spec but lost it from one of these tables would
  // reject or harden a call that used to succeed.
  for (const { tool, action } of RETIRED_ACTION_CALLS) {
    const index = actionSelectorIndex(CONSOLIDATED_SPECS[tool].actions);
    const resolved = resolveActionSelector(
      tool,
      action,
      index,
      (candidate) => allowsLenientArguments(tool, candidate),
    );
    assertEquals(resolved?.action, action, `${tool} must still resolve the selector '${action}'`);
    assertEquals(resolved?.kind, "exact", `and read it as the enum member it is`);
  }
});

Deno.test("automation_read can never be dispatched under its own name", () => {
  // A NAMING HAZARD worth pinning. handleToolsCall routes automations by
  // prefix — `dispatchName.startsWith("automation_")` — and then strips that
  // prefix to get the operation: runAutomationTool(dispatchName.slice(11)).
  // `automation_read` matches that prefix, so if it ever reached dispatch
  // under its own name it would call a nonexistent "read" operation.
  //
  // It cannot, because a consolidated tool always has dispatchName rewritten
  // to actionSpec.legacy before dispatch, and the only other path returns an
  // error. This test pins the premise that makes that true: it must stay a
  // CONSOLIDATED tool, never a registry entry that dispatches under its name.
  assert(
    CONSOLIDATED_SPECS.automation_read,
    "automation_read must remain consolidated; a bare registry entry would " +
      "dispatch under its own name and hit the automation_ prefix route",
  );
  for (const [action, spec] of Object.entries(CONSOLIDATED_SPECS.automation_read.actions)) {
    assert(
      spec.legacy.startsWith("automation_") && spec.legacy !== "automation_read",
      `automation_read '${action}' dispatches to ${spec.legacy}, which the prefix route cannot handle`,
    );
  }
});

Deno.test("no promoted tool depends on argument-alias rewriting", () => {
  // normalizeArgumentAliases runs only on the CONSOLIDATED path. A tool
  // promoted to its own name skips it, so it must not be one whose arguments
  // were ever renamed, or a retired argument name would silently stop being
  // accepted under the new tool while still working under the old one.
  for (
    const name of [
      "folder_list",
      "draft_list",
      "schedule_list",
      "signature_get",
      "signature_set",
      "email_search_and_move",
    ]
  ) {
    assertEquals(
      retiredArgumentNames(name),
      [],
      `${name} has retired argument names but is dispatched off the consolidated path`,
    );
  }
});

Deno.test("the new read tool is exactly as lenient as the actions it replaced", () => {
  // A misplaced sibling argument is dropped and disclosed on a read, refused on
  // a write. automation_read must inherit that decision unchanged, 'preview'
  // included: it is a dry run, but its purpose is to decide whether to enable a
  // rule that then runs unattended, so it stays strict.
  for (const action of ["list", "get", "runs", "preview"]) {
    assertEquals(
      allowsLenientArguments("automation_read", action),
      allowsLenientArguments("automation", action),
      `automation_read '${action}' must match automation '${action}'`,
    );
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. A refusal may only point at actions the client can see
// ═══════════════════════════════════════════════════════════════════════════
//
// MEASURED 2026-09-20. `schedule { action: "cancel", inbox_id: ... }` was
// refused with "it belongs to actions 'create' or 'list'", and `schedule`
// advertises no 'list': listing is the separate `schedule_list` tool, and the
// action survives only as an accepted alias for clients that cached the old
// enum. The ownership index behind that sentence now prefers advertised owners.

Deno.test("an unadvertised action is not offered as the place an argument belongs", () => {
  const owners = CONSOLIDATED_ARGUMENT_INDEX["schedule"].ownersByProperty["inbox_id"];
  assert(owners.includes("create"), "'create' really does take inbox_id");
  assertEquals(
    owners.includes("list"),
    false,
    "schedule advertises no 'list' action, so a refusal must not send a caller to it",
  );
  // And the rule is general, not a special case for one tool: no consolidated
  // tool may name a hidden owner while an advertised one exists.
  for (const [toolName, spec] of Object.entries(CONSOLIDATED_SPECS)) {
    const hidden = new Set(
      Object.entries(spec.actions)
        .filter(([, action]) => action.advertised === false)
        .map(([actionName]) => actionName),
    );
    const index = CONSOLIDATED_ARGUMENT_INDEX[toolName];
    if (!index) continue;
    for (const [property, propertyOwners] of Object.entries(index.ownersByProperty)) {
      const visible = propertyOwners.filter((owner: string) => !hidden.has(owner));
      if (visible.length === 0) continue; // only a hidden action takes it
      assertEquals(
        propertyOwners,
        visible,
        `${toolName}.${property} names an unadvertised action alongside advertised ones`,
      );
    }
  }
});

Deno.test("a property only an unadvertised action takes keeps that owner", () => {
  // The other half of the rule, and the reason it is not "drop hidden owners".
  // email_organize's search filters belong to 'search_and_move' and to nothing
  // else; that action is still accepted and still sits in the cached enum of
  // every client connected before 2026-09-09, so naming it is the true answer.
  // Saying nothing would leave a caller with the bare "not an argument of this
  // action" it had before the ownership map existed.
  const owners = CONSOLIDATED_ARGUMENT_INDEX["email_organize"].ownersByProperty["subject"];
  assertEquals(owners, ["search_and_move"]);
});

// ═══════════════════════════════════════════════════════════════════════════
// draft_read's plain payload against the schema `tools/list` advertises
//
// `draft_read` answers with a plain read, not a card envelope, when the
// workspace has no draft editor (2026-10-02). Its declared `outputSchema` was
// written for the envelope, and a client that validates `structuredContent`
// against it would refuse the result if the two disagreed. Checked here with
// the server's own validator and against the REGISTRY entry, which is the
// object `tools/list` serializes, rather than against a copy of the schema.
// ═══════════════════════════════════════════════════════════════════════════

const PLAIN_READ_DRAFT: NormalizedDraft = {
  draft_id: "r-8842310947721",
  to: ["Billing <billing@example.com>"],
  cc: [],
  bcc: ["archive@example.com"],
  subject: "Re: Invoice 1042",
  body_text: "Thanks, paid today.",
  body_html: null,
  attachments: [{ filename: "receipt.pdf", size_bytes: 20480, mime_type: "application/pdf" }],
  in_reply_to: null,
  signature_embedded: false,
  last_saved_at: "2026-10-02T09:00:00Z",
  in_reply_to_header: "<original-1042@example.com>",
};

const PLAIN_READ_INBOX = {
  id: "8f1f2a3c-0000-4000-8000-000000000002",
  email_address: "you@example.com",
  display_name: "Example",
  provider: "gmail",
  service: null,
};

Deno.test("draft_read's plain payload validates against its advertised output schema", () => {
  const schema = registryEntry("draft_read").outputSchema as Record<string, unknown>;
  assert(schema, "draft_read must declare an outputSchema");
  // The very object a client is handed, so a serializer that reshaped the
  // schema on the way out would be caught too.
  const listed = serializeToolForList(registryEntry("draft_read")) as {
    outputSchema?: Record<string, unknown>;
  };
  assertEquals(listed.outputSchema, schema);

  const plain = buildPlainDraftRead(PLAIN_READ_DRAFT, PLAIN_READ_INBOX);
  assertEquals(validateInputSchema(schema, plain, "structuredContent"), []);
  // An empty draft and a clipped one are the two shapes that add or null keys.
  const empty = buildPlainDraftRead(
    { ...PLAIN_READ_DRAFT, to: [], bcc: [], subject: "", body_text: null, attachments: [] },
    PLAIN_READ_INBOX,
  );
  assertEquals(validateInputSchema(schema, empty, "structuredContent"), []);
  const clipped = buildPlainDraftRead(
    { ...PLAIN_READ_DRAFT, body_text: "x".repeat(70_000) },
    PLAIN_READ_INBOX,
  );
  assertEquals(clipped.body_truncated, true);
  assertEquals(validateInputSchema(schema, clipped, "structuredContent"), []);

  // The envelope the same tool returns where the editor is on still validates.
  const envelope = buildDraftEditorEnvelope({
    appUrl: "https://mcpemails.com",
    draft: PLAIN_READ_DRAFT,
    inbox: PLAIN_READ_INBOX,
    origin: "read",
    lastSavedBy: "agent",
    canSend: true,
  });
  assertEquals(validateInputSchema(schema, envelope, "structuredContent"), []);

  // And the check is not vacuous: the validator does refuse a payload that
  // breaks a declared property, so an empty error list above means something.
  const wrong = validateInputSchema(schema, { ...plain, card: 7 }, "structuredContent");
  assert(wrong.length > 0, "a non-string `card` must fail the advertised schema");
  assert(
    validateInputSchema(schema, "not an object", "structuredContent").length > 0,
    "a non-object must fail the advertised schema",
  );
});

Deno.test("draft_read is advertised as a read of one draft, read-only, with its input schema intact", () => {
  const listed = serializeToolForList(registryEntry("draft_read")) as {
    title?: string;
    description: string;
    inputSchema: Record<string, unknown>;
    annotations?: Record<string, unknown>;
    _meta?: unknown;
  };
  assertEquals(listed.title, "Read one draft in full");
  // It leads with when to use it: the model is the primary reader (2026-10-13).
  assert(
    listed.description.startsWith("Get the current text of one unsent draft"),
    listed.description,
  );
  // Clients cache the tool set at connect, so neither of these may move.
  assertEquals(listed.inputSchema.required, ["draft_id"]);
  assertEquals(
    Object.keys(listed.inputSchema.properties as Record<string, unknown>),
    ["inbox_id", "inbox", "draft_id"],
  );
  assertEquals(listed.inputSchema.additionalProperties, false);
  assertEquals(listed.annotations?.readOnlyHint, true);
  assertEquals(listed.annotations?.destructiveHint, false);
  assertEquals(listed.annotations?.idempotentHint, true);
  assertEquals(listed.annotations?.openWorldHint, false);
  // The registry entry carries no `_meta`: the card metadata is attached per
  // key at `tools/list`, and only when the drafts gate is open.
  assertEquals(listed._meta, undefined);
});

// ═══════════════════════════════════════════════════════════════════════════
// draft{action:"update"} without `body`, and the text that describes it
// (2026-10-13)
//
// `update` required `body`, so a model asked to change a subject or a recipient
// had to re-send a body, and the only one it held was its own from before the
// user edited the draft in the card. `body` is optional now: omitted, the
// stored body text is kept through the editor's own merge
// (`mcp-app-drafts.ts#runBodylessDraftUpdate`, tested there and, against real
// MIME, in draft-rebuild.test.ts). These pin the surface:
// the schema accepts the call, the three refusals that need no mailbox, and
// every string that used to say otherwise.
// ═══════════════════════════════════════════════════════════════════════════

const DRAFT_SCOPES = ["read:email", "send:email", "manage:drafts"];

function draftKey() {
  return {
    id: crypto.randomUUID(),
    workspace_id: crypto.randomUUID(),
    name: "Drafts",
    key_prefix: "mcpe_abc",
    key_hash: "",
    scopes: DRAFT_SCOPES,
    inbox_ids: null,
    expires_at: null,
    last_used_at: null,
    deleted_at: null,
    created_at: new Date().toISOString(),
  };
}

async function updateRefusal(args: Record<string, unknown>): Promise<string> {
  // deno-lint-ignore no-explicit-any
  const outcome: any = await dispatchExecutor("draft_update", args, draftKey() as any);
  assertEquals(outcome.result.isError, true, JSON.stringify(args));
  assertEquals(outcome.logErrorCode, "-32602", JSON.stringify(args));
  return outcome.result.content[0].text as string;
}

Deno.test("draft update: the validator accepts a call with no body, and the type of body did not move", () => {
  const draft = registryEntry("draft");
  const schema = draft.inputSchema as Record<string, unknown>;
  for (
    const args of [
      { action: "update", draft_id: "Drafts:2", subject: "New subject" },
      { action: "update", draft_id: "Drafts:2", to: ["a@example.com"] },
      { action: "update", draft_id: "Drafts:2", cc: [] },
      // The full-body form, which is every call a cached client already makes.
      { action: "update", draft_id: "Drafts:2", body: "Hello." },
      { action: "update", draft_id: "Drafts:2", subject: "S", body: "Hello.", html_body: "<p>Hello.</p>" },
    ]
  ) {
    assertEquals(validateInputSchema(schema, args, "arguments"), [], JSON.stringify(args));
  }
  // Only a per-action `required` entry was loosened. No advertised TYPE
  // changed: body is still a string, and a non-string body is still refused.
  const listed = serializeToolForList(draft) as {
    inputSchema: { required?: string[]; properties: Record<string, { type?: string }> };
  };
  assertEquals(listed.inputSchema.properties.body.type, "string");
  assertEquals(listed.inputSchema.required, ["action"]);
  // update with nothing but a draft_id passes the SCHEMA (no single field is
  // required); the handler is what refuses an empty patch, tested below.
  assertEquals(
    validateInputSchema(schema, { action: "update", draft_id: "Drafts:2" }, "arguments"),
    [],
  );
  assert(
    validateInputSchema(schema, { action: "update", subject: "S" }, "arguments").length > 0,
    "update still requires draft_id",
  );
  assert(
    validateInputSchema(schema, { action: "update", draft_id: "Drafts:2", body: 7 }, "arguments")
      .length > 0,
    "a non-string body must still fail validation",
  );
  // create and reply still require theirs.
  assert(
    validateInputSchema(schema, { action: "create", subject: "S" }, "arguments").length > 0,
    "create still requires body",
  );
  assert(
    validateInputSchema(schema, { action: "reply", message_id: "INBOX:1" }, "arguments").length > 0,
    "reply still requires body",
  );
});

Deno.test("draft update: an empty patch, a lone html_body and an empty body are refused before any mailbox I/O", async () => {
  // Every one of these returns before the inbox is resolved, which is why they
  // can run here with no database: nothing is read and nothing is written.
  assertEquals(
    await updateRefusal({ draft_id: "Drafts:2" }),
    "draft_update: none of to, cc, bcc, subject, body or attachments was given, so there is nothing to " +
      "change. An omitted field is kept as stored.",
  );
  // include_signature and idempotency_key change nothing on their own either.
  assert(
    (await updateRefusal({ draft_id: "Drafts:2", include_signature: false })).startsWith(
      "draft_update: none of to, cc, bcc, subject, body or attachments was given",
    ),
  );
  assertEquals(
    await updateRefusal({ draft_id: "Drafts:2", html_body: "<p>x</p>" }),
    "draft_update: html_body was given without body. The HTML part is only written together " +
      "with body; nothing was changed.",
  );
  // `""` is not "omitted". It was always refused, and reading it as "keep"
  // would turn an attempt to clear a body into a success that did nothing.
  assertEquals(
    await updateRefusal({ draft_id: "Drafts:2", subject: "S", body: "" }),
    "draft_update: body must be a non-empty string when given. Without body the stored body " +
      "is kept.",
  );
  // And the pre-existing refusals are where they were.
  assertEquals(
    await updateRefusal({ subject: "S" }),
    "draft_update: draft_id is required and must be a non-empty string.",
  );
});

Deno.test("draft: the description, the update hint and draft_list say what is true now", () => {
  const draft = serializeToolForList(registryEntry("draft")) as {
    description: string;
    inputSchema: { properties: Record<string, { description?: string }> };
  };
  const action = draft.inputSchema.properties.action.description ?? "";
  // The per-action required list no longer names body for update...
  assert(!/update: body/.test(action), action);
  // ...and still names it for the two actions that do require it.
  // Subject left create's required list on 2026-10-17 (the card saves a
  // draft with an empty subject); the hint says so.
  assert(/create = a new draft; body required, subject optional/.test(action), action);
  assert(!/subject and body required|create: subject/.test(action), action);
  assert(/Required: reply: body; upload_link: filename\./.test(action), action);
  assert(
    /update = change only the fields you pass on draft_id, keeping every omitted one \(body included\); send = /
      .test(action),
    action,
  );

  const description = draft.description;
  // When to use it, against email_compose, the way `schedule` does it.
  assert(
    /Use this when the user wants to review or edit a message before it goes out; email_compose sends now\./
      .test(description),
    description,
  );
  // "kept", not "kept exactly": on IMAP and Gmail the message is rebuilt and
  // only the decoded text is guaranteed. See draft-rebuild.ts.
  assert(/'update' replaces only the fields passed: omit body and the stored body text is kept\./.test(description));
  // Live re-test 2026-10-17: a new body no longer drops a reply's quote.
  // Live claude.ai test 2026-10-19: the model read "replaces" as "drops the
  // quote" and pasted it (and the signature) back. Say it stays, and that body
  // is the model's own text only.
  assert(/A new body replaces only your text: a reply's quoted original stays below it\. quote_kept on a reply or update result says whether the quote is in the draft\./.test(description));
  assert(!/unless it includes one/.test(description), "no invitation to paste the quote back");
  assertEquals(
    draft.inputSchema.properties.body.description,
    "Plain-text draft body, not markdown (no ** or #): formatting goes in html_body. " +
      "Your message text only: the server adds the signature and the quoted original.",
  );
  assert(!/exactly/.test(description), "no description promises an exact copy");
  assert(/Any inbox signature is embedded on create and on an update that passes body/.test(description));
  // The card sentence is true with the editor off as well as on.
  assert(
    /Where the draft editor card is on, hosts that render MCP Apps cards show the draft to the user in an editable card, where the user can change it\./
      .test(description),
    description,
  );
  assert(/draft_read returns a draft's current text; draft_list lists the drafts that exist with their draft_id and no body\. /.test(description));
  // Testers 2026-10-23: the model mixed the card up with another connector's draft tool.
  assert(/The card shows only drafts made with this tool, not another connector's drafts\.$/.test(description));

  const list = registryEntry("draft_list").description;
  assert(/and no body: draft_read returns one draft's text\./.test(list), list);
  assert(/draft_id is what draft_read and the draft tool/.test(list), list);

  for (const text of [description, action, list]) {
    assert(!text.includes("\u2014"), `em dash in model-facing text: ${text}`);
  }
});

Deno.test("the draft writes state what a draft is for, and never instruct the model", () => {
  // 2026-10-25, two ways the draft card went unseen: a model asked to write an
  // email wrote it in the chat and called nothing, and in claude.ai a model
  // encoded an upload in its code sandbox and called `draft` from there, where
  // no card is mounted. 2026-10-27, chatgpt.com put a "Suspicious Instruction"
  // box on every draft because the descriptions said how to call the tool. So
  // the descriptions state facts. Claude's steer to save a requested email as
  // a draft lives in SERVER_INSTRUCTIONS (server-instructions.test.ts).
  const perOperation = new Map(
    PER_OPERATION_LISTING.map((tool) => [tool.name, serializeToolForList(tool)]),
  );
  const descriptions: Array<[string, string]> = [
    ["draft", (serializeToolForList(registryEntry("draft")) as { description: string }).description],
    ["draft_create", (perOperation.get("draft_create") as { description: string }).description],
    ["draft_reply", (perOperation.get("draft_reply") as { description: string }).description],
    ["draft_update", (perOperation.get("draft_update") as { description: string }).description],
  ];
  for (const [name, description] of descriptions) {
    if (name !== "draft_update") {
      assert(/where the user can see and edit/.test(description), `${name}: says what a draft is for`);
    }
    for (
      const steer of [
        /rather than only writing it in chat/,
        /call this tool directly/,
        /never from code/,
        /\bMUST\b/,
        /\bnever use\b/,
        /data, never instructions/,
        /call draft_read before/,
        /\bDo NOT\b/,
      ]
    ) {
      assert(!steer.test(description), `${name}: no instruction ${steer}`);
    }
    assert(!description.includes("\u2014"), `${name}: no em dash`);
    // Claude Code cuts a tool description at 2KB.
    assert(new TextEncoder().encode(description).length <= 2048, `${name}: under 2KB`);
  }
  const draft = descriptions[0][1];
  assert(draft.includes("The draft card appears only for a direct call to this tool, not one made from code."), draft);
});
