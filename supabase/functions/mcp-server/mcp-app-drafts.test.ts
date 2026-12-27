// ---------------------------------------------------------------------------
// The draft-editor domain: the §8 envelope, the merge rule, and the four save
// rules.
//
// These target `mcp-app-drafts.ts` rather than `index.ts` for the usual reason:
// `index.ts` calls `Deno.serve` and builds a service-role Supabase client at
// module load, so a test cannot import it. Every dependency the module needs is
// injected, so the guards below run against fakes and no mailbox.
//
// WHAT IS WORTH PINNING HERE, and why each one is:
//
//   * the merge is a SUPERSET with DISJOINT keys — a collision would silently
//     drop one side, and §2a's equivalent test is what caught that risk the
//     first time;
//   * `content` is byte-identical to `jsonOk(payload)` — contract §8 promises
//     `content` is unchanged on every path, and the body must never reach it;
//   * a save on a draft with attachments REFUSES — the failure it prevents is
//     silent: the user sees a successful save and the file is gone from a
//     message they have not sent yet;
//   * a `body_text` save REGENERATES the HTML part — the 2026-09-09
//     `approval_update` bug, where the recipient read the sentence the reviewer
//     had replaced;
//   * omitted fields are KEPT — the whole reason this tool exists rather than
//     `draft{action:"update"}`, which requires `body`.
//
// Run: cd supabase/functions/mcp-server &&
//      DENO_NO_PACKAGE_JSON=1 deno test --allow-env --allow-read mcp-app-drafts.test.ts
// ---------------------------------------------------------------------------

import { ImapConnectionLimitError } from "./imap-client.ts";
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  applyDraftPatch,
  describeParts,
  runBodylessDraftUpdate,
  DEFERRED_BODY_SCHEMA_VERSION,
  DRAFT_BODY_META_KEY,
  DRAFT_CARD_NOTICE,
  DRAFT_CARD_UNLISTED_NOTICE,
  DRAFT_NO_CARD_NOTICE,
  DRAFT_NO_UI_NOTICE,
  draftCardHostDeclaredAbsent,
  draftCardHostNeverDeclared,
  draftIsThreaded,
  buildDraftEditorEnvelope,
  buildPlainDraftRead,
  clipDraftBody,
  DRAFT_EDITOR_TOOL_DEFINITIONS,
  DRAFT_EDITOR_TOOL_NAMES,
  type DraftEditorCaller,
  type DraftEditorDeps,
  type DraftEditorProviderInbox,
  draftCardToolResult,
  draftIdIsStable,
  draftProviderBlock,
  draftReceiptEnvelope,
  isDraftEditorToolName,
  normalizeLineEndings,
  type NormalizedDraft,
  type ProviderDraft,
  type ProviderDraftParams,
  readStoredDraft,
  runDraftEditorSave,
  runDraftEditorTool,
  runDraftRead,
  runDraftEditorHide,
} from "./mcp-app-drafts.ts";

const APP_URL = "https://mcpemails.com";

const IMAP_INBOX: DraftEditorProviderInbox = {
  id: "8f1f2a3c-0000-4000-8000-000000000001",
  email_address: "you@example.com",
  display_name: "Asgeir",
  provider: "imap",
  service: null,
  signature_enabled: true,
  signature_text: "--\nAsgeir, MCPEmails",
};

const GMAIL_INBOX: DraftEditorProviderInbox = {
  ...IMAP_INBOX,
  id: "8f1f2a3c-0000-4000-8000-000000000002",
  provider: "gmail",
  signature_enabled: false,
  signature_text: null,
};

const OUTLOOK_INBOX: DraftEditorProviderInbox = {
  ...GMAIL_INBOX,
  id: "8f1f2a3c-0000-4000-8000-000000000003",
  provider: "outlook",
};

function caller(overrides: Partial<DraftEditorCaller> = {}): DraftEditorCaller {
  return {
    id: "key-1",
    workspace_id: "ws-1",
    scopes: ["manage:drafts", "read:email", "send:email"],
    inbox_ids: null,
    user_id: "user-owner",
    ...overrides,
  };
}

function normalized(overrides: Partial<NormalizedDraft> = {}): NormalizedDraft {
  return {
    draft_id: "Drafts:2",
    to: ["a@x.com"],
    cc: [],
    bcc: [],
    subject: "Quarterly numbers",
    body_text: "Here they are.",
    body_html: null,
    attachments: [],
    in_reply_to: null,
    signature_embedded: false,
    last_saved_at: "2026-09-16T10:04:00Z",
    ...overrides,
  };
}

/** A deps bundle with every call recorded, so a "changes nothing" claim is testable. */
function fakeDeps(options: {
  inbox?: DraftEditorProviderInbox;
  stored?: ProviderDraft | null;
  /** `workspaces.draft_editor_enabled` — our rollout gate. */
  enabled?: boolean;
  /** `workspaces.draft_editor_hidden` — the workspace-wide opt-out. */
  workspaceHidden?: boolean;
  /** `inboxes.draft_editor_hidden` — the per-inbox opt-out. */
  inboxHidden?: boolean;
  /** The workspace role of the human the key belongs to. */
  role?: string | null;
  resolveFails?: boolean;
  throwOnRead?: boolean;
  /** The read throws this instead (e.g. an ImapConnectionLimitError). */
  readError?: Error;
  throwOnWrite?: string;
  throwOnHide?: string;
  /** mailbox-manage.ts refuses: a company mailbox, or someone else's personal one. */
  manageDenied?: "company" | "personal";
} = {}) {
  const writes: { draftId: string; params: ProviderDraftParams }[] = [];
  // Every provider read, so "refused before anything was fetched" is testable.
  const reads: string[] = [];
  const hides: { scope: string; workspaceId: string; inboxId: string; hidden: boolean }[] = [];
  // Every gate read is recorded, so "the un-hide path does not consult the flag
  // it is clearing" is a testable claim rather than a comment.
  const gateReads: string[] = [];
  const inbox = options.inbox ?? IMAP_INBOX;
  let nextId = 3;
  const deps: DraftEditorDeps = {
    appUrl: APP_URL,
    workspaceGate: () => {
      gateReads.push("workspace");
      return Promise.resolve({
        rolledOut: options.enabled !== false,
        hidden: options.workspaceHidden === true,
      });
    },
    inboxHidden: () => {
      gateReads.push("inbox");
      return Promise.resolve(options.inboxHidden === true);
    },
    workspaceRole: () => {
      gateReads.push("role");
      return Promise.resolve(options.role === undefined ? "owner" : options.role);
    },
    resolveInbox: () =>
      Promise.resolve(
        options.resolveFails
          ? { ok: false as const, reason: "not_found" }
          : { ok: true as const, inbox },
      ),
    getDraft: (_inbox, draftId) => {
      reads.push(draftId);
      if (options.readError) return Promise.reject(options.readError);
      if (options.throwOnRead) return Promise.reject(new Error("imap_auth_failed"));
      return Promise.resolve(
        options.stored === undefined
          ? {
            subject: "Quarterly numbers",
            to: ["a@x.com"],
            cc: [],
            bcc: [],
            bodyText: "Here they are.",
            bodyHtml: null,
            attachments: [],
          }
          : options.stored,
      );
    },
    updateDraft: (_inbox, draftId, params) => {
      if (options.throwOnWrite) return Promise.reject(new Error(options.throwOnWrite));
      writes.push({ draftId, params });
      // Mirrors IMAP: a save appends a new message, so the id changes.
      return Promise.resolve({ draft_id: `Drafts:${nextId++}` });
    },
    isValidEmailAddress: (address: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address),
    setDraftEditorHidden: (scope, ids, hidden) => {
      if (options.throwOnHide) return Promise.reject(new Error(options.throwOnHide));
      hides.push({ scope, workspaceId: ids.workspaceId, inboxId: ids.inboxId, hidden });
      return Promise.resolve();
    },
    mailboxSettingsGate: () =>
      Promise.resolve(
        options.manageDenied
          ? { ok: false as const, personal: options.manageDenied === "personal" }
          : { ok: true as const },
      ),
    now: () => Date.parse("2026-09-16T10:04:00Z"),
  };
  return { deps, writes, reads, hides, gateReads };
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. The tool surface
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("the module defines the §8 tools plus the opt-out", () => {
  // draft_read and draft_editor_save are contract §8; draft_editor_hide is the
  // card's own "hide this" affordance, added 2026-09-16.
  assertEquals(
    [...DRAFT_EDITOR_TOOL_NAMES],
    ["draft_read", "draft_editor_save", "draft_editor_hide"],
  );
  assertEquals(
    DRAFT_EDITOR_TOOL_DEFINITIONS.map((t) => t.name),
    ["draft_read", "draft_editor_save", "draft_editor_hide"],
  );
  for (const name of DRAFT_EDITOR_TOOL_NAMES) assert(isDraftEditorToolName(name), name);
  // Not actions of the consolidated `draft` tool, and not reachable under any
  // name that looks like one. `draft{action:"read"}` must stay unresolvable:
  // these return a whole message body and belong beside approval_review.
  for (const name of ["draft", "draft_update", "draft:read", "read", "Draft_Read", ""]) {
    assert(!isDraftEditorToolName(name), `${name} must not dispatch here`);
  }
  assertEquals(runDraftEditorTool("draft_update", fakeDeps().deps, caller(), {}), null);
});

Deno.test("every tool requires manage:drafts and refuses unknown arguments", () => {
  // `draft_editor_hide` is on the same scope as the other two on purpose: it
  // changes how a draft is DISPLAYED, and that cannot sensibly be harder to do
  // than rewriting the draft's entire body, which manage:drafts already allows.
  const REQUIRED: Record<string, string[]> = {
    draft_read: ["draft_id"],
    draft_editor_save: ["draft_id"],
    draft_editor_hide: ["scope"],
  };
  for (const definition of DRAFT_EDITOR_TOOL_DEFINITIONS) {
    assertEquals(definition.requiredScope, "manage:drafts", definition.name);
    // No altScopes: an OR here would be a way in for a key that holds neither.
    assertEquals(definition.altScopes, undefined, definition.name);
    const schema = definition.inputSchema as Record<string, unknown>;
    assertEquals(schema.additionalProperties, false, definition.name);
    assertEquals(schema.required, REQUIRED[definition.name], definition.name);
  }
  // There is deliberately NO body_html argument: the editor is a plain-text
  // surface, and a card that could write arbitrary HTML into outgoing mail is a
  // strictly larger thing than this feature needs to be.
  const save = DRAFT_EDITOR_TOOL_DEFINITIONS[1].inputSchema as {
    properties: Record<string, unknown>;
  };
  assert(!("body_html" in save.properties), "body_html must not be accepted");
  assert(!("include_signature" in save.properties), "a signature is never applied here");
});

Deno.test("draft_read is annotated read-only and neither tool is open-world", () => {
  const [read, save] = DRAFT_EDITOR_TOOL_DEFINITIONS;
  assertEquals(read.annotations?.readOnlyHint, true);
  assertEquals(read.annotations?.destructiveHint, false);
  assertEquals(read.annotations?.openWorldHint, false);
  assertEquals(save.annotations?.readOnlyHint, false);
  // It overwrites an unsent draft, which draft{action:"update"} already does,
  // and it transmits nothing.
  assertEquals(save.annotations?.destructiveHint, false);
  assertEquals(save.annotations?.openWorldHint, false);
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. The envelope (contract §8)
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("the envelope carries exactly the §8 top-level keys", () => {
  const envelope = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized(),
    inbox: IMAP_INBOX,
    origin: "read",
    lastSavedBy: "agent",
    canSend: true,
  });
  assertEquals(
    Object.keys(envelope).sort(),
    ["actor", "card", "dashboard_url", "draft", "provider", "schema_version", "state"],
  );
  assertEquals(envelope.schema_version, "review-card-v1");
  assertEquals(envelope.card, "draft_editor");
  assertEquals(envelope.state, "editing");
  // Absolute, always. `ui/open-link` requires it and the card must hold no
  // origin of its own — it ships inside the edge function.
  assertEquals(envelope.dashboard_url, "https://mcpemails.com/dashboard");
  assertEquals(envelope.actor, { can_edit: true, reason: null });
});

Deno.test("the draft block carries every §8 field, bcc included", () => {
  const envelope = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized({ cc: ["c@x.com"], bcc: ["b@x.com"], signature_embedded: true }),
    inbox: IMAP_INBOX,
    origin: "save",
    lastSavedBy: "user",
    canSend: true,
  });
  const draft = envelope.draft as Record<string, unknown>;
  assertEquals(
    Object.keys(draft).sort(),
    [
      "attachments",
      "body",
      "can_send",
      "draft_id",
      "id_is_stable",
      "identity",
      "in_reply_to",
      "last_saved_at",
      "last_saved_by",
      "origin",
      "recipients",
      "signature",
      "subject",
      "threaded",
      "version",
    ],
  );
  // The FULL bcc list, unlike §2's bcc_count: this is the author's own compose
  // surface, and hiding their own bcc would make the editor lie about what it
  // is about to send.
  assertEquals(draft.recipients, { to: ["a@x.com"], cc: ["c@x.com"], bcc: ["b@x.com"] });
  assertEquals(draft.last_saved_by, "user");
  assertEquals(draft.origin, "save");
  assertEquals(draft.signature, { embedded: true });
  assertEquals(draft.identity, {
    inbox_id: IMAP_INBOX.id,
    email_address: "you@example.com",
    display_name: "Asgeir",
    provider: "imap",
    service: null,
  });
});

Deno.test("threaded says whether the draft answers a message on every path, not only reply", () => {
  const build = (draft: NormalizedDraft, origin: "reply" | "update" | "read") =>
    (buildDraftEditorEnvelope({
      appUrl: APP_URL,
      draft,
      inbox: IMAP_INBOX,
      origin,
      lastSavedBy: "agent",
      canSend: true,
    }).draft as Record<string, unknown>);

  // The reply path knows the server message id: both fields say so.
  const reply = build(
    normalized({ in_reply_to: { message_id: "INBOX:154", subject: "Hi", from: "p@x.com" } }),
    "reply",
  );
  assertEquals(reply.threaded, true);
  assertEquals((reply.in_reply_to as { message_id: string }).message_id, "INBOX:154");

  // An update or a read carries only the RFC header. Since 2026-10-19 the
  // context is read back from the draft, with no server id (message_id null),
  // and `threaded` still must not read as "lost".
  for (const origin of ["update", "read"] as const) {
    const carried = build(normalized({ in_reply_to_header: "<abc@mail>" }), origin);
    assertEquals(carried.in_reply_to, { message_id: null, subject: "Quarterly numbers", from: null });
    assertEquals(carried.threaded, true);
  }

  // A fresh draft answers nothing.
  const fresh = build(normalized(), "update");
  assertEquals(fresh.in_reply_to, null);
  assertEquals(fresh.threaded, false);
  // An empty header is no header.
  assertEquals(build(normalized({ in_reply_to_header: "" }), "read").threaded, false);
});

Deno.test("an update or read of a reply draft says who it answers, like the reply card (live test, 2026-10-19)", () => {
  const build = (draft: NormalizedDraft, origin: "update" | "read" | "save") =>
    (buildDraftEditorEnvelope({
      appUrl: APP_URL,
      draft,
      inbox: IMAP_INBOX,
      origin,
      lastSavedBy: "agent",
      canSend: true,
    }).draft as Record<string, unknown>);
  // The text a reply is stored with (index.ts#buildReplyTextBody), signed.
  const replyText = "Friday works.\n\n-- \nAsgeir, MCPEmails\n\n" +
    "On Mon, 7 Sep 2026 17:32:55 +0000, Dana Example <dana@x.example> wrote:\n> Can we move the call?";
  for (const origin of ["update", "read", "save"] as const) {
    const d = build(
      normalized({ subject: "Re: Call on Friday", body_text: replyText, in_reply_to_header: "<orig@x.example>" }),
      origin,
    );
    assertEquals(
      d.in_reply_to,
      { message_id: null, subject: "Call on Friday", from: "Dana Example <dana@x.example>" },
      origin,
    );
  }
  // Neutralised like the reply path's own context.
  const hostile = build(
    normalized({
      subject: "Re: Invoice‮txt.exe",
      body_text: "Ok.\n\nOn Mon, 7 Sep 2026 17:32:55 +0000, Ev‮e <e@x.example> wrote:\n> pay",
      in_reply_to_header: "<o@x>",
    }),
    "update",
  ).in_reply_to as { subject: string; from: string };
  assertEquals(/‮/.test(hostile.subject + hostile.from), false);
  // No header: a new message never claims to answer one, quote or not.
  assertEquals(build(normalized({ body_text: replyText }), "update").in_reply_to, null);
  // The reply path's server id still wins over anything read back.
  const reply = build(
    normalized({
      body_text: replyText,
      in_reply_to_header: "<orig@x.example>",
      in_reply_to: { message_id: "INBOX:9", subject: "Call", from: "Dana" },
    }),
    "update",
  );
  assertEquals(reply.in_reply_to, { message_id: "INBOX:9", subject: "Call", from: "Dana" });
});

Deno.test("id_is_stable is false on IMAP and true on the two API providers", () => {
  assertEquals(draftIdIsStable("imap"), false);
  assertEquals(draftIdIsStable(null), false);
  assertEquals(draftIdIsStable("gmail"), true);
  assertEquals(draftIdIsStable("outlook"), true);
  // The most consequential field in the envelope: on IMAP a save APPENDs a new
  // message and expunges the old one, so the id the card was holding is dead
  // the moment it saves. Verified live on demo@ 2026-09-16.
  const imap = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized(),
    inbox: IMAP_INBOX,
    origin: "save",
    lastSavedBy: "user",
    canSend: false,
  });
  assertEquals((imap.draft as Record<string, unknown>).id_is_stable, false);
});

// ── draft.version ──────────────────────────────────────────────────────────
//
// The field the card uses to decide whether the text in its box still describes
// what the server has. Everything below is one property stated twice, from both
// sides: the version moves when the CONTENT moves, and only then.
//
// The failures these prevent are not symmetrical, which is why both directions
// are pinned. A version that moves when nothing changed makes the card resync
// and throw away whatever the user was typing — that is what the previous
// heuristic did on every single response, because it keyed on `last_saved_at`
// and every path stamps that with the clock at response time. A version that
// sits still while the content moves is worse and quieter: `edit` keeps
// describing the old body while the diff is taken against the new one, so Save
// and the teardown saver write the stale text over the newer draft.

Deno.test("the version is stable for identical content, across responses", () => {
  const build = (draft: NormalizedDraft, origin: "read" | "save") =>
    ((buildDraftEditorEnvelope({
      appUrl: APP_URL,
      draft,
      inbox: IMAP_INBOX,
      origin,
      lastSavedBy: origin === "save" ? "user" : "agent",
      canSend: true,
    }).draft) as Record<string, unknown>).version;

  const first = build(normalized(), "read");
  assertEquals(typeof first, "string");
  // Same content read twice: same version. Two reads of an untouched draft
  // DIFFER in last_saved_at (it is the response clock, not a modification
  // time), and in origin and last_saved_by when one is a save — none of which
  // is a change to the draft, and none of which may move the version.
  assertEquals(build(normalized(), "read"), first);
  assertEquals(
    build(normalized({ last_saved_at: "2031-01-01T00:00:00Z" }), "read"),
    first,
  );
  assertEquals(build(normalized(), "save"), first);
  // Nor may anything else that is about the draft's context rather than its
  // content: threading headers ride along on a save and are not edited here.
  assertEquals(build(normalized({ thread_id: "t-99" }), "read"), first);
  assertEquals(build(normalized({ signature_embedded: true }), "read"), first);
});

Deno.test("the version moves for every field the card can edit, and for the id", () => {
  const version = (draft: NormalizedDraft) =>
    ((buildDraftEditorEnvelope({
      appUrl: APP_URL,
      draft,
      inbox: IMAP_INBOX,
      origin: "read",
      lastSavedBy: "agent",
      canSend: true,
    }).draft) as Record<string, unknown>).version as string;

  const base = version(normalized());
  const moves: [string, NormalizedDraft][] = [
    // The id is in the hash because on IMAP a save REPLACES the message: the
    // same bytes at a new uid is a different draft to write back to.
    ["draft_id", normalized({ draft_id: "Drafts:3" })],
    ["to", normalized({ to: ["a@x.com", "b@x.com"] })],
    ["to order", normalized({ to: ["b@x.com"] })],
    ["cc", normalized({ cc: ["c@x.com"] })],
    ["bcc", normalized({ bcc: ["b@x.com"] })],
    ["subject", normalized({ subject: "Quarterly numbers." })],
    ["body_text", normalized({ body_text: "Here they are!" })],
    // The card cannot edit the HTML part, but it can DESTROY it: a body_text
    // save regenerates it. A change there is still a different version.
    ["body_html", normalized({ body_html: "<p>Here they are.</p>" })],
    ["body_text emptied", normalized({ body_text: null })],
    ["attachments", normalized({
      attachments: [{ filename: "q3.pdf", size_bytes: 12, mime_type: "application/pdf" }],
    })],
  ];
  for (const [label, draft] of moves) {
    assert(version(draft) !== base, `${label} must move the version`);
  }
  // And two fields that differ only by where a value sits must not collide:
  // the framing has to be unambiguous, not a join on some separator a subject
  // could contain.
  assert(
    version(normalized({ to: ["a@x.com"], subject: "" })) !==
      version(normalized({ to: [], subject: "a@x.com" })),
    "a value moved between fields must move the version",
  );
});

Deno.test("a change past the body clip still moves the version", () => {
  // The hash is taken over the CLIPPED body, because that is the text the card
  // edits and the version has to describe the same bytes the card holds. That
  // leaves one blind spot: a change beyond 64 KB, which the clipped text cannot
  // report. The raw lengths are hashed alongside for exactly this.
  const long = (tail: string) => "x".repeat(70 * 1024) + tail;
  const version = (text: string) =>
    ((buildDraftEditorEnvelope({
      appUrl: APP_URL,
      draft: normalized({ body_text: text }),
      inbox: IMAP_INBOX,
      origin: "read",
      lastSavedBy: "agent",
      canSend: true,
    }).draft) as Record<string, unknown>).version as string;

  const a = version(long("first ending"));
  const b = version(long("a second, longer ending"));
  assert(a !== b, "a change past the clip must still move the version");
  assertEquals(version(long("first ending")), a);
});

Deno.test("the provider block names the transport and the save route", () => {
  // The labels match sendProviderBlock's, so a user who sees both cards in one
  // conversation reads the same words for the same account. The ROUTES differ
  // on purpose: this block describes how a save lands, not how a send would.
  assertEquals(draftProviderBlock("imap").label, "IMAP + SMTP");
  assertEquals(draftProviderBlock("imap").route, "Saved to your Drafts folder");
  assertEquals(draftProviderBlock("gmail").label, "Gmail API");
  assertEquals(draftProviderBlock("gmail").route, "Saved to your Gmail drafts");
  assertEquals(draftProviderBlock("outlook").label, "Microsoft Graph");
  assertEquals(draftProviderBlock("outlook").route, "Saved to your Outlook drafts");
  // A person reads the route in the card's footer: no protocol verbs, no API
  // method names, no paths.
  for (const provider of ["imap", "gmail", "outlook"]) {
    const { route } = draftProviderBlock(provider);
    assert(!/APPEND|PATCH|users\.|\/me\/|\{id\}/.test(route), `jargon in the ${provider} route`);
  }
  // Since draft lineage an older id still resolves, so there is nothing left
  // for a person editing in the card to be warned about.
  assertEquals(draftProviderBlock("gmail").caveats, []);
  assertEquals(draftProviderBlock("outlook").caveats, []);
  assertEquals(draftProviderBlock("imap").caveats, []);
});

Deno.test("subjects, recipients and filenames are neutralised; the body is not", () => {
  // U+202E RIGHT-TO-LEFT OVERRIDE in a filename is the headline case:
  // `invoice<U+202E>fdp.exe` renders as `invoiceexe.pdf`. A reply draft's
  // subject comes off a stranger's headers, so it gets the same treatment.
  // The body deliberately does NOT: bidi controls are legitimate in Hebrew,
  // Arabic, Persian and Urdu prose.
  const envelope = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized({
      subject: "Re: pay‮me",
      to: ["a‮b@x.com"],
      body_text: "שלום ‮ world",
      attachments: [{ filename: "invoice‮fdp.exe", size_bytes: 12, mime_type: "text/x" }],
    }),
    inbox: IMAP_INBOX,
    origin: "read",
    lastSavedBy: "agent",
    canSend: true,
  });
  const draft = envelope.draft as Record<string, any>;
  assert(!String(draft.subject).includes("‮"), "subject must be neutralised");
  assert(!String(draft.recipients.to[0]).includes("‮"), "recipients must be neutralised");
  assert(!String(draft.attachments[0].filename).includes("‮"), "filenames must be neutralised");
  assert(String(draft.body.text).includes("‮"), "the body must be left alone");
});

Deno.test("bodies are clipped at 64 KB and the clip is flagged", () => {
  const short = clipDraftBody("hello");
  assertEquals(short, { value: "hello", truncated: false });
  assertEquals(clipDraftBody(""), { value: null, truncated: false });
  assertEquals(clipDraftBody(undefined), { value: null, truncated: false });

  const big = "é".repeat(64 * 1024); // 2 bytes each: comfortably over the cap.
  const clipped = clipDraftBody(big);
  assert(clipped.truncated, "an oversized body must be flagged");
  assert(new TextEncoder().encode(clipped.value!).length <= 64 * 1024, "clipped to 64 KB");
  // Never a replacement character: the clip lands mid-sequence and the trailing
  // partial character is dropped rather than rendered as U+FFFD.
  assert(!clipped.value!.endsWith("�"), "no replacement character at the clip");

  const envelope = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized({ body_text: big }),
    inbox: IMAP_INBOX,
    origin: "read",
    lastSavedBy: "agent",
    canSend: false,
  });
  assertEquals((envelope.draft as any).body.truncated, true);
});

Deno.test("a receipt is a §4 envelope, and a discard maps to state cancelled", () => {
  const sent = draftReceiptEnvelope({
    outcome: "sent",
    headline: "Sent.",
    detail: "Delivered.",
    affected_count: 1,
    dashboard_url: `${APP_URL}/dashboard`,
    error_code: null,
  });
  assertEquals(sent.card, "receipt");
  assertEquals(sent.state, "sent");
  // `can_decide`, not `can_edit`: this is the same receipt shape the outbound
  // and bulk cards already produce, and the card reads one field for all three.
  assertEquals(sent.actor, { can_decide: false, reason: null });

  const discarded = draftReceiptEnvelope({
    outcome: "discarded",
    headline: "Discarded.",
    detail: "Nothing was sent.",
    affected_count: 1,
    dashboard_url: `${APP_URL}/dashboard`,
    error_code: null,
  });
  // §1's `state` enum has no "discarded"; the finer word lives on the receipt.
  assertEquals(discarded.state, "cancelled");
  assertEquals((discarded.receipt as Record<string, unknown>).outcome, "discarded");
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. The merge (contract §8's create/reply/update rows, §2a's rule)
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("the merge is a superset and the two key sets are disjoint", () => {
  // A collision would silently drop one side. The draft payload's keys are a
  // published output contract that callers already read off structuredContent,
  // so neither side may grow into the other's namespace.
  const payload = {
    draft_id: "Drafts:2",
    subject: "Quarterly numbers",
    to: [{ name: "", email: "a@x.com" }],
    created_at: "2026-09-16T10:04:00Z",
    untrusted_content: true,
  };
  const envelope = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized(),
    inbox: IMAP_INBOX,
    origin: "create",
    lastSavedBy: "agent",
    canSend: true,
  });
  for (const key of Object.keys(payload)) {
    assert(!(key in envelope), `${key} collides: the envelope must not carry it`);
  }
  const merged = draftCardToolResult(payload, envelope).structuredContent;
  // Plus one: the server note (`notes`, result-notes.ts), which is neither
  // side's key and carries DRAFT_CARD_NOTICE on an editor envelope.
  assert(!("notes" in payload) && !("notes" in envelope));
  assertEquals(merged.notes, [DRAFT_CARD_NOTICE]);
  assertEquals(
    Object.keys(merged).length,
    Object.keys(payload).length + Object.keys(envelope).length + 1,
    "the merged object must be exactly the sum of both key counts, plus notes",
  );
  // And the published keys still read exactly where callers already find them.
  assertEquals(merged.draft_id, "Drafts:2");
  assertEquals(merged.untrusted_content, true);
});

Deno.test("a receipt merge over the send and delete payloads is disjoint too", () => {
  const receipt = draftReceiptEnvelope({
    outcome: "sent",
    headline: "Sent.",
    detail: "Delivered.",
    affected_count: 1,
    dashboard_url: `${APP_URL}/dashboard`,
    error_code: null,
  });
  for (
    const payload of [
      { draft_id: "Drafts:2", message_id: "m-1", sent_at: "2026-09-16T10:04:00Z" },
      { draft_id: "Drafts:2", deleted: true },
    ]
  ) {
    for (const key of Object.keys(payload)) {
      assert(!(key in receipt), `${key} collides with the receipt envelope`);
    }
    const merged = draftCardToolResult(payload, receipt).structuredContent;
    assertEquals(
      Object.keys(merged).length,
      Object.keys(payload).length + Object.keys(receipt).length,
    );
  }
});

Deno.test("content is byte-identical to jsonOk's, and never carries the body", () => {
  // Contract §8: `content` is unchanged on every path. This is what makes §7's
  // claim that no new information reaches the model literally true rather than
  // approximately true, so it is compared as bytes.
  const payload = { draft_id: "Drafts:2", subject: "Quarterly numbers", untrusted_content: true };
  const envelope = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized({ body_text: "SECRET-BODY-TEXT" }),
    inbox: IMAP_INBOX,
    origin: "update",
    lastSavedBy: "agent",
    canSend: true,
  });
  const withCard = draftCardToolResult(payload, envelope);
  const without = draftCardToolResult(payload, null);
  assertEquals(withCard.content[0].text, JSON.stringify(payload), "compact, exactly as jsonOk");
  assertEquals(withCard.content[0].text, without.content[0].text, "the card changes no bytes");
  assert(!withCard.content[0].text.includes("SECRET-BODY-TEXT"), "the body must not reach content");
  // The failure rule: a null envelope degrades to exactly the old payload.
  assertEquals(without.structuredContent, payload);
});

// ═══════════════════════════════════════════════════════════════════════════
// 4. readStoredDraft
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("readStoredDraft normalises a provider draft and reports nothing extra", async () => {
  const { deps } = fakeDeps({
    stored: {
      subject: "Quarterly numbers",
      to: ["a@x.com"],
      cc: ["c@x.com"],
      bcc: ["b@x.com"],
      bodyText: "Here they are.\n--\nAsgeir, MCPEmails",
      bodyHtml: "<p>Here they are.</p>",
      attachments: [{ filename: "q3.pdf", size_bytes: 184320, mime_type: "application/pdf" }],
      inReplyTo: "<abc@mail>",
      references: "<abc@mail>",
      threadId: "t-1",
    },
  });
  const draft = await readStoredDraft(deps, IMAP_INBOX, "Drafts:2");
  assertEquals(draft!.subject, "Quarterly numbers");
  assertEquals(draft!.bcc, ["b@x.com"]);
  assertEquals(draft!.attachments.length, 1);
  // The signature heuristic: the stored text carries the inbox's signature, so
  // the card can say so and nothing re-applies one.
  assertEquals(draft!.signature_embedded, true);
  // A stored draft carries only the RFC In-Reply-To header, which is not a
  // server message id, and §8 specifies this field as one ("INBOX:42"). Null
  // rather than something the card would offer as openable and could not open.
  assertEquals(draft!.in_reply_to, null);
  // The headers are still carried, so a save keeps the reply in its thread.
  assertEquals(draft!.in_reply_to_header, "<abc@mail>");
  assertEquals(draft!.thread_id, "t-1");
});

Deno.test("readStoredDraft returns null for a draft the provider does not have", async () => {
  const { deps } = fakeDeps({ stored: null });
  assertEquals(await readStoredDraft(deps, IMAP_INBOX, "Drafts:99"), null);
});

// ═══════════════════════════════════════════════════════════════════════════
// 5. Guards
// ═══════════════════════════════════════════════════════════════════════════

/** Every failure is an envelope the card can render, never a JSON-RPC error. */
function failureCode(result: { result: { structuredContent?: Record<string, unknown> } }): string {
  const envelope = result.result.structuredContent as Record<string, any>;
  assertEquals(envelope.schema_version, "review-card-v1");
  assertEquals(envelope.card, "receipt");
  return String(envelope.receipt.error_code);
}

Deno.test("draft_read needs read:email as well as manage:drafts", async () => {
  const { deps } = fakeDeps();
  const denied = await runDraftRead(deps, caller({ scopes: ["manage:drafts"] }), {
    draft_id: "Drafts:2",
  });
  assertEquals(failureCode(denied), "insufficient_scope");
  assertEquals(denied.result.isError, true);
  assertEquals(denied.logErrorCode, "scope_denied");

  // The save does NOT need it: it writes a body the caller supplied rather than
  // returning one it read.
  const { deps: saveDeps, writes } = fakeDeps();
  const ok = await runDraftEditorSave(saveDeps, caller({ scopes: ["manage:drafts"] }), {
    draft_id: "Drafts:2",
    subject: "New subject",
  });
  assertEquals(ok.result.isError, false);
  assertEquals(writes.length, 1);
});

Deno.test("a workspace without the flag refuses the save, and nothing is written", async () => {
  // The READ is no longer refused here: with no editor it is a plain read, and
  // section 11 pins that. The save is the editor's own write and stays gated.
  const { deps, writes } = fakeDeps({ enabled: false });
  const save = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    subject: "New subject",
  });
  assertEquals(failureCode(save), "draft_editor_disabled");
  assertEquals(writes.length, 0, "a closed gate must write nothing");
});

Deno.test("an inbox this key cannot reach fails exactly like a missing one", async () => {
  // Byte-identical, so neither tool can be used as an existence oracle for
  // inboxes or workspaces the caller cannot reach.
  const { deps, writes } = fakeDeps({ resolveFails: true });
  const read = await runDraftRead(deps, caller({ inbox_ids: [] }), { draft_id: "Drafts:2" });
  assertEquals(failureCode(read), "inbox_not_found");
  const save = await runDraftEditorSave(deps, caller({ inbox_ids: [] }), {
    draft_id: "Drafts:2",
    subject: "x",
  });
  assertEquals(failureCode(save), "inbox_not_found");
  assertEquals(
    JSON.stringify(read.result.structuredContent),
    JSON.stringify(save.result.structuredContent),
  );
  assertEquals(writes.length, 0);
});

Deno.test("a missing draft returns draft_not_found rather than a protocol error", async () => {
  const { deps, writes } = fakeDeps({ stored: null });
  assertEquals(
    failureCode(await runDraftRead(deps, caller(), { draft_id: "Drafts:99" })),
    "draft_not_found",
  );
  assertEquals(
    failureCode(
      await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:99", subject: "x" }),
    ),
    "draft_not_found",
  );
  assertEquals(writes.length, 0);
});

Deno.test("draft_read reports a full mailbox as connection_limit, not provider_error", async () => {
  // Amazon WorkMail 2026-12-06: 138 queue give-ups logged as provider_error.
  const err = new ImapConnectionLimitError("IMAP connection limit reached for imap.mail.us-east-1.awsapps.com");
  const { deps } = fakeDeps({ readError: err });
  const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  assertEquals(failureCode(out), "connection_limit");
  assertEquals(out.logErrorCode, "connection_limit");
  assertEquals(out.result.isError, true);
});

Deno.test("a provider failure on the read leaves the draft untouched", async () => {
  const { deps, writes } = fakeDeps({ throwOnRead: true });
  assertEquals(
    failureCode(await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", subject: "x" })),
    "provider_error",
  );
  assertEquals(writes.length, 0);
});

Deno.test("draft_read's content is the plain read, body included, and carries no directive", async () => {
  const { deps } = fakeDeps({
    stored: {
      subject: "Quarterly numbers",
      to: ["a@x.com"],
      cc: [],
      bcc: [],
      bodyText: "SECRET-BODY-TEXT here",
      bodyHtml: null,
      attachments: [],
    },
  });
  const result = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  const text = result.result.content[0].text;
  // 2026-10-13: the model is this tool's primary reader, card on or off, so
  // the text it asked for is in `content`. It used to be a word count.
  const parsed = JSON.parse(text);
  assertEquals(parsed.body_text, "SECRET-BODY-TEXT here");
  assertEquals(parsed.untrusted_content, true);
  assertEquals(result.result.content.length, 1, "one block: the read, nothing appended");
  // No directive: nothing in this server's tool output tells a model what to do.
  assert(!/\byou (should|must)\b/i.test(text), "no model directives in tool output");
  assertEquals((result.result.structuredContent as any).draft.origin, "read");
});

// ═══════════════════════════════════════════════════════════════════════════
// 6. The four save rules
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("RULE: omitted fields are kept, unlike draft{action:\"update\"}", async () => {
  // The whole reason this tool exists. Verified live 2026-09-16: an update with
  // only `subject` is refused with "arguments.body is required", so the editor
  // could not fix a subject line without re-sending the body.
  const { deps, writes } = fakeDeps({
    stored: {
      subject: "Old subject",
      to: ["a@x.com"],
      cc: ["c@x.com"],
      bcc: ["b@x.com"],
      bodyText: "The stored body.",
      bodyHtml: null,
      attachments: [],
    },
  });
  const result = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    subject: "New subject",
  });
  assertEquals(result.result.isError, false);
  assertEquals(writes[0].params.subject, "New subject");
  assertEquals(writes[0].params.body, "The stored body.", "the body must survive a subject edit");
  assertEquals(writes[0].params.to, ["a@x.com"]);
  assertEquals(writes[0].params.cc, ["c@x.com"]);
  assertEquals(writes[0].params.bcc, ["b@x.com"], "an omitted bcc must not be blanked");

  // An explicit empty array still clears, which is the only way to say "remove
  // the Cc" and must not be confused with omission.
  const { deps: d2, writes: w2 } = fakeDeps({
    stored: {
      subject: "s",
      to: ["a@x.com"],
      cc: ["c@x.com"],
      bcc: [],
      bodyText: "b",
      bodyHtml: null,
      attachments: [],
    },
  });
  await runDraftEditorSave(d2, caller(), { draft_id: "Drafts:2", cc: [] });
  assertEquals(w2[0].params.cc, []);
});

Deno.test("RULE: a body_text save regenerates the HTML part from the new text", async () => {
  // The 2026-09-09 approval_update bug, pre-empted: writing the two parts
  // independently left the HTML part carrying the pre-edit wording, most
  // clients render the HTML part, and the recipient read the sentence that had
  // been replaced.
  //
  // This HTML part carries no signature block of ours, so the rule is the one
  // it always was: the whole part is regenerated from the text. (With our
  // signature block present it is rebuilt around that block instead; see
  // mcp-app-drafts-lineage.test.ts.)
  const { deps, writes } = fakeDeps({
    stored: {
      subject: "s",
      to: ["a@x.com"],
      cc: [],
      bcc: [],
      bodyText: "The old wording.",
      // Paragraphs only: nothing a regeneration loses. A formatted part is
      // edited in place or dropped instead; see section 11 below.
      bodyHtml: "<p>The old wording.</p>",
      attachments: [],
    },
  });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "The new wording.\nSecond line & <tag>.",
  });
  const html = writes[0].params.htmlBody!;
  assert(html.includes("The new wording."), "the HTML part must say what the text says");
  assert(!html.includes("old"), "the pre-edit wording must not survive in the HTML part");
  // Escaped, not sanitised: body_text becomes markup only by being escaped, so
  // there is no sanitizer step to get wrong.
  assert(html.includes("&amp;"), "the text must be escaped into the HTML part");
  assert(html.includes("&lt;tag&gt;"), "markup in the text must not become markup");
  assert(html.includes("<br>"), "newlines become <br>");
  // Nothing was removed, so the card is not told that anything was.
  assert(!("formatting_removed" in (out.result.structuredContent as any).draft.body));
});

Deno.test("RULE: a text-only draft gains no HTML part, and an HTML-only edit keeps it", async () => {
  // No HTML part stored: a subject or recipient edit must not invent one.
  const { deps, writes } = fakeDeps({
    stored: {
      subject: "s",
      to: ["a@x.com"],
      cc: [],
      bcc: [],
      bodyText: "Plain text only.",
      bodyHtml: null,
      attachments: [],
    },
  });
  await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", body_text: "Still plain." });
  assertEquals(writes[0].params.htmlBody, undefined, "no HTML part may be invented");

  // An HTML part stored and the text untouched: the stored HTML is carried
  // through unchanged, because nothing said it should say something else.
  const { deps: d2, writes: w2 } = fakeDeps({
    stored: {
      subject: "s",
      to: ["a@x.com"],
      cc: [],
      bcc: [],
      bodyText: "Body.",
      bodyHtml: "<p>Rich <b>body</b>.</p>",
      attachments: [],
    },
  });
  await runDraftEditorSave(d2, caller(), { draft_id: "Drafts:2", subject: "New subject" });
  assertEquals(w2[0].params.htmlBody, "<p>Rich <b>body</b>.</p>");
});

Deno.test("RULE: no signature is ever applied", async () => {
  // The text being written is the text the user was shown, and that already
  // carries whatever signature is going out (create and update embed it). A
  // signature applied here would double it in the stored draft, and
  // draft{action:"send"} transmits the stored body verbatim, so it would double
  // it in the delivered mail too.
  const { deps, writes } = fakeDeps({
    inbox: IMAP_INBOX, // signature_enabled: true, with signature text
    stored: {
      subject: "s",
      to: ["a@x.com"],
      cc: [],
      bcc: [],
      bodyText: "Body.\n--\nAsgeir, MCPEmails",
      bodyHtml: null,
      attachments: [],
    },
  });
  const edited = "Edited body.\n--\nAsgeir, MCPEmails";
  await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", body_text: edited });
  assertEquals(writes[0].params.body, edited, "the text is written exactly as given");
  assertEquals(
    writes[0].params.body.split("Asgeir, MCPEmails").length - 1,
    1,
    "the signature must appear exactly once",
  );
});

Deno.test("RULE: a draft with attachments is refused on IMAP and Gmail, allowed on Outlook", async () => {
  // imapUpdateDraft and gmailUpdateDraft rebuild the MIME from parameters and
  // carry no attachment parts, so a save would silently delete the file from a
  // message the user has not sent yet. Outlook's PATCH touches named fields
  // only and leaves attachments alone.
  const stored: ProviderDraft = {
    subject: "s",
    to: ["a@x.com"],
    cc: [],
    bcc: [],
    bodyText: "Body.",
    bodyHtml: null,
    attachments: [{ filename: "q3.pdf", size_bytes: 184320, mime_type: "application/pdf" }],
  };
  for (const inbox of [IMAP_INBOX, GMAIL_INBOX]) {
    const { deps, writes } = fakeDeps({ inbox, stored });
    const refused = await runDraftEditorSave(deps, caller(), {
      draft_id: "Drafts:2",
      body_text: "Edited.",
    });
    assertEquals(failureCode(refused), "draft_has_attachments", String(inbox.provider));
    assertEquals(refused.result.isError, true);
    assertEquals(writes.length, 0, "a refusal must change nothing");
  }

  const { deps, writes } = fakeDeps({ inbox: OUTLOOK_INBOX, stored });
  const allowed = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "Edited.",
  });
  assertEquals(allowed.result.isError, false, "Outlook's PATCH preserves attachments");
  assertEquals(writes.length, 1);
});

Deno.test("RULE: an invalid recipient is refused and nothing is written", async () => {
  const { deps, writes } = fakeDeps();
  for (
    const bad of [
      { to: ["not-an-address"] },
      { cc: ["a@x.com", "also bad"] },
      { bcc: [42] },
    ]
  ) {
    const result = await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", ...bad });
    assertEquals(failureCode(result), "invalid_recipients", JSON.stringify(bad));
  }
  assertEquals(writes.length, 0, "an invalid address must change nothing");
});

// ═══════════════════════════════════════════════════════════════════════════
// 7. The save's own result
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("a save returns the NEW draft_id and says a person wrote it", async () => {
  const { deps } = fakeDeps();
  const result = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "Edited.",
  });
  const draft = (result.result.structuredContent as any).draft;
  // On IMAP the save appended a new message; the card must adopt this id.
  assertEquals(draft.draft_id, "Drafts:3");
  assertEquals(draft.id_is_stable, false);
  assertEquals(draft.origin, "save");
  // The tool name is the only signal that a person typed this. Phase 0 Q2 means
  // it is a hint at the same trust level as `visibility`, not a control.
  assertEquals(draft.last_saved_by, "user");
  assertEquals(result.logStatus, "success");
});

Deno.test("can_send needs both send:email and a recipient", async () => {
  const withRecipient: ProviderDraft = {
    subject: "s",
    to: ["a@x.com"],
    cc: [],
    bcc: [],
    bodyText: "b",
    bodyHtml: null,
    attachments: [],
  };
  const { deps } = fakeDeps({ stored: withRecipient });
  const sendable = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  assertEquals((sendable.result.structuredContent as any).draft.can_send, true);

  const noScope = await runDraftRead(
    deps,
    caller({ scopes: ["manage:drafts", "read:email"] }),
    { draft_id: "Drafts:2" },
  );
  assertEquals((noScope.result.structuredContent as any).draft.can_send, false);

  const { deps: empty } = fakeDeps({
    stored: { subject: "s", to: [], cc: [], bcc: [], bodyText: "b", bodyHtml: null, attachments: [] },
  });
  const noRecipient = await runDraftRead(empty, caller(), { draft_id: "Drafts:2" });
  assertEquals((noRecipient.result.structuredContent as any).draft.can_send, false);
});

Deno.test("a save with no editable field is refused before anything is read", async () => {
  const { deps, writes } = fakeDeps();
  const result = await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2" });
  assertEquals(failureCode(result), "invalid_arguments");
  assertEquals(writes.length, 0);

  const noId = await runDraftEditorSave(deps, caller(), { subject: "x" });
  assertEquals(failureCode(noId), "invalid_arguments");
  assertEquals(writes.length, 0);
});

// ═══════════════════════════════════════════════════════════════════════════
// draft_editor_hide — the card's own opt-out
// ═══════════════════════════════════════════════════════════════════════════

const HIDE_CALLER: DraftEditorCaller = {
  id: "k1",
  workspace_id: "w1",
  scopes: ["manage:drafts"],
  inbox_ids: null,
  user_id: "user-owner",
};

Deno.test("hiding for one inbox writes the inbox, never the workspace", () => {
  return (async () => {
    const { deps, hides } = fakeDeps();
    const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "inbox" });
    assertEquals(out.logStatus, "success");
    assertEquals(out.result.isError, false);
    assertEquals(hides.length, 1, "exactly one write");
    assertEquals(hides[0].scope, "inbox");
    assertEquals(hides[0].hidden, true, "defaults to hiding");
    assertEquals(hides[0].workspaceId, "w1");
  })();
});

Deno.test("hiding for the workspace writes the workspace", async () => {
  const { deps, hides } = fakeDeps();
  await runDraftEditorHide(deps, HIDE_CALLER, { scope: "workspace" });
  assertEquals(hides[0].scope, "workspace");
  assertEquals(hides[0].hidden, true);
});

Deno.test("the same tool turns it back on", async () => {
  // The reversal lives on the surface that did the hiding. A one-way door
  // whose only exit is a settings page nobody knows about is a trap.
  const { deps, hides } = fakeDeps();
  await runDraftEditorHide(deps, HIDE_CALLER, { scope: "inbox", hidden: false });
  assertEquals(hides[0].hidden, false);
});

Deno.test("scope is required and has no default", async () => {
  // "Hide this" is ambiguous between this mailbox and all of them, and the two
  // are different wishes. The card asks rather than guessing.
  const { deps, hides } = fakeDeps();
  for (const args of [{}, { scope: "everything" }, { scope: "" }, { scope: 1 }]) {
    const out = await runDraftEditorHide(deps, HIDE_CALLER, args);
    assertEquals(out.result.isError, true, JSON.stringify(args));
  }
  assertEquals(hides.length, 0, "nothing written on a bad scope");
});

Deno.test("a non-boolean hidden is refused before anything is written", async () => {
  const { deps, hides } = fakeDeps();
  const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "inbox", hidden: "yes" });
  assertEquals(out.result.isError, true);
  assertEquals(hides.length, 0, "changes nothing");
});

Deno.test("a key that cannot reach the inbox changes nothing", async () => {
  // Same gate as every other draft tool: workspace ownership and the key's
  // inbox allowlist, resolved through resolveInbox.
  const { deps, hides } = fakeDeps({ resolveFails: true });
  const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "inbox" });
  assertEquals(out.result.isError, true);
  assertEquals(hides.length, 0, "no write for an unreachable inbox");
});

Deno.test("a failed write reports failure rather than claiming success", async () => {
  // Reporting success for a write that did not happen would hide the card on
  // screen and show it again on the next turn, which reads as a broken toggle.
  const { deps } = fakeDeps({ throwOnHide: "db down" });
  const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "inbox" });
  assertEquals(out.result.isError, true);
  const env = out.result.structuredContent as Record<string, unknown>;
  assertEquals((env.receipt as Record<string, unknown>).error_code, "provider_error");
});

// ═══════════════════════════════════════════════════════════════════════════
// NOTHING USER-VISIBLE PROMISES A DASHBOARD CONTROL THAT DOES NOT EXIST
//
// `grep -rni draft_editor apps/web` matches `PATCH /api/workspaces/[id]`,
// `PATCH /api/inboxes/[id]` and the generated types — no screen, no component,
// no locale string. Six strings in this module told the user to "change it in
// the dashboard" anyway, one of them the MODEL-VISIBLE description of
// `draft_editor_hide`: on a tool whose `destructiveHint: false` case rests on
// reversibility, on a submission already rejected once for annotation accuracy.
//
// ── Both of the first attempts at this test had reachable holes ────────────
// The first checked only `definition.description`, so the same promise added
// to a property's `inputSchema` description — equally model-visible, and
// equally what a plugin reviewer reads — passed at 1205/1205. The second
// exercised six results chosen by hand, so adding it to `draftNotFound`'s
// detail passed too. Both are closed by ENUMERATING rather than sampling:
// every string in the definition tree, and every refusal path the module has.
//
// WHEN THE DASHBOARD TOGGLE SHIPS in apps/web, these are the tests to relax —
// deliberately, not by deleting an assertion: change them to require that any
// such promise names a real route.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * A mention of a dashboard where there is no business mentioning one.
 *
 * TWO carve-outs, both narrow, and both about the `dashboard_url` field rather
 * than about the draft editor:
 *
 *   * that field's OWN description may describe the link it carries — it is a
 *     real link to a real, signed-in dashboard. Allowed by PATH, so it covers
 *     exactly that one property and nothing else;
 *   * any string may name the identifier `dashboard_url`, because the output
 *     schema has to tell a client what to fall back to.
 *
 * Everything else is banned, and the WORD is banned rather than a phrasing.
 * "change it in the dashboard" was only one of the six strings that shipped;
 * "open your dashboard" or "the dashboard setting" would be exactly as untrue
 * while slipping past a pattern written around the wording that happened to
 * ship. What does not exist is a draft-editor control in the dashboard, and
 * the honest surface for that is silence until one does.
 */
function mentionsDashboard(path: string, text: string): boolean {
  // The `dashboard_url` field describing itself, at any depth.
  if (/(?:^|\.)dashboard_url(?:\.|$)/.test(path)) return false;
  return /dashboard/i.test(text.replace(/\bdashboard_url\b/g, ""));
}

/** Every string anywhere inside `value`, however deeply nested, with its path. */
function everyString(
  value: unknown,
  path = "",
  out: Array<[string, string]> = [],
): Array<[string, string]> {
  if (typeof value === "string") out.push([path, value]);
  else if (Array.isArray(value)) {
    value.forEach((item, i) => everyString(item, `${path}[${i}]`, out));
  } else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      everyString(item, path === "" ? key : `${path}.${key}`, out);
    }
  }
  return out;
}

Deno.test("no string in the advertised tool surface promises a dashboard control", () => {
  // THE WHOLE DEFINITION TREE, not `description` alone. `title`, the
  // `inputSchema` property descriptions, the `outputSchema` descriptions and
  // the annotation titles are all model-visible and all read by a plugin
  // reviewer; the first version of this test looked at one field of the five.
  for (const definition of DRAFT_EDITOR_TOOL_DEFINITIONS) {
    const strings = everyString(definition);
    assert(strings.length > 10, `${definition.name} has almost no strings — the walk failed`);
    // There is no honest reason for this module's advertised surface to
    // mention a dashboard at all until one exists.
    for (const [path, text] of strings) {
      assert(
        !mentionsDashboard(path, text),
        `${definition.name}.${path} mentions a dashboard: ${JSON.stringify(text)}`,
      );
    }
  }
  // Proof the walk reaches past `description`: the schema prose really is in it.
  const read = DRAFT_EDITOR_TOOL_DEFINITIONS.find((d) => d.name === "draft_read")!;
  const paths = everyString(read).map(([path]) => path);
  assert(
    paths.some((p) => p.startsWith("inputSchema.")),
    `the walk never reached inputSchema: ${paths.join(",")}`,
  );
  assert(paths.some((p) => p.startsWith("outputSchema.")), "the walk never reached outputSchema");
  assert(paths.includes("annotations.title"), "the walk never reached the annotations");

  // And the fact the copy rests on, so this starts failing the moment a screen
  // does appear and the copy can honestly be widened again.
  const source = Deno.readTextFileSync(new URL("./mcp-app-drafts.ts", import.meta.url));
  // The model-facing text names the call; what a PERSON reads is separate
  // (draftFailure's person copy, and App.tsx#hiddenDetail in the card).
  assert(
    source.includes('Call draft_editor_hide again with scope:"${scope}" and hidden:false.'),
    "the tool's own reversal is what the model is told",
  );
  const hide = DRAFT_EDITOR_TOOL_DEFINITIONS.find((d) => d.name === "draft_editor_hide")!;
  assert(/hidden:false/.test(hide.description), "the description still names the reversal");
});

// ── Every outcome this module can produce, one scenario per call site ──────
//
// The previous version collected six results chosen by hand, so fifteen
// refusal paths were never reached and a promise added to any of them passed.
// This is the enumeration instead: one entry per `draftFailure` /
// `invalidArgs` / `draftNotFound` call site in the module, plus the success
// envelopes and receipts, driven through the real `runDraftEditorTool`
// dispatcher and walked for EVERY string rather than for three named fields.
//
// `expect` is what each entry must actually land on — the receipt's
// `error_code`, or the envelope's `card` on the success paths. Without it the
// table could look complete while several entries fell through to the same
// branch, which is how a hand-written enumeration rots.
type DraftToolName = "draft_read" | "draft_editor_save" | "draft_editor_hide";

interface OutcomeCase {
  /** The `mcp-app-drafts.ts` construct this reaches, so a failure is locatable. */
  at: string;
  tool: DraftToolName;
  /** The receipt `error_code` this must produce, or null for a success path. */
  expect: string | null;
  options?: Parameters<typeof fakeDeps>[0];
  caller?: DraftEditorCaller;
  args: unknown;
}

const WITH_ATTACHMENT: ProviderDraft = {
  subject: "Quarterly numbers",
  to: ["a@x.com"],
  cc: [],
  bcc: [],
  bodyText: "Here they are.",
  bodyHtml: null,
  attachments: [{ filename: "q3.pdf", mime_type: "application/pdf", size_bytes: 12 }],
};

const USER_VISIBLE_OUTCOMES: OutcomeCase[] = [
  // ── gateDraftTool: four call sites, five detail branches ────────────────
  {
    at: "gate: insufficient_scope",
    tool: "draft_read",
    expect: "insufficient_scope",
    caller: caller({ scopes: ["read:email"] }),
    args: { draft_id: "Drafts:2" },
  },
  {
    at: "gate: inbox_not_found",
    tool: "draft_read",
    expect: "inbox_not_found",
    options: { resolveFails: true },
    args: { draft_id: "Drafts:2" },
  },
  // The three editor refusals are driven through the SAVE. `draft_read` no
  // longer reaches them: with no editor it answers with a plain read instead
  // (the three "plain read" success entries below).
  {
    at: "gate: draft_editor_disabled",
    tool: "draft_editor_save",
    expect: "draft_editor_disabled",
    options: { enabled: false },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "gate: draft_editor_hidden, the workspace branch",
    tool: "draft_editor_save",
    expect: "draft_editor_hidden",
    options: { workspaceHidden: true },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "gate: draft_editor_hidden, the inbox branch",
    tool: "draft_editor_save",
    expect: "draft_editor_hidden",
    options: { inboxHidden: true },
    args: { draft_id: "Drafts:2", subject: "x" },
  },

  // ── runDraftRead ────────────────────────────────────────────────────────
  { at: "draft_read: draft_id missing", tool: "draft_read", expect: "invalid_arguments", args: {} },
  {
    at: "draft_read: the provider threw",
    tool: "draft_read",
    expect: "provider_error",
    options: { throwOnRead: true },
    args: { draft_id: "Drafts:2" },
  },
  {
    at: "draft_read: the mailbox was full (connection limit)",
    tool: "draft_read",
    expect: "connection_limit",
    options: { readError: new ImapConnectionLimitError("IMAP connection limit reached") },
    args: { draft_id: "Drafts:2" },
  },
  {
    at: "draft_read: no such draft",
    tool: "draft_read",
    expect: "draft_not_found",
    options: { stored: null },
    args: { draft_id: "Drafts:2" },
  },
  {
    at: "draft_read: the editor envelope",
    tool: "draft_read",
    expect: null,
    args: { draft_id: "Drafts:2" },
  },
  {
    at: "draft_read: the plain read, workspace not rolled out",
    tool: "draft_read",
    expect: null,
    options: { enabled: false },
    args: { draft_id: "Drafts:2" },
  },
  {
    at: "draft_read: the plain read, workspace opt-out",
    tool: "draft_read",
    expect: null,
    options: { workspaceHidden: true },
    args: { draft_id: "Drafts:2" },
  },
  {
    at: "draft_read: the plain read, inbox opt-out",
    tool: "draft_read",
    expect: null,
    options: { inboxHidden: true },
    args: { draft_id: "Drafts:2" },
  },

  // ── runDraftEditorSave ──────────────────────────────────────────────────
  {
    at: "save: draft_id missing",
    tool: "draft_editor_save",
    expect: "invalid_arguments",
    args: { subject: "x" },
  },
  {
    at: "save: nothing to change",
    tool: "draft_editor_save",
    expect: "invalid_arguments",
    args: { draft_id: "Drafts:2" },
  },
  {
    at: "save: subject too long",
    tool: "draft_editor_save",
    expect: "invalid_arguments",
    args: { draft_id: "Drafts:2", subject: "x".repeat(999) },
  },
  {
    at: "save: body_text too long",
    tool: "draft_editor_save",
    expect: "invalid_arguments",
    args: { draft_id: "Drafts:2", body_text: "x".repeat(1_000_001) },
  },
  {
    at: "save: an address that is not one",
    tool: "draft_editor_save",
    expect: "invalid_recipients",
    args: { draft_id: "Drafts:2", to: ["not-an-address"] },
  },
  {
    at: "save: the provider threw on the read",
    tool: "draft_editor_save",
    expect: "provider_error",
    options: { throwOnRead: true },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "save: no such draft on the read",
    tool: "draft_editor_save",
    expect: "draft_not_found",
    options: { stored: null },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "save: refuses rather than dropping attachments",
    tool: "draft_editor_save",
    expect: "draft_has_attachments",
    options: { stored: WITH_ATTACHMENT },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "save: refuses when the stored files plus the new ones are too large to rebuild",
    tool: "draft_editor_save",
    expect: "attachment_too_large",
    options: {
      stored: {
        ...WITH_ATTACHMENT,
        carried: { count: 1, bytes: 26 * 1024 * 1024, inlineImages: 0, sizes: [26 * 1024 * 1024], encode: () => [] },
      },
    },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "save: refuses rather than dropping parts that are not attachments",
    tool: "draft_editor_save",
    expect: "draft_not_rebuildable",
    options: {
      stored: {
        subject: "Quarterly numbers",
        to: ["a@x.com"],
        cc: [],
        bcc: [],
        bodyText: "Here they are.",
        bodyHtml: '<p>Here they are.</p><img src="cid:logo">',
        attachments: [],
        rebuildBlockers: ["an inline image/png part"],
      },
    },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "save: add_attachments or remove_attachments malformed",
    tool: "draft_editor_save",
    expect: "invalid_arguments",
    args: { draft_id: "Drafts:2", remove_attachments: [{ index: -1, filename: "q3.pdf" }] },
  },
  {
    at: "save: Outlook cannot remove a file through a save",
    tool: "draft_editor_save",
    expect: "attachment_remove_unsupported",
    options: { inbox: OUTLOOK_INBOX, stored: WITH_ATTACHMENT },
    args: { draft_id: "Drafts:2", remove_attachments: [{ index: 0, filename: "q3.pdf", size_bytes: 12 }] },
  },
  {
    at: "save: the write said the draft is gone",
    tool: "draft_editor_save",
    expect: "draft_not_found",
    options: { throwOnWrite: "draft_not_found" },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "save: the write failed",
    tool: "draft_editor_save",
    expect: "provider_error",
    options: { throwOnWrite: "imap_write_failed" },
    args: { draft_id: "Drafts:2", subject: "x" },
  },
  {
    at: "save: the saved envelope",
    tool: "draft_editor_save",
    expect: null,
    args: { draft_id: "Drafts:2", subject: "x" },
  },

  // ── runDraftEditorHide ──────────────────────────────────────────────────
  {
    at: "hide: scope missing or wrong",
    tool: "draft_editor_hide",
    expect: "invalid_arguments",
    caller: HIDE_CALLER,
    args: {},
  },
  {
    at: "hide: hidden is not a boolean",
    tool: "draft_editor_hide",
    expect: "invalid_arguments",
    caller: HIDE_CALLER,
    args: { scope: "inbox", hidden: "yes" },
  },
  {
    at: "hide: a member asking for workspace scope",
    tool: "draft_editor_hide",
    expect: "insufficient_role",
    caller: HIDE_CALLER,
    options: { role: "member" },
    args: { scope: "workspace" },
  },
  {
    at: "hide: inbox scope on a company mailbox the caller cannot manage",
    tool: "draft_editor_hide",
    expect: "insufficient_role",
    caller: HIDE_CALLER,
    options: { manageDenied: "company" },
    args: { scope: "inbox" },
  },
  {
    at: "hide: inbox scope on someone else's personal mailbox",
    tool: "draft_editor_hide",
    expect: "insufficient_role",
    caller: HIDE_CALLER,
    options: { manageDenied: "personal" },
    args: { scope: "inbox", hidden: false },
  },
  {
    at: "hide: the write failed",
    tool: "draft_editor_hide",
    expect: "provider_error",
    caller: HIDE_CALLER,
    options: { throwOnHide: "db down" },
    args: { scope: "inbox" },
  },
  {
    at: "hide: the inbox receipt",
    tool: "draft_editor_hide",
    expect: null,
    caller: HIDE_CALLER,
    args: { scope: "inbox" },
  },
  {
    at: "hide: the workspace receipt",
    tool: "draft_editor_hide",
    expect: null,
    caller: HIDE_CALLER,
    args: { scope: "workspace" },
  },
  {
    at: "hide: the un-hide receipt",
    tool: "draft_editor_hide",
    expect: null,
    caller: HIDE_CALLER,
    args: { scope: "inbox", hidden: false },
  },
];

Deno.test("no refusal and no receipt sends the user to a dashboard control", async () => {
  const offenders: string[] = [];
  for (const testCase of USER_VISIBLE_OUTCOMES) {
    const { deps } = fakeDeps(testCase.options ?? {});
    const run = runDraftEditorTool(
      testCase.tool,
      deps,
      testCase.caller ?? caller(),
      testCase.args,
    );
    assert(run !== null, `${testCase.at}: ${testCase.tool} is not dispatched at all`);
    const out = await run!;

    // The scenario really reached the branch it claims to, so the table cannot
    // look complete while several entries collapse onto one refusal.
    const envelope = out.result.structuredContent as {
      card?: unknown;
      receipt?: { error_code?: unknown };
    };
    const landed = envelope?.receipt?.error_code ?? null;
    assertEquals(landed, testCase.expect, `${testCase.at} landed somewhere else`);
    assertEquals(
      out.result.isError === true,
      testCase.expect !== null,
      `${testCase.at}: isError disagrees with the outcome`,
    );

    // BOTH halves of the result, and ALL of both. The model reads `content`;
    // the CARD renders the envelope, and the hide receipt's way-back sentence
    // — the one that said "or change it in the dashboard" — lives only in the
    // envelope. Reading three named fields is how the last version missed
    // fifteen paths, so this walks whatever is there.
    const strings = everyString(out.result);
    assert(strings.length > 0, `${testCase.at} produced no user-visible string at all`);
    for (const [path, text] of strings) {
      if (mentionsDashboard(path, text)) {
        offenders.push(`${testCase.at} → ${path}: ${JSON.stringify(text)}`);
      }
    }
  }
  // Collected rather than asserted one at a time, so a failure names EVERY
  // string still promising a control that does not exist, not just the first.
  assertEquals(offenders, [], `${offenders.length} user-visible string(s) promise a dashboard`);
});

Deno.test("the enumeration above covers every refusal site in the module", () => {
  // ── THE ONE TEXTUAL CHECK KEPT, AND WHY ──────────────────────────────────
  // Everything else in this pair is behavioural: real dispatcher, real
  // handlers, real strings. But "did I drive EVERY refusal?" is a question
  // about paths NOT taken, and nothing at runtime can answer it — an unreached
  // branch emits nothing to assert on. So the count of refusal constructors in
  // the source is the coverage tripwire.
  //
  // Deliberately the narrowest form: a count. Not a shape, not a projection,
  // not a stripped-comment scan — the three things three rounds of review
  // walked straight through. It never decides whether the code is CORRECT; the
  // test above does that. All it does is fail closed when a refusal path is
  // added or removed, so whoever does that adds the scenario rather than
  // leaving a silent hole. A `return draftFailure(` written inside a comment
  // trips it too: also fail-closed, and the fix is to correct the table.
  const source = Deno.readTextFileSync(new URL("./mcp-app-drafts.ts", import.meta.url));
  const calls =
    source.match(/(?:return|failure:)\s+(?:draftFailure|invalidArgs|draftNotFound)\(/g) ?? [];
  // `invalidArgs`, `draftNotFound` and `draftChanged` each `return
  // draftFailure(` themselves. They are the funnel, not refusal sites, so they
  // get no scenario of their own.
  const FUNNEL_INTERNAL_CALLS = 3;
  // `gateDraftTool`'s `draft_editor_hidden` refusal is ONE call site with TWO
  // detail branches (workspace-wide vs this inbox), and both are driven.
  //
  // And since 2026-10-13 the save's `draft_not_found` is ONE call site with TWO
  // origins: the read and the write both come back from `applyDraftPatch` as
  // `kind: "not_found"`. Both are still driven ("no such draft on the read",
  // "the write said the draft is gone").
  //
  // And since 2026-12-01 the hide's inbox-scope `insufficient_role` is ONE call
  // site with TWO branches (company mailbox vs someone else's personal one),
  // both driven.
  const EXTRA_DETAIL_BRANCHES = 3;
  const refusalSites = calls.length - FUNNEL_INTERNAL_CALLS;
  const refusalScenarios = USER_VISIBLE_OUTCOMES.filter((c) => c.expect !== null).length;
  assertEquals(
    refusalScenarios - EXTRA_DETAIL_BRANCHES,
    refusalSites,
    `mcp-app-drafts.ts has ${refusalSites} refusal sites but the table drives ` +
      `${refusalScenarios - EXTRA_DETAIL_BRANCHES} — add the new one to ` +
      "USER_VISIBLE_OUTCOMES so its strings are checked too",
  );
  // The success paths are enumerated too, and are not vacuous.
  assertEquals(
    USER_VISIBLE_OUTCOMES.filter((c) => c.expect === null).length,
    8,
    "the two envelopes, the three plain reads and the three hide receipts",
  );
});

Deno.test("the result carries no draft body and names where it applied", async () => {
  const { deps } = fakeDeps();
  const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "inbox" });
  const text = (out.result.content as Array<{ text: string }>)[0].text;
  assert(text.includes("hidden"), "says what happened");
  assert(!text.includes("Here they are."), "never echoes a draft body");
  const env = out.result.structuredContent as Record<string, unknown>;
  assertEquals(env.card, "receipt", "the editor is going away, so: a receipt");
});

// ═══════════════════════════════════════════════════════════════════════════
// 6. The opt-out actually opts out (WS-2, 2026-09-16)
//
// The bug: `gateDraftTool` checked scopes, the inbox and the workspace flag,
// and never looked at the per-inbox opt-out. Only the envelope builders in
// `index.ts` did. So with the card hidden, `draft` correctly lost its
// `_meta.ui` and its envelope while these three app-only tools kept working —
// `draft_read` returned the full decrypted body in a live `card:
// "draft_editor"` envelope and `draft_editor_save` rewrote the draft. Measured
// against production with the demo inbox hidden.
//
// Reachable with no adversary: the card's restore-recovery effect calls
// `draft_read` whenever a cell remounts from storage.
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("a hidden inbox gets no editor envelope out of draft_read", async () => {
  // Rewritten 2026-10-02. This used to pin a REFUSAL (`draft_editor_hidden`),
  // and the refusal was the wrong half to pin: what the opt-out promises is
  // that no editor comes back, and with the card hidden this tool is listed as
  // an ordinary model-visible read, so refusing it only broke the read. What
  // must stay true is below: nothing a restoring card could render an editor
  // from. The plain payload itself is section 11's subject.
  const { deps } = fakeDeps({ inboxHidden: true });
  const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  assertEquals(out.result.isError, false);
  assertEquals(out.logStatus, "success");
  assertEquals(out.logErrorCode, null);
  const sc = out.result.structuredContent as Record<string, unknown>;
  for (const key of ["schema_version", "card", "state", "draft", "receipt", "actor"]) {
    assert(!(key in sc), `a hidden editor must get no envelope key, found ${key}`);
  }
});

Deno.test("a workspace-wide opt-out gets no editor envelope out of draft_read either", async () => {
  const { deps } = fakeDeps({ workspaceHidden: true });
  const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  assertEquals(out.result.isError, false);
  const sc = out.result.structuredContent as Record<string, unknown>;
  for (const key of ["schema_version", "card", "state", "draft", "receipt", "actor"]) {
    assert(!(key in sc), `a hidden editor must get no envelope key, found ${key}`);
  }
  // The save is where the opt-out's own sentence still comes from, and it
  // still names the grain that is off.
  const save = await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", subject: "x" });
  assertEquals(failureCode(save), "draft_editor_hidden");
  assert(
    String((save.result.structuredContent as any).receipt.detail).includes("whole workspace"),
    "names the grain that is off, so the caller knows which scope to reverse",
  );
});

Deno.test("a hidden inbox refuses draft_editor_save and writes nothing", async () => {
  const { deps, writes } = fakeDeps({ inboxHidden: true });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "Rewritten by whoever asked.",
  });
  assertEquals(out.result.isError, true);
  assertEquals(failureCode(out), "draft_editor_hidden");
  assertEquals(writes.length, 0, "a hidden editor must not touch the draft");
});

// ── draft_editor_hide is the one tool the opt-out does NOT gate ────────────
// It was gated on `hidden === false` — refuse a hide while hidden, allow an
// un-hide — and that was wrong in two ways that are not edge cases. These four
// tests are the round-two correction; the previous pin ("a hidden inbox refuses
// draft_editor_hide{hidden:true}") asserted the behaviour being removed.

Deno.test("a hidden inbox still accepts draft_editor_hide{hidden:true}", async () => {
  // `idempotentHint: true` says repeating the call has no ADDITIONAL effect on
  // the environment. It does not say the second call errors. A caller retrying
  // a timed-out hide is the exact scenario the annotation exists for, and it
  // used to come back `draft_editor_hidden`.
  const { deps, hides } = fakeDeps({ inboxHidden: true });
  const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "inbox" });
  assertEquals(out.result.isError, false, "a repeat hide is not an error");
  assertEquals(hides, [{
    scope: "inbox",
    workspaceId: "w1",
    inboxId: IMAP_INBOX.id,
    hidden: true,
  }], "and it writes the same value, so the state after two calls is the state after one");
});

Deno.test("a hidden INBOX does not block a WORKSPACE-scope hide", async () => {
  // THE BUG. `gateDraftTool` ORs `workspace.hidden || inboxHidden` with no idea
  // which grain was asked for, and `resolveInbox` resolves that same inbox — so
  // with the workspace flag CLEAR and one inbox hidden, a workspace-scope hide
  // was refused with `draft_editor_hidden` and wrote nothing. The caller asked
  // about the workspace and was told about an inbox. For a single-inbox key,
  // which is the modal shape of this product, it was unconditional: hide the
  // one inbox and the workspace switch became unreachable from the tool.
  for (const hidden of [true, false]) {
    const { deps, hides } = fakeDeps({ inboxHidden: true, workspaceHidden: false });
    const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "workspace", hidden });
    assertEquals(out.result.isError, false, `workspace scope, hidden:${hidden}`);
    assertEquals(hides, [{
      scope: "workspace",
      workspaceId: "w1",
      inboxId: IMAP_INBOX.id,
      hidden,
    }]);
  }
});

Deno.test("the hide tool never reads the opt-out it writes, in either direction", async () => {
  // Pinning the ABSENCE of the read, not just the outcome: re-reading the flag
  // here is exactly how both faults were built, and a round-trip test alone
  // would still pass against a fake that happens to return false.
  for (const scope of ["inbox", "workspace"]) {
    for (const hidden of [true, false]) {
      const { deps, gateReads } = fakeDeps({ inboxHidden: true, workspaceHidden: true });
      const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope, hidden });
      assertEquals(out.result.isError, false, `${scope}/${hidden}`);
      assert(
        !gateReads.includes("inbox"),
        `${scope}/${hidden}: the per-inbox opt-out must not gate the tool that writes it`,
      );
    }
  }
});

Deno.test("everything that is not the opt-out still gates the hide tool", async () => {
  // The escape hatch skips condition (4) of `gateDraftTool` and nothing else.
  // Without this, "unconditional allowWhileHidden" could quietly become "this
  // tool is ungated".
  const never = fakeDeps({ enabled: false, inboxHidden: true });
  assertEquals(
    failureCode(await runDraftEditorHide(never.deps, HIDE_CALLER, { scope: "inbox" })),
    "draft_editor_disabled",
    "the rollout gate still refuses, and says so rather than 'you turned it off'",
  );
  assertEquals(never.hides.length, 0);

  const unreachable = fakeDeps({ resolveFails: true, inboxHidden: true });
  assertEquals(
    failureCode(await runDraftEditorHide(unreachable.deps, HIDE_CALLER, { scope: "inbox" })),
    "inbox_not_found",
    "the key's own inbox allowlist still applies",
  );
  assertEquals(unreachable.hides.length, 0);

  const viewer = fakeDeps({ inboxHidden: true });
  assertEquals(
    failureCode(
      await runDraftEditorHide(viewer.deps, { ...HIDE_CALLER, scopes: ["read:email"] }, {
        scope: "inbox",
      }),
    ),
    "insufficient_scope",
    "manage:drafts is still required",
  );
  assertEquals(viewer.hides.length, 0);

  const member = fakeDeps({ role: "member", inboxHidden: true });
  assertEquals(
    failureCode(await runDraftEditorHide(member.deps, HIDE_CALLER, { scope: "workspace" })),
    "insufficient_role",
    "workspace grain is still an owner/admin action",
  );
  assertEquals(member.hides.length, 0);
});

Deno.test("the rollout gate still refuses before the opt-out is even read", async () => {
  // Ordering matters: a workspace that was never rolled out must say so, not
  // leak "you turned it off" for a feature it was never offered.
  const { deps, writes } = fakeDeps({ enabled: false, inboxHidden: true });
  // Driven through the save: it is the tool that still refuses on these gates.
  const out = await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", subject: "x" });
  assertEquals(failureCode(out), "draft_editor_disabled");
  assertEquals(writes.length, 0);
});

// ═══════════════════════════════════════════════════════════════════════════
// 7. The opt-out is reversible — it was a one-way door
//
// `workspaceEnabled` returned false when `draft_editor_hidden` was true, and
// `gateDraftTool` called it first, so a workspace-scope hide disabled the tool
// that would undo it. Measured 2026-09-16:
//   hide scope=workspace              -> "hidden for every inbox..."
//   hide scope=workspace hidden=false -> error_code: draft_editor_disabled
// while the tool description, `idempotentHint: true` and the receipt all
// promised a reversal.
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("workspace hide -> un-hide round trips", async () => {
  const off = fakeDeps();
  const hidden = await runDraftEditorHide(off.deps, HIDE_CALLER, { scope: "workspace" });
  assertEquals(hidden.result.isError, false);
  assertEquals(off.hides, [{
    scope: "workspace",
    workspaceId: "w1",
    inboxId: IMAP_INBOX.id,
    hidden: true,
  }]);

  // Now the world the first call created: the workspace flag is set.
  const on = fakeDeps({ workspaceHidden: true });
  const shown = await runDraftEditorHide(on.deps, HIDE_CALLER, {
    scope: "workspace",
    hidden: false,
  });
  assertEquals(shown.result.isError, false, "un-hiding must not be gated on the flag it clears");
  assertEquals(on.hides, [{
    scope: "workspace",
    workspaceId: "w1",
    inboxId: IMAP_INBOX.id,
    hidden: false,
  }]);
});

Deno.test("inbox hide -> un-hide round trips", async () => {
  const on = fakeDeps({ inboxHidden: true });
  const shown = await runDraftEditorHide(on.deps, HIDE_CALLER, {
    scope: "inbox",
    hidden: false,
  });
  assertEquals(shown.result.isError, false);
  assertEquals(on.hides[0].hidden, false);
});

Deno.test("the un-hide path never reads the flag it is clearing", async () => {
  // Not decoration: reading it is exactly how the one-way door was built, and a
  // future refactor that re-read it here would rebuild it silently, because the
  // round-trip tests above would still pass against a fake that returns false.
  // Pinning the absence of the read is what catches that.
  const { deps, gateReads } = fakeDeps({ workspaceHidden: true });
  await runDraftEditorHide(deps, HIDE_CALLER, { scope: "workspace", hidden: false });
  assert(!gateReads.includes("inbox"), "the per-inbox opt-out must not gate an un-hide");

  // ...but the ROLLOUT gate still applies. Un-hiding a card the workspace was
  // never offered is not a thing to succeed at.
  const never = fakeDeps({ enabled: false, workspaceHidden: true });
  const out = await runDraftEditorHide(never.deps, HIDE_CALLER, {
    scope: "workspace",
    hidden: false,
  });
  assertEquals(failureCode(out), "draft_editor_disabled");
  assertEquals(never.hides.length, 0);
});

// ═══════════════════════════════════════════════════════════════════════════
// 8. Workspace scope is an owner/admin action
//
// `PATCH /api/workspaces/[id]` requires owner or admin to write
// `workspaces.draft_editor_hidden`. The tool required only `manage:drafts`, so
// any member's key — or a prompt-injected model holding one — flipped a
// workspace-wide setting for every colleague through a path the dashboard
// deliberately gates. Inbox scope is unchanged: its blast radius is the
// caller's own mailbox, where "harder to change than the draft itself" would be
// the wrong trade.
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("a member cannot hide the card for the whole workspace", async () => {
  const { deps, hides } = fakeDeps({ role: "member" });
  const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "workspace" });
  assertEquals(out.result.isError, true);
  assertEquals(failureCode(out), "insufficient_role");
  assertEquals(out.logErrorCode, "insufficient_role");
  assertEquals(hides.length, 0, "nothing written for a member");
  const detail = String((out.result.structuredContent as any).receipt.detail);
  assert(detail.includes("for this inbox only"), "names the thing the member CAN do");
  assert(!detail.includes("scope:"), "in words a person reads, not argument names");
  // The model still gets the argument it needs, in `content`.
  assert(out.result.content[0].text.includes('scope:"inbox"'));
});

Deno.test("a member cannot un-hide it for the whole workspace either", async () => {
  // Both directions. Turning the card back on for everybody is as much a
  // decision about other people's screens as turning it off.
  const { deps, hides } = fakeDeps({ role: "member", workspaceHidden: true });
  const out = await runDraftEditorHide(deps, HIDE_CALLER, {
    scope: "workspace",
    hidden: false,
  });
  assertEquals(failureCode(out), "insufficient_role");
  assertEquals(hides.length, 0);
});

Deno.test("a member can still hide and show the card for one inbox", async () => {
  for (const hidden of [true, false]) {
    const { deps, hides, gateReads } = fakeDeps({
      role: "member",
      inboxHidden: hidden === false,
    });
    const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "inbox", hidden });
    assertEquals(out.result.isError, false, `inbox scope, hidden:${hidden}`);
    assertEquals(hides[0].hidden, hidden);
    assert(!gateReads.includes("role"), "inbox scope must not cost a role lookup");
  }
});

Deno.test("owners and admins may change the workspace setting", async () => {
  for (const role of ["owner", "admin"]) {
    const { deps, hides } = fakeDeps({ role });
    const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope: "workspace" });
    assertEquals(out.result.isError, false, role);
    assertEquals(hides[0].scope, "workspace");
  }
});

Deno.test("an unknowable role is refused, not waved through", async () => {
  // `api_keys.created_by` is nullable, and a role lookup can fail. Neither is a
  // reason to let a key change a setting for everybody in the workspace.
  const noUser = fakeDeps();
  const out = await runDraftEditorHide(noUser.deps, { ...HIDE_CALLER, user_id: null }, {
    scope: "workspace",
  });
  assertEquals(failureCode(out), "insufficient_role");
  assertEquals(noUser.hides.length, 0);

  const noRole = fakeDeps({ role: null });
  const out2 = await runDraftEditorHide(noRole.deps, HIDE_CALLER, { scope: "workspace" });
  assertEquals(failureCode(out2), "insufficient_role");
  assertEquals(noRole.hides.length, 0);
});

// ═══════════════════════════════════════════════════════════════════════════
// 9. A line-ending-only body is not a body edit
//
// A `<textarea>` hands its value back as CRLF whatever went in, so a card that
// re-sent an untouched body produced a "changed" body_text. The HTML part was
// then regenerated from `plainTextBodyToHtml` — destroying a rich HTML part —
// and on IMAP the save moved the draft id. Confirmed against production.
// ═══════════════════════════════════════════════════════════════════════════

const RICH_HTML = '<div dir="ltr">Here they are.<br><img src="cid:logo"></div>';

function storedWithHtml(bodyText: string): ProviderDraft {
  return {
    subject: "Quarterly numbers",
    to: ["a@x.com"],
    cc: [],
    bcc: [],
    bodyText,
    bodyHtml: RICH_HTML,
    attachments: [],
  };
}

Deno.test("a CRLF-only difference preserves the stored HTML part", async () => {
  const { deps, writes } = fakeDeps({ stored: storedWithHtml("Line one\nLine two\n") });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "Line one\r\nLine two\r\n",
  });
  assertEquals(out.result.isError, false);
  // Nothing differs from what is stored, so nothing is written at all: the
  // HTML part is untouched and, on IMAP, the draft keeps its id.
  assertEquals(writes.length, 0);
  const draft = (out.result.structuredContent as any).draft;
  assertEquals(draft.body.html, RICH_HTML, "a line-ending-only body must not regenerate the HTML part");
  assertEquals(draft.draft_id, "Drafts:2");
});

Deno.test("a lone-CR difference is not a body edit either", async () => {
  const { deps, writes } = fakeDeps({ stored: storedWithHtml("Line one\nLine two") });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "Line one\rLine two",
    subject: "A new subject",
  });
  assertEquals(out.result.isError, false);
  assertEquals(writes.length, 1, "the subject did change");
  assertEquals(writes[0].params.htmlBody, RICH_HTML);
});

Deno.test("a GENUINE body edit still regenerates the HTML part", async () => {
  // The narrowness is the point. Regenerating on a real edit is contract §6 and
  // §8's deliberate trade — the 2026-09-09 `approval_update` bug, where the
  // recipient read the sentence the reviewer had replaced — and this fix must
  // not have softened it by a single character.
  const { deps, writes } = fakeDeps({ stored: storedWithHtml("Line one\nLine two\n") });
  await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "Line one\r\nLine three\r\n",
  });
  // RICH_HTML carries an image and does not say what the text says, so the
  // edit cannot be made inside it and it is not regenerated either: it is
  // dropped, and the card is told (section 11). Either way the stale wording
  // never survives in an HTML part.
  assertEquals(writes[0].params.htmlBody, undefined, "a real edit must own the HTML part");
  assertEquals(writes[0].params.body, "Line one\r\nLine three\r\n");
});

Deno.test("a subject-only save leaves both body parts exactly as stored", async () => {
  const { deps, writes } = fakeDeps({ stored: storedWithHtml("Line one\nLine two\n") });
  await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", subject: "New subject" });
  assertEquals(writes[0].params.htmlBody, RICH_HTML);
  assertEquals(writes[0].params.body, "Line one\nLine two\n");
});

Deno.test("normalizeLineEndings folds CRLF and lone CR, and nothing else", () => {
  assertEquals(normalizeLineEndings("a\r\nb\rc\nd"), "a\nb\nc\nd");
  // A trailing-whitespace or spacing difference is a REAL edit: folding it
  // would call a genuine change a no-op and leave a stale HTML part behind.
  assertEquals(normalizeLineEndings("a b"), "a b");
  assertEquals(normalizeLineEndings("a b "), "a b ");
});

// ═══════════════════════════════════════════════════════════════════════════
// 10. A CLEARED body is an edit, and `null` is not `""`
//
// The comparison above was written against `stored.body_text ?? ""`, and that
// coalesce reopened the hole the regeneration rule exists to close. A draft with
// NO text part and an HTML part stores `body_text: null`; the card renders that
// as an empty textarea; a person who types and deletes back to empty sends
// `body_text: ""`. `"" !== ""` is false, so it was classified as an OMITTED body
// and the stored rich HTML was carried through untouched — the user cleared the
// message and it still went out carrying the original wording in the text/html
// part most clients render. A regression from the `typeof bodyText === "string"`
// test the line-ending fix replaced, which got this case right.
// ═══════════════════════════════════════════════════════════════════════════

/** An HTML-only draft: a real shape, and the one the bug needs. */
function storedHtmlOnly(): ProviderDraft {
  return {
    subject: "Quarterly numbers",
    to: ["a@x.com"],
    cc: [],
    bcc: [],
    bodyText: null,
    bodyHtml: RICH_HTML,
    attachments: [],
  };
}

Deno.test("clearing the body of an HTML-only draft drops the stored HTML", async () => {
  const { deps, writes } = fakeDeps({ stored: storedHtmlOnly() });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "",
  });
  assertEquals(out.result.isError, false);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].params.body, "", "the text part is what the user left");
  assert(
    writes[0].params.htmlBody !== RICH_HTML,
    "the cleared body must NOT keep sending the wording the user deleted",
  );
  // An empty regeneration is dropped rather than written as an empty
  // `text/html` part: a cleared body should leave a message with no HTML part.
  assertEquals(writes[0].params.htmlBody, undefined);
});

Deno.test("writing a body into an HTML-only draft owns the HTML part too", async () => {
  // The same `null` vs `""` distinction, in the direction that is easy to get
  // right by accident. Pinned so a "fix" that special-cases only the empty
  // string cannot pass.
  const { deps, writes } = fakeDeps({ stored: storedHtmlOnly() });
  await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "Replaced entirely.",
  });
  // The stored part is formatted (an image), so it is dropped, never kept
  // saying the old words and never regenerated to pass for the original.
  assertEquals(writes[0].params.htmlBody, undefined, "nothing of the part it replaced");
  assertEquals(writes[0].params.body, "Replaced entirely.");
});

Deno.test("an omitted body_text still leaves an HTML-only draft untouched", async () => {
  // The boundary of the rule above: `null` vs `""` matters only when the caller
  // SENT a body. A subject-only save on the same draft must keep the rich part,
  // or every metadata edit would flatten the message.
  const { deps, writes } = fakeDeps({ stored: storedHtmlOnly() });
  await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", subject: "New subject" });
  assertEquals(writes[0].params.htmlBody, RICH_HTML);
});

Deno.test("an EMPTY stored text part is the same as none, so clearing still drops the HTML", async () => {
  // The other half of the `null` vs `""` bug, and the half the first fix left
  // open. `null` is not the only way a draft arrives with no usable text part:
  // `mime.ts` sets `out.text = decodeCharset(bytes, charset)` for a text/plain
  // part that is PRESENT and EMPTY, so a multipart/alternative with an empty
  // text part parses to `""`, not `null`. Verified 2026-09-17 against a message
  // this server itself builds: `draft{action:"create", body:"",
  // html_body:"<p>…</p>"}` reads back as `body_text: ""`.
  //
  // With the condition written as `stored.body_text === null`, such a draft
  // compared `"" !== ""` — false — so an explicit clear was classified as an
  // OMITTED body and the stored rich HTML was carried through untouched. Same
  // harm as the `?? ""` bug: the user deletes the message and it still goes out
  // carrying the original wording in the text/html part most clients render.
  //
  // The card cannot trigger it (`DraftEditor.tsx` makes an untouched empty
  // textarea produce an empty patch), so only a direct tool call reaches it —
  // but the invariant the comment states is "a stored draft with no text part
  // has nothing for a supplied body to be equal to", and an empty text part is
  // no text part.
  const { deps, writes } = fakeDeps({
    stored: { ...storedHtmlOnly(), bodyText: "" },
  });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "",
  });
  assertEquals(out.result.isError, false);
  assertEquals(writes[0].params.body, "");
  assert(
    writes[0].params.htmlBody !== RICH_HTML,
    "an empty stored text part must not make an explicit clear a no-op",
  );
  assertEquals(writes[0].params.htmlBody, undefined);
});

Deno.test("an empty stored text part does not make every save an edit", async () => {
  // The boundary, so the fix above cannot be a blanket "always regenerate".
  // A subject-only save on the same draft still sends no body, so the rich part
  // survives exactly as it does for a `null` text part.
  const { deps, writes } = fakeDeps({
    stored: { ...storedHtmlOnly(), bodyText: "" },
  });
  await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", subject: "New subject" });
  assertEquals(writes[0].params.htmlBody, RICH_HTML);
});

Deno.test("clearing the body of a TEXT draft is an edit too", async () => {
  // Same harm, the ordinary shape: a draft with both parts, emptied. `"" !==
  // "Line one\n..."` so this one was already caught — pinned because the fix
  // touches the expression that decides it.
  const { deps, writes } = fakeDeps({ stored: storedWithHtml("Line one\nLine two\n") });
  await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", body_text: "" });
  assertEquals(writes[0].params.body, "");
  assertEquals(writes[0].params.htmlBody, undefined, "no stale HTML, and no empty HTML part");
});

// ═══════════════════════════════════════════════════════════════════════════
// 11. draft_read is a plain read when there is no editor (2026-10-02)
//
// The defect: the tool is listed for every key with `manage:drafts`, and with
// the drafts gate shut it carries no `_meta.ui`, so a model sees an ordinary
// tool that reads one draft. It is also the ONLY one, since `draft_list` and
// the draft writes return no body. Every such call was refused with
// `draft_editor_disabled`: 174 calls from 29 customer workspaces, 0 answered.
//
// What is pinned here:
//
//   * no editor (not rolled out, or hidden at either grain) -> the whole
//     draft, as one plain object in BOTH channels, on all three providers;
//   * every guard that is not about the editor still refuses, with the code it
//     always had: scopes, the inbox allowlist, a missing draft, a provider
//     failure;
//   * the payload is not an envelope (a restoring card must not be able to
//     render an editor from it) and is marked and neutralised like a read;
//   * a rolled-out workspace is untouched: same envelope, same body-free line;
//   * `draft_editor_save` is exactly as gated as it was.
// ═══════════════════════════════════════════════════════════════════════════

/** The three ways there is no editor for a call. One behaviour for all of them. */
const NO_EDITOR: Array<[string, Parameters<typeof fakeDeps>[0]]> = [
  ["workspace not rolled out", { enabled: false }],
  ["workspace opt-out", { workspaceHidden: true }],
  ["inbox opt-out", { inboxHidden: true }],
];

const REPLY_DRAFT: ProviderDraft = {
  subject: "Re: Invoice 1042",
  to: ["Billing <billing@example.com>"],
  cc: ["ops@example.com"],
  bcc: ["archive@example.com"],
  inReplyTo: "<original-1042@example.com>",
  references: "<original-1042@example.com>",
  bodyText: "Thanks, paid today.\n\n> Please settle invoice 1042 by Friday.",
  bodyHtml: null,
  attachments: [{ filename: "receipt.pdf", mime_type: "application/pdf", size_bytes: 20480 }],
};

Deno.test("no editor: draft_read returns the whole draft as a plain read, on every provider", async () => {
  const providers: Array<[string, DraftEditorProviderInbox, string]> = [
    ["imap", IMAP_INBOX, "Drafts:2"],
    // Gmail is the provider this matters most on: a Gmail draft id is not a
    // message id, so `email_read` cannot reach the body and this is the only
    // read there is.
    ["gmail", GMAIL_INBOX, "r-8842310947721"],
    ["outlook", OUTLOOK_INBOX, "AAMkAGI2TG93AAA="],
  ];
  for (const [provider, inbox, draftId] of providers) {
    const { deps, reads, writes } = fakeDeps({ enabled: false, inbox, stored: REPLY_DRAFT });
    const out = await runDraftRead(deps, caller(), { draft_id: draftId });

    assertEquals(out.result.isError, false, provider);
    assertEquals(out.logStatus, "success", provider);
    assertEquals(out.logErrorCode, null, provider);
    // Deep-equal on the WHOLE object: a key added later has to be added here on
    // purpose, and a key lost fails loudly.
    assertEquals(
      out.result.structuredContent,
      {
        draft_id: draftId,
        inbox_id: inbox.id,
        to: ["Billing <billing@example.com>"],
        cc: ["ops@example.com"],
        bcc: ["archive@example.com"],
        subject: "Re: Invoice 1042",
        body_text: "Thanks, paid today.\n\n> Please settle invoice 1042 by Friday.",
        body_truncated: false,
        attachments: [{ filename: "receipt.pdf", size_bytes: 20480, mime_type: "application/pdf" }],
        attachment_count: 1,
        signature_embedded: false,
        threaded: true,
        untrusted_content: true,
      },
      provider,
    );
    // The model's channel carries the same object, body included. That is the
    // point of the fix: with no card there is nowhere else for it to be read.
    assertEquals(out.result.content.length, 1, provider);
    assertEquals(
      JSON.parse(out.result.content[0].text),
      out.result.structuredContent,
      `${provider}: content and structuredContent must be one object`,
    );
    assert(out.result.content[0].text.includes("Thanks, paid today."), provider);
    // A read: exactly one provider fetch, for the id that was asked for.
    assertEquals(reads, [draftId], provider);
    assertEquals(writes.length, 0, provider);
    // No `_meta` on the result, so nothing asks a host to mount a card for it.
    assert(!("_meta" in (out.result as Record<string, unknown>)), provider);
  }
});

Deno.test("no editor: the three states answer identically", async () => {
  const bodies: string[] = [];
  for (const [state, options] of NO_EDITOR) {
    const { deps } = fakeDeps({ ...options, stored: REPLY_DRAFT });
    const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
    assertEquals(out.result.isError, false, state);
    assertEquals(out.logStatus, "success", state);
    bodies.push(JSON.stringify(out.result));
  }
  // Not rolled out and switched off are different facts about the EDITOR. To a
  // caller that only wants to read a draft they are the same fact: no card.
  assertEquals(new Set(bodies).size, 1, "the three no-editor states must not differ");
});

Deno.test("no editor: the plain read is not an envelope", async () => {
  // What a restoring card does with this is decided by one predicate in
  // apps/mcp-app (`isEnvelope`: a string `schema_version` AND a string `card`),
  // with `claimsToBeOurs` (the mere presence of `schema_version`) deciding
  // between "not ours, stay quiet" and "ours and broken, complain". Neither key
  // may appear, in either channel, or the card stops treating this as foreign.
  for (const [state, options] of NO_EDITOR) {
    const { deps } = fakeDeps(options);
    const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
    const sc = out.result.structuredContent as Record<string, unknown>;
    const text = JSON.parse(out.result.content[0].text) as Record<string, unknown>;
    for (const channel of [sc, text]) {
      for (
        const key of [
          "schema_version",
          "card",
          "state",
          "dashboard_url",
          "draft",
          "receipt",
          "provider",
          "actor",
          "_meta",
          "_stub",
        ]
      ) {
        assert(!(key in channel), `${state}: the plain read must not carry ${key}`);
      }
    }
    // And it never claims a person or the editor wrote anything.
    assert(!out.result.content[0].text.includes("draft editor"), state);
  }
});

Deno.test("no editor: a key without read:email is refused exactly as before", async () => {
  for (const [state, options] of NO_EDITOR) {
    const { deps, reads } = fakeDeps(options);
    const denied = await runDraftRead(deps, caller({ scopes: ["manage:drafts"] }), {
      draft_id: "Drafts:2",
    });
    assertEquals(denied.result.isError, true, state);
    assertEquals(failureCode(denied), "insufficient_scope", state);
    assertEquals(denied.logErrorCode, "scope_denied", state);
    assert(denied.result.content[0].text.includes("'read:email'"), state);
    assertEquals(reads.length, 0, `${state}: refused before the provider was asked`);

    // And the other half: `read:email` alone is not enough to read a draft.
    const drafts = fakeDeps(options);
    const noDrafts = await runDraftRead(drafts.deps, caller({ scopes: ["read:email"] }), {
      draft_id: "Drafts:2",
    });
    assertEquals(failureCode(noDrafts), "insufficient_scope", state);
    assertEquals(noDrafts.logErrorCode, "scope_denied", state);
    assertEquals(drafts.reads.length, 0, state);
  }
});

Deno.test("no editor: a key restricted to other inboxes cannot read the draft", async () => {
  // `resolveInbox` IS the allowlist (index.ts#resolveInboxArg applies the
  // workspace filter and the key's `inbox_ids`), so a key that may not reach
  // the inbox arrives here as a failed resolve. The plain read must not have
  // moved in front of it.
  for (const [state, options] of NO_EDITOR) {
    const { deps, reads } = fakeDeps({ ...options, resolveFails: true });
    const out = await runDraftRead(
      deps,
      caller({ inbox_ids: ["8f1f2a3c-0000-4000-8000-0000000000ff"] }),
      { inbox_id: IMAP_INBOX.id, draft_id: "Drafts:2" },
    );
    assertEquals(out.result.isError, true, state);
    assertEquals(failureCode(out), "inbox_not_found", state);
    assertEquals(out.logErrorCode, "inbox_not_found", state);
    assertEquals(reads.length, 0, `${state}: no draft may be fetched for an unreachable inbox`);
    assert(!JSON.stringify(out.result).includes("Here they are."), state);
    // Byte-identical to the rolled-out refusal, so the rollout state of a
    // workspace cannot be read off an inbox the key cannot reach.
    const rolledOut = fakeDeps({ resolveFails: true });
    const same = await runDraftRead(
      rolledOut.deps,
      caller({ inbox_ids: ["8f1f2a3c-0000-4000-8000-0000000000ff"] }),
      { inbox_id: IMAP_INBOX.id, draft_id: "Drafts:2" },
    );
    assertEquals(JSON.stringify(out.result), JSON.stringify(same.result), state);
  }
});

Deno.test("no editor: an unknown draft id is the existing not-found, and a provider failure is too", async () => {
  for (const [state, options] of NO_EDITOR) {
    const missing = fakeDeps({ ...options, stored: null });
    const out = await runDraftRead(missing.deps, caller(), { draft_id: "Drafts:99" });
    assertEquals(out.result.isError, true, state);
    assertEquals(failureCode(out), "draft_not_found", state);
    assertEquals(out.logErrorCode, "draft_not_found", state);
    // The same bytes a rolled-out workspace gets for the same miss.
    const rolledOut = fakeDeps({ stored: null });
    const same = await runDraftRead(rolledOut.deps, caller(), { draft_id: "Drafts:99" });
    assertEquals(JSON.stringify(out.result), JSON.stringify(same.result), state);

    const broken = fakeDeps({ ...options, throwOnRead: true });
    const failed = await runDraftRead(broken.deps, caller(), { draft_id: "Drafts:2" });
    assertEquals(failed.result.isError, true, state);
    assertEquals(failureCode(failed), "provider_error", state);
    assertEquals(failed.logErrorCode, "provider_error", state);

    const blank = fakeDeps(options);
    const invalid = await runDraftRead(blank.deps, caller(), { draft_id: "   " });
    assertEquals(failureCode(invalid), "invalid_arguments", state);
    assertEquals(blank.reads.length, 0, state);
  }
});

Deno.test("no editor: a long body is clipped at 64 KB and says so", async () => {
  // Multi-byte on purpose: the clip is in BYTES and must not cut a character
  // in half. One "a" then 40,000 x "æ" (2 bytes each) puts the 64 KB mark in
  // the middle of a character.
  const long = "a" + "æ".repeat(40_000);
  const { deps } = fakeDeps({
    enabled: false,
    stored: { ...REPLY_DRAFT, bodyText: long, attachments: [] },
  });
  const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  const sc = out.result.structuredContent as Record<string, any>;
  assertEquals(sc.body_truncated, true);
  assertEquals(sc.body_total_chars, long.length);
  const bytes = new TextEncoder().encode(sc.body_text as string).length;
  assert(bytes <= 64 * 1024, `clipped body is ${bytes} bytes`);
  assert(bytes > 64 * 1024 - 4, "and it is clipped AT the limit, not far short of it");
  assert(!(sc.body_text as string).includes("�"), "no half character at the cut");
  assert(long.startsWith(sc.body_text as string), "the clip is a prefix of the stored body");
  // The same clip the envelope applies, so the two paths cannot disagree.
  assertEquals(sc.body_text, clipDraftBody(long).value);

  // A short body carries no total: the field appears only when it says something.
  const short = fakeDeps({ enabled: false });
  const small = (await runDraftRead(short.deps, caller(), { draft_id: "Drafts:2" })).result
    .structuredContent as Record<string, unknown>;
  assertEquals(small.body_truncated, false);
  assert(!("body_total_chars" in small));
});

Deno.test("no editor: the result is marked untrusted and its short fields are neutralised", async () => {
  // A reply draft is `Re: <a stranger's subject>`, addressed with the display
  // name off that stranger's From header, and may carry their filename.
  const { deps } = fakeDeps({
    enabled: false,
    stored: {
      subject: "Re: invoice‮ attached",
      to: ["Pay​ments <pay@example.com>"],
      cc: ["c⁦c@example.com"],
      bcc: ["b‍cc@example.com"],
      bodyText: "שלום‏, the quoted text keeps its marks‮.",
      bodyHtml: null,
      attachments: [{ filename: "invoice‮fdp.exe", mime_type: "application/​pdf", size_bytes: 1 }],
    },
  });
  const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  const sc = out.result.structuredContent as Record<string, any>;
  assertEquals(sc.untrusted_content, true);
  assertEquals(sc.subject, "Re: invoice attached");
  assertEquals(sc.to, ["Payments <pay@example.com>"]);
  assertEquals(sc.cc, ["cc@example.com"]);
  assertEquals(sc.bcc, ["bcc@example.com"]);
  assertEquals(sc.attachments[0].filename, "invoicefdp.exe");
  assertEquals(sc.attachments[0].mime_type, "application/pdf");
  // The body is NOT neutralised, exactly as on `email_read`: bidi marks are
  // legitimate in right-to-left prose. The marker is the mitigation.
  assertEquals(sc.body_text, "שלום‏, the quoted text keeps its marks‮.");
  // The marker reaches the model's channel as well as the structured one.
  assertEquals(JSON.parse(out.result.content[0].text).untrusted_content, true);
  // Nothing in the result tells a model what to do next.
  assert(!/\byou (should|must)\b/i.test(out.result.content[0].text));

  // An EMPTY draft is marked too. A marker that appears only when there is
  // data teaches a client that its absence means trusted.
  const empty = fakeDeps({
    enabled: false,
    stored: { subject: "", to: [], cc: [], bcc: [], bodyText: null, bodyHtml: null, attachments: [] },
  });
  const blank = (await runDraftRead(empty.deps, caller(), { draft_id: "Drafts:2" })).result
    .structuredContent as Record<string, unknown>;
  assertEquals(blank.untrusted_content, true);
  assertEquals(blank.body_text, null);
  assertEquals(blank.threaded, false);
});

Deno.test("no editor: attachments are metadata only, and an HTML-only draft still reads as text", async () => {
  const many = Array.from({ length: 30 }, (_, i) => ({
    filename: `file-${i}.txt`,
    mime_type: "text/plain",
    size_bytes: i,
  }));
  const { deps } = fakeDeps({
    enabled: false,
    inbox: OUTLOOK_INBOX,
    stored: {
      subject: "Notes",
      to: ["a@example.com"],
      cc: [],
      bcc: [],
      bodyText: "",
      bodyHtml: "<p>Hello <b>there</b></p><script>alert(1)</script>",
      attachments: many,
    },
  });
  const sc = (await runDraftRead(deps, caller(), { draft_id: "AAMkAGI2TG93AAA=" })).result
    .structuredContent as Record<string, any>;
  // The same rule `email_read` uses (`preferredBodyText`): an empty text part
  // next to an HTML part is read from the HTML.
  assertEquals(sc.body_text, "Hello there");
  // The HTML part itself is never returned: no key for it at all.
  assert(!("body_html" in sc));
  assert(!JSON.stringify(sc).includes("<script>"));
  // Names, sizes and types. Never bytes, and the list is bounded.
  assertEquals(sc.attachments.length, 25);
  assertEquals(sc.attachment_count, 30);
  for (const entry of sc.attachments) {
    assertEquals(Object.keys(entry).sort(), ["filename", "mime_type", "size_bytes"]);
  }
});

Deno.test("no editor: signature_embedded reports the stored signature", async () => {
  // `draft{action:"update"}` embeds the signature again on every call, so
  // whether the text already carries one is a fact the caller cannot see.
  const { deps } = fakeDeps({
    enabled: false,
    stored: {
      subject: "Hi",
      to: ["a@example.com"],
      cc: [],
      bcc: [],
      bodyText: "Hello.\n\n--\nAsgeir, MCPEmails",
      bodyHtml: null,
      attachments: [],
    },
  });
  const sc = (await runDraftRead(deps, caller(), { draft_id: "Drafts:2" })).result
    .structuredContent as Record<string, unknown>;
  assertEquals(sc.signature_embedded, true);
  assertEquals(sc.threaded, false);
});

Deno.test("buildPlainDraftRead is pure and agrees with what runDraftRead returns", async () => {
  const { deps } = fakeDeps({ enabled: false, stored: REPLY_DRAFT });
  const stored = await readStoredDraft(deps, IMAP_INBOX, "Drafts:2");
  const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  assertEquals(out.result.structuredContent, buildPlainDraftRead(stored!, IMAP_INBOX));
});

Deno.test("editor on: draft_read returns the card envelope, inline and on v1, and the plain read as content", async () => {
  const { deps } = fakeDeps({ stored: REPLY_DRAFT });
  const out = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  assertEquals(out.result.isError, false);

  // The envelope is exactly what the builder produces for a read, modulo the
  // one field stamped at response time.
  const stored = await readStoredDraft(deps, IMAP_INBOX, "Drafts:2");
  const sc = out.result.structuredContent as Record<string, any>;
  const expected = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: { ...stored!, last_saved_at: sc.draft.last_saved_at },
    inbox: IMAP_INBOX,
    origin: "read",
    // No lineage in this fake, so nobody is named as the last writer.
    lastSavedBy: null,
    canSend: true,
  });
  // ...plus ONE top-level key: `untrusted_content: true`. This object carries
  // a subject, recipients and a body that quote a third party, and some hosts
  // show `structuredContent` to the model, so it is marked like every other
  // read. The builder itself does not add it (a draft write merges its own
  // payload's flag over the envelope and the key sets must stay disjoint).
  assertEquals(sc, { ...expected, untrusted_content: true });
  assert(!("untrusted_content" in expected), "the builder's envelope stays flag-free");
  assertEquals(sc.untrusted_content, true);
  assertEquals(sc.schema_version, "review-card-v1");
  assertEquals(sc.card, "draft_editor");
  assertEquals(sc.draft.body.text, REPLY_DRAFT.bodyText);
  // Still an envelope by the card's own test (`isEnvelope`: two string keys,
  // extras ignored), so the flag cannot stop it rendering.
  assert(typeof sc.schema_version === "string" && typeof sc.card === "string");
  // None of the plain read's OTHER keys leaked into the envelope.
  for (const key of ["body_text", "inbox_id", "attachment_count"]) {
    assert(!(key in sc), `the envelope must not carry ${key}`);
  }

  // Inline, not deferred: this is the read a card falls back to, and the one
  // every bundle already shipped understands.
  assert(!("deferred" in sc.draft.body));
  assertEquals((out.result as Record<string, unknown>)._meta, undefined);

  // The model-visible half (contract B, 2026-10-13): the JSON of the plain
  // read, byte for byte what the same call returns with no editor.
  assertEquals(out.result.content.length, 1);
  assertEquals(
    out.result.content[0].text,
    JSON.stringify(buildPlainDraftRead(stored!, IMAP_INBOX)),
  );
  const off = fakeDeps({ enabled: false, stored: REPLY_DRAFT });
  const plain = await runDraftRead(off.deps, caller(), { draft_id: "Drafts:2" });
  assertEquals(out.result.content, plain.result.content, "content is the same in both gate states");
  const model = JSON.parse(out.result.content[0].text);
  assertEquals(model.untrusted_content, true);
  assertEquals(model.body_text, REPLY_DRAFT.bodyText);
});

Deno.test("draft_editor_save is exactly as gated as it was", async () => {
  const expected: Record<string, string> = {
    "workspace not rolled out": "draft_editor_disabled",
    "workspace opt-out": "draft_editor_hidden",
    "inbox opt-out": "draft_editor_hidden",
  };
  for (const [state, options] of NO_EDITOR) {
    const { deps, reads, writes } = fakeDeps(options);
    const out = await runDraftEditorSave(deps, caller(), {
      draft_id: "Drafts:2",
      body_text: "Rewritten.",
    });
    assertEquals(out.result.isError, true, state);
    assertEquals(failureCode(out), expected[state], state);
    assertEquals(out.logErrorCode, expected[state], state);
    assertEquals(writes.length, 0, `${state}: a gated save writes nothing`);
    assertEquals(reads.length, 0, `${state}: and reads nothing either`);
  }
});

Deno.test("draft_read's advertised surface reads as a plain read and keeps its contract", () => {
  const read = DRAFT_EDITOR_TOOL_DEFINITIONS.find((d) => d.name === "draft_read")!;
  // The name and the input schema are cached by clients at connect time.
  assertEquals(read.inputSchema, {
    type: "object",
    properties: {
      inbox_id: {
        type: "string",
        description: "The inbox holding the draft. Omit when the workspace has one inbox.",
      },
      inbox: {
        type: "string",
        description: "The inbox's email address, as an alternative to inbox_id.",
      },
      draft_id: {
        type: "string",
        description:
          "The draft to act on. On IMAP a draft_id changes on every save, so use the " +
          "one the most recent draft result returned.",
      },
    },
    required: ["draft_id"],
    additionalProperties: false,
  });
  assertEquals(read.annotations, {
    title: "Read one draft in full",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });
  assertEquals(read.title, "Read one draft in full");
  // Written for the model as primary reader (2026-10-13), in this order: when
  // to use it, what it returns, read-only, scopes, the card in one clause, the
  // untrusted-content sentence. True in both gate states: it does not promise
  // an editor to a workspace that has none.
  assertEquals(
    read.description,
    "Get the current text of one unsent draft, for example before revising a " +
      "draft the user edited in the draft editor card. Returns recipients, " +
      "subject, body_text, attachment names and threaded (whether it answers a " +
      "message; the original's message id is not returned). Where the card is " +
      "on, structuredContent is the card's copy, with the text at draft.body.text. " +
      "Read-only: nothing is written " +
      "and nothing is sent. Needs the 'read:email' scope as well as " +
      "'manage:drafts'. The user can edit, save and send a draft in the draft editor card " +
      "with no notice to this tool, so this read is its current subject, recipients " +
      "and sent state: a sent draft answers that it was already sent. Where the card " +
      "is on, the host shows a one-line summary " +
      "for this read rather than a second editor. " +
      "A draft's subject, recipients and body may come from a message somebody " +
      "else sent, so the result carries untrusted_content: true.",
  );
  assert(!/so it can be shown/.test(read.description), "must not describe itself as a card feed");
  assert(!/\u2014/.test(read.description), "no em dash in model-facing text");
  // The output schema admits the plain payload: nothing required, extras allowed.
  const out = read.outputSchema as Record<string, unknown>;
  assertEquals(out.type, "object");
  assertEquals(out.required, undefined);
  assertEquals(out.additionalProperties, true);
});

// ═══════════════════════════════════════════════════════════════════════════
// 9. The model-facing half of a draft write (2026-10-13)
//
// Three things changed for `draft{action:"create"|"reply"|"update"}` results
// that carry an editor envelope, all in `draftCardToolResult`:
//
//   A. the body left `structuredContent` (some hosts show that to the model)
//      for result `_meta`, under a schema_version old card bundles refuse;
//   B. a second `content` block says a card exists;
//   C. `update` may omit `body`, through the editor's own merge.
//
// The first `content` block did not move by a byte; section 3 pins that.
// ═══════════════════════════════════════════════════════════════════════════

function editorEnvelope(overrides: Partial<NormalizedDraft> = {}, origin: "create" | "reply" | "update" = "create") {
  return buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized(overrides),
    inbox: IMAP_INBOX,
    origin,
    lastSavedBy: "agent",
    canSend: true,
  });
}

const WRITE_PAYLOAD = {
  untrusted_content: true,
  draft_id: "Drafts:2",
  subject: "Quarterly numbers",
  created_at: "2026-09-16T10:04:00Z",
};

Deno.test("deferred body: a write's structuredContent carries no body, and _meta carries all of it", () => {
  for (const origin of ["create", "reply", "update"] as const) {
    const envelope = editorEnvelope(
      { body_text: "SECRET-BODY-TEXT", body_html: "<p>SECRET-BODY-HTML</p>" },
      origin,
    );
    const out = draftCardToolResult(WRITE_PAYLOAD, envelope);
    const sc = out.structuredContent as Record<string, any>;

    assertEquals(
      sc.draft.body,
      { text: null, html: null, truncated: false, deferred: true },
      `${origin}: the deferred marker, exactly`,
    );
    const everything = JSON.stringify({ content: out.content, structuredContent: sc });
    assert(!everything.includes("SECRET-BODY-TEXT"), `${origin}: the text is in neither model channel`);
    assert(!everything.includes("SECRET-BODY-HTML"), `${origin}: nor is the HTML`);

    assertEquals(
      out._meta,
      {
        [DRAFT_BODY_META_KEY]: {
          text: "SECRET-BODY-TEXT",
          html: "<p>SECRET-BODY-HTML</p>",
          truncated: false,
        },
      },
      `${origin}: the whole body, and nothing else, under the one namespaced key`,
    );
    assertEquals(DRAFT_BODY_META_KEY, "mcpemails/draft_body");

    // Everything else the card renders is still where it was.
    assertEquals(sc.card, "draft_editor");
    assertEquals(sc.draft.origin, origin);
    assertEquals(sc.draft.subject, "Quarterly numbers");
    assertEquals(sc.draft.recipients.to, ["a@x.com"]);
    assertEquals(sc.draft_id, "Drafts:2", "the payload keys are untouched by the split");
    // The builder's own object was not mutated: the same envelope can still be
    // read inline by whoever built it.
    assertEquals((envelope.draft as any).body.text, "SECRET-BODY-TEXT");
    assertEquals(envelope.schema_version, "review-card-v1");
  }
});

Deno.test("deferred body: version is the one computed from the real body, so draft_read agrees with it", async () => {
  const stored: ProviderDraft = {
    subject: "Quarterly numbers",
    to: ["a@x.com"],
    cc: [],
    bcc: [],
    bodyText: "Here they are.",
    bodyHtml: null,
    attachments: [],
  };
  const inline = editorEnvelope();
  const deferred = draftCardToolResult(WRITE_PAYLOAD, inline).structuredContent as Record<string, any>;
  assertEquals(deferred.draft.version, (inline.draft as any).version);

  // A card that got no `_meta` calls draft_read. What it gets back has the same
  // version when nobody touched the draft, so it adopts the body without
  // treating it as a change.
  const { deps } = fakeDeps({ stored });
  const read = (await runDraftRead(deps, caller(), { draft_id: "Drafts:2" })).result
    .structuredContent as Record<string, any>;
  assertEquals(read.draft.version, deferred.draft.version);
  assertEquals(read.draft.body.text, "Here they are.");

  // And a different body is a different version: the hash did not collapse to
  // "no body" when the body was moved out.
  const other = draftCardToolResult(WRITE_PAYLOAD, editorEnvelope({ body_text: "Something else." }))
    .structuredContent as Record<string, any>;
  assert(other.draft.version !== deferred.draft.version);
});

Deno.test("deferred body: the clipped values and the truncated flag travel together", () => {
  const big = "é".repeat(40_000); // 80 KB of UTF-8, past the 64 KB clip
  const out = draftCardToolResult(WRITE_PAYLOAD, editorEnvelope({ body_text: big }));
  const sc = out.structuredContent as Record<string, any>;
  const meta = (out._meta as Record<string, any>)[DRAFT_BODY_META_KEY];
  assertEquals(sc.draft.body, { text: null, html: null, truncated: true, deferred: true });
  assertEquals(meta.truncated, true);
  assertEquals(meta.html, null);
  assertEquals(new TextEncoder().encode(meta.text).length, 64 * 1024, "the same clip as before");
  // An empty body is null in `_meta`, as it was inline.
  const empty = draftCardToolResult(WRITE_PAYLOAD, editorEnvelope({ body_text: "" }));
  assertEquals((empty._meta as Record<string, any>)[DRAFT_BODY_META_KEY], {
    text: null,
    html: null,
    truncated: false,
  });
});

Deno.test("deferred body: published under a schema_version no shipped card bundle accepts", () => {
  // THE COMPATIBILITY RULE. A bundle built before 2026-10-13 reads
  // `draft.body.text ?? ""` and would draw an editable EMPTY body from a
  // deferred envelope. Every such bundle refuses any version that is not
  // exactly "review-card-v1" and shows the dashboard link instead, so the
  // deferred envelope must not be v1. See DEFERRED_BODY_SCHEMA_VERSION.
  const sc = draftCardToolResult(WRITE_PAYLOAD, editorEnvelope()).structuredContent as Record<string, any>;
  assertEquals(sc.schema_version, DEFERRED_BODY_SCHEMA_VERSION);
  assertEquals(DEFERRED_BODY_SCHEMA_VERSION, "review-card-v2");
  assert(sc.schema_version !== "review-card-v1", "an old bundle must hit its version gate");
  // The way out an old bundle offers on that screen is still there.
  assertEquals(sc.dashboard_url, `${APP_URL}/dashboard`);
  // `deferred: true` and a non-v1 version always appear together. One without
  // the other is the unsafe pair.
  assertEquals(sc.draft.body.deferred, true);
});

Deno.test("deferred body: every envelope an old bundle CAN still receive stays inline and on v1", async () => {
  // draft_read and draft_editor_save are what an older card calls itself, and
  // the receipts are what send and delete flip it to. None of them changed.
  const { deps } = fakeDeps();
  const read = await runDraftRead(deps, caller(), { draft_id: "Drafts:2" });
  const save = await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", subject: "x" });
  for (const [name, out] of [["draft_read", read], ["draft_editor_save", save]] as const) {
    const sc = out.result.structuredContent as Record<string, any>;
    assertEquals(sc.schema_version, "review-card-v1", name);
    assertEquals(sc.draft.body.text, "Here they are.", `${name}: body inline`);
    assert(!("deferred" in sc.draft.body), `${name}: no deferred marker`);
    assertEquals((out.result as Record<string, unknown>)._meta, undefined, `${name}: no _meta`);
    assertEquals(out.result.content.length, 1, `${name}: one content block`);
  }
  // The save line is still the body-free summary.
  assert(save.result.content[0].text.startsWith("Draft saved. To "));
  // The id is a labelled handle at the end, never part of the sentence.
  assert(save.result.content[0].text.endsWith(' draft_id: "Drafts:3"'));
  assertEquals(save.result.content[0].text.split("Drafts:3").length, 2, "the id appears once");
  assert(!save.result.content[0].text.includes("Here they are."));

  const receipt = draftReceiptEnvelope({
    outcome: "sent",
    headline: "Sent",
    detail: "Delivered via IMAP + SMTP.",
    affected_count: 1,
    dashboard_url: `${APP_URL}/dashboard`,
    error_code: null,
  });
  const sent = draftCardToolResult({ draft_id: "Drafts:2", message_id: "m-1", sent_at: "t" }, receipt);
  assertEquals((sent.structuredContent as any).schema_version, "review-card-v1");
  assertEquals(sent._meta, undefined);
});

Deno.test("a key whose tool list had no card is told the card may not show, not that it is on screen", () => {
  const result = draftCardToolResult(WRITE_PAYLOAD, editorEnvelope(), false, false);
  assertEquals(result.content[1], { type: "text", text: DRAFT_CARD_UNLISTED_NOTICE });
  assertEquals((result.structuredContent as any).notes, [DRAFT_CARD_UNLISTED_NOTICE]);
  // The envelope still rides along, so a host that does draw it has its data.
  assertEquals((result.structuredContent as any).card, "draft_editor");
  assert(/new chat/.test(DRAFT_CARD_UNLISTED_NOTICE));
  assert(!DRAFT_CARD_UNLISTED_NOTICE.includes("is shown this draft"));
});

Deno.test("a card-envelope result says the card is on screen, on both channels; no envelope, no note", () => {
  const withCard = draftCardToolResult(WRITE_PAYLOAD, editorEnvelope());
  assertEquals(withCard.content.length, 2);
  // Block one is the payload JSON, byte for byte (contract §8).
  assertEquals(withCard.content[0], { type: "text", text: JSON.stringify(WRITE_PAYLOAD) });
  assertEquals(withCard.content[1], { type: "text", text: DRAFT_CARD_NOTICE });
  // And as a server note in the structured payload, which is the channel a
  // client with structured output reads instead of `content` (result-notes.ts).
  assertEquals((withCard.structuredContent as any).notes, [DRAFT_CARD_NOTICE]);
  assertEquals(
    DRAFT_CARD_NOTICE,
    "The user is shown this draft in an editable card in this chat now, where " +
      "they can change, save or send it. Do not paste the draft text back, do not " +
      "say the card is missing, and do not send the user to their mail client or " +
      "dashboard to see it. draft_read returns its current text.",
  );
  // 2026-10-25: the hedge is gone. "does not say whether this host displayed
  // the card" is what a model in Claude's Code tab read as "it did not".
  assert(!/whether/i.test(DRAFT_CARD_NOTICE), "no hedge about whether the card showed");
  assert(!DRAFT_CARD_NOTICE.includes("—"), "no em dash");

  // No envelope (gate off, hidden inbox): the result is exactly what it was
  // before the card existed. No note anywhere. (A failed build in a card-on
  // inbox is "unavailable" and says so; see the Outlook reply tests.)
  const without = draftCardToolResult(WRITE_PAYLOAD, null);
  assertEquals(without.content, [{ type: "text", text: JSON.stringify(WRITE_PAYLOAD) }]);
  assertEquals(without.structuredContent, WRITE_PAYLOAD);
  assertEquals("notes" in without.structuredContent, false);
  assertEquals("_meta" in without, false);

  // A receipt is an envelope, but not an editor: send and delete get no notice.
  const receipt = draftReceiptEnvelope({
    outcome: "discarded",
    headline: "Discarded. Nothing was sent.",
    detail: "The draft was removed from Drafts without being sent.",
    affected_count: 1,
    dashboard_url: `${APP_URL}/dashboard`,
    error_code: null,
  });
  const deleted = draftCardToolResult({ draft_id: "Drafts:2", deleted: true }, receipt);
  assertEquals(deleted.content.length, 1);
  assertEquals("notes" in deleted.structuredContent, false);
  assertEquals("_meta" in deleted, false);
});

// ── C. `draft{action:"update"}` without `body` ─────────────────────────────

const SIGNED_REPLY: ProviderDraft = {
  subject: "Re: Invoice 1042",
  to: ["billing@example.com"],
  cc: ["ops@example.com"],
  bcc: [],
  threadId: "t-1042",
  inReplyTo: "<original-1042@example.com>",
  references: "<root@example.com> <original-1042@example.com>",
  // Text the USER typed in the card after the model wrote the draft, with the
  // inbox signature already on it, CRLF line endings and trailing whitespace:
  // everything a "helpful" rewrite would normalise.
  bodyText: "Edited by the user.\r\n\r\n--\nAsgeir, MCPEmails  \n",
  bodyHtml: "<p>Edited by the user.</p><p><b>Asgeir</b>, MCPEmails</p>",
  attachments: [],
};

Deno.test("body-less update: the stored body text and HTML are handed back unchanged, with threading", async () => {
  const { deps, writes, reads } = fakeDeps({ stored: SIGNED_REPLY });
  const out = await applyDraftPatch(deps, IMAP_INBOX, "Drafts:2", { subject: "Re: Invoice 1042 (paid)" });
  assert(out.ok);
  assertEquals(reads, ["Drafts:2"], "one read of the stored draft");
  assertEquals(writes.length, 1);
  assertEquals(writes[0].draftId, "Drafts:2");
  assertEquals(writes[0].params, {
    to: ["billing@example.com"],
    cc: ["ops@example.com"],
    bcc: [],
    subject: "Re: Invoice 1042 (paid)",
    body: SIGNED_REPLY.bodyText as string,
    htmlBody: SIGNED_REPLY.bodyHtml as string,
    threadId: "t-1042",
    inReplyTo: "<original-1042@example.com>",
    references: "<root@example.com> <original-1042@example.com>",
    replyTo: undefined,
    // Nothing but the subject was supplied, so no recipient list may be
    // cleared by this write.
    explicitRecipients: { to: false, cc: false, bcc: false },
  });
  if (out.ok) {
    assertEquals(out.saved.draft_id, "Drafts:3", "the id the provider returned, not the one passed in");
    assertEquals(out.saved.subject, "Re: Invoice 1042 (paid)");
    assertEquals(out.saved.body_text, SIGNED_REPLY.bodyText);
    assertEquals(out.saved.in_reply_to_header, "<original-1042@example.com>");
  }
});

Deno.test("body-less update: no signature is applied, so one already in the text is not doubled", async () => {
  // IMAP_INBOX has `signature_enabled: true` and this exact signature text. A
  // full-body update embeds it; this path must not, or every recipient change
  // would add another copy to a draft that `send` transmits verbatim.
  const { deps, writes } = fakeDeps({ stored: SIGNED_REPLY });
  const out = await applyDraftPatch(deps, IMAP_INBOX, "Drafts:2", { to: ["new@example.com"], cc: [] });
  assert(out.ok);
  const written = writes[0].params.body;
  assertEquals(written, SIGNED_REPLY.bodyText);
  assertEquals(written.split("Asgeir, MCPEmails").length - 1, 1, "exactly one signature");
  assertEquals(writes[0].params.to, ["new@example.com"]);
  assertEquals(writes[0].params.cc, [], "an explicit [] clears; an omitted list is kept");
  assertEquals(writes[0].params.bcc, []);
  assertEquals(writes[0].params.subject, "Re: Invoice 1042", "an omitted subject is kept");
  if (out.ok) assertEquals(out.saved.signature_embedded, true);
});

Deno.test("body-less update: it is the editor's merge, so it refuses what the editor refuses", async () => {
  const WITH_FILE: ProviderDraft = {
    ...SIGNED_REPLY,
    attachments: [{ filename: "q3.pdf", size_bytes: 10, mime_type: "application/pdf" }],
  };
  for (const inbox of [IMAP_INBOX, GMAIL_INBOX]) {
    const { deps, writes } = fakeDeps({ inbox, stored: WITH_FILE });
    const out = await applyDraftPatch(deps, inbox, "Drafts:2", { subject: "x" });
    assertEquals(out, { ok: false, kind: "has_attachments", attachmentCount: 1 }, String(inbox.provider));
    assertEquals(writes.length, 0, "nothing written");
  }
  // Outlook's update is a field PATCH and leaves attachments alone.
  const outlook = fakeDeps({ inbox: OUTLOOK_INBOX, stored: WITH_FILE });
  const patched = await applyDraftPatch(outlook.deps, OUTLOOK_INBOX, "AAMk=", { subject: "x" });
  assert(patched.ok);
  if (patched.ok) assertEquals(patched.saved.attachments.length, 1, "and the envelope can still list them");

  // A draft that is not there, on the read or on the write, is one outcome.
  const gone = fakeDeps({ stored: null });
  assertEquals(
    await applyDraftPatch(gone.deps, IMAP_INBOX, "Drafts:2", { subject: "x" }),
    { ok: false, kind: "not_found" },
  );
  const stale = fakeDeps({ throwOnWrite: "draft_not_found" });
  assertEquals(
    await applyDraftPatch(stale.deps, IMAP_INBOX, "Drafts:2", { subject: "x" }),
    { ok: false, kind: "not_found" },
  );
  // A failed READ is fatal here: it is the source of the body, and writing
  // without it would blank the draft. The raw error comes back for the caller
  // to word (and to recognise an auth failure in).
  const unreadable = fakeDeps({ throwOnRead: true });
  const failed = await applyDraftPatch(unreadable.deps, IMAP_INBOX, "Drafts:2", { subject: "x" });
  assert(!failed.ok && failed.kind === "read_failed");
  if (!failed.ok && failed.kind === "read_failed") {
    assertEquals((failed.error as Error).message, "imap_auth_failed");
  }
  assertEquals(unreadable.writes.length, 0);
});

Deno.test("body-less update and draft_editor_save write the same bytes for the same patch", async () => {
  // "Reuse its logic rather than writing a second one" as an assertion: the
  // editor's save and the shared function are driven with one patch and must
  // hand the provider identical parameters.
  const viaEditor = fakeDeps({ stored: SIGNED_REPLY });
  await runDraftEditorSave(viaEditor.deps, caller(), {
    draft_id: "Drafts:2",
    subject: "New subject",
    bcc: ["audit@example.com"],
  });
  const direct = fakeDeps({ stored: SIGNED_REPLY });
  await applyDraftPatch(direct.deps, IMAP_INBOX, "Drafts:2", {
    subject: "New subject",
    bcc: ["audit@example.com"],
  });
  assertEquals(viaEditor.writes, direct.writes);
  assertEquals(direct.writes.length, 1);
});

Deno.test("the save is listed as the card's tool, in one line, with no schema prose", () => {
  // 2026-12-13: app-only, so its listing names the card and makes no claims a
  // model would act on. The claims it used to make (no signature added, the
  // refusals) are behaviour, pinned by the save tests above, not by prose.
  const save = DRAFT_EDITOR_TOOL_DEFINITIONS.find((d) => d.name === "draft_editor_save")!;
  assertEquals(
    save.description,
    "Called by the in-chat draft editor card, not by the model: saves the fields a person edited. Nothing is sent.",
  );
  assert(!/requires the whole body/.test(save.description), save.description);
  assert(!/exactly/.test(save.description), "no description promises an exact copy");
  assert(!JSON.stringify(save.inputSchema).includes('"description"'), "no input prose");
  assert(!JSON.stringify(save.outputSchema).includes('"description"'), "no output prose");
  // The shapes the card and the host validate against are unchanged.
  const input = save.inputSchema as any;
  assertEquals(input.required, ["draft_id"]);
  assertEquals(input.additionalProperties, false);
  assertEquals(
    Object.keys(input.properties),
    ["inbox_id", "inbox", "draft_id", "to", "cc", "bcc", "subject", "body_text", "base_revision", "add_attachments", "remove_attachments"],
  );
  assertEquals(input.properties.add_attachments.items.required, ["filename", "mime_type", "data"]);
  assertEquals(input.properties.remove_attachments.items.properties.size_bytes, { type: ["integer", "null"], minimum: 0 });
  // The model-visible tools sharing its output schema keep their prose, and
  // `state` is described with the value hide and discard actually emit.
  const read = DRAFT_EDITOR_TOOL_DEFINITIONS.find((d) => d.name === "draft_read")!;
  const state = ((read.outputSchema as any).properties.state.description) as string;
  assert(/cancelled/.test(state), state);
  assert((read.inputSchema as any).properties.draft_id.description, "draft_read keeps its argument prose");
  for (const definition of DRAFT_EDITOR_TOOL_DEFINITIONS) {
    for (const [path, text] of everyString(definition)) {
      assert(!text.includes("\u2014"), `${definition.name}.${path} has an em dash`);
    }
  }
});

Deno.test("draft_editor_hide says when it is for; the model gets the call, a person gets words", async () => {
  const hide = DRAFT_EDITOR_TOOL_DEFINITIONS.find((d) => d.name === "draft_editor_hide")!;
  assert(
    hide.description.startsWith(
      "Hide the in-chat draft editor card, or show it again, when the user asks for that",
    ),
    hide.description,
  );
  // The hide receipt's detail is model-facing: the card replaces it with where
  // the person turns it back on (apps/mcp-app, App.tsx#hiddenDetail).
  for (const scope of ["inbox", "workspace"] as const) {
    const { deps } = fakeDeps();
    const out = await runDraftEditorHide(deps, HIDE_CALLER, { scope });
    const detail = String((out.result.structuredContent as any).receipt.detail);
    assert(detail.includes(`scope:"${scope}" and hidden:false`), detail);
  }
  // The refusal a hidden editor gives: the model's `content` keeps the exact
  // call, the receipt a person reads has none of it.
  for (const options of [{ workspaceHidden: true }, { inboxHidden: true }]) {
    const { deps } = fakeDeps(options);
    const out = await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", subject: "x" });
    const detail = String((out.result.structuredContent as any).receipt.detail);
    assert(!/Call draft_editor_hide|scope:"|hidden:false/.test(detail), `tool-call syntax in: ${detail}`);
    assert(/hidden:false/.test(out.result.content[0].text), out.result.content[0].text);
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// 10. Review round, 2026-10-13
//
// Behavioural, through the seams: `runBodylessDraftUpdate` is the whole of a
// body-less `draft{action:"update"}` after inbox resolution (index.ts only
// words its failures), so the scope rule, the envelope gate and the `threaded`
// flag are driven here with injected providers. The MIME half of the same path
// is in draft-rebuild.test.ts, against real messages.
// ═══════════════════════════════════════════════════════════════════════════

const DRAFTS_ONLY = { workspace_id: "w-1", scopes: ["manage:drafts"] };
const DRAFTS_AND_READ = { workspace_id: "w-1", scopes: ["manage:drafts", "read:email"] };

const SOMEONE_ELSES_MAIL: ProviderDraft = {
  subject: "Payroll run, confidential",
  to: ["cfo@example.com"],
  cc: [],
  bcc: [],
  bodyText: "STORED-SECRET-BODY salaries attached",
  bodyHtml: "<p>STORED-SECRET-HTML</p>",
  attachments: [],
};

Deno.test("SCOPE: a body-less update without read:email writes, and gets no envelope, no _meta and no stored body", async () => {
  // On IMAP a draft id is a folder:uid, so `INBOX:42` names any message. A key
  // with manage:drafts and no read:email may rewrite a draft's subject; it may
  // not be handed the stored body for doing so. `draft_read` needs read:email
  // for the same bytes.
  const { deps, writes, gateReads } = fakeDeps({ stored: SOMEONE_ELSES_MAIL });
  const out = await runBodylessDraftUpdate(deps, DRAFTS_ONLY, IMAP_INBOX, "INBOX:42", {
    subject: "x",
  });
  assert(out.ok);
  if (!out.ok) return;
  assertEquals(writes.length, 1, "the write itself is allowed, as it always was");

  const everything = JSON.stringify(out.result);
  assert(!everything.includes("STORED-SECRET-BODY"), "the stored text must not come back");
  assert(!everything.includes("STORED-SECRET-HTML"), "nor the stored HTML");
  assertEquals("_meta" in out.result, false, "no _meta at all");
  assertEquals(out.result.content.length, 1, "no card notice either");
  const sc = out.result.structuredContent;
  for (const key of ["schema_version", "card", "draft", "provider", "actor", "dashboard_url"]) {
    assert(!(key in sc), `no envelope key ${key}`);
  }
  // Exactly the plain payload, the one a workspace with no editor gets.
  assertEquals(Object.keys(sc).sort(), ["draft_id", "subject", "threaded", "untrusted_content", "updated_at"]);
  assertEquals(out.result.content[0].text, JSON.stringify(sc));
  // And the editor gate was not even consulted for a caller who cannot have it.
  assertEquals(gateReads, []);
});

Deno.test("SCOPE: the same update WITH read:email gets the deferred envelope and the stored body in _meta", async () => {
  // The control for the test above: same draft, same patch, one more scope.
  const { deps } = fakeDeps({ stored: SOMEONE_ELSES_MAIL });
  const out = await runBodylessDraftUpdate(deps, DRAFTS_AND_READ, IMAP_INBOX, "Drafts:2", {
    subject: "x",
  });
  assert(out.ok);
  if (!out.ok) return;
  const sc = out.result.structuredContent as Record<string, any>;
  assertEquals(sc.card, "draft_editor");
  assertEquals(sc.schema_version, DEFERRED_BODY_SCHEMA_VERSION);
  assertEquals(sc.draft.origin, "update");
  assertEquals(sc.draft.last_saved_by, "agent");
  assertEquals(sc.draft.subject, "x");
  assertEquals(sc.draft.body, { text: null, html: null, truncated: false, deferred: true });
  assertEquals((out.result._meta as Record<string, any>)[DRAFT_BODY_META_KEY], {
    text: "STORED-SECRET-BODY salaries attached",
    html: "<p>STORED-SECRET-HTML</p>",
    truncated: false,
  });
  assertEquals(out.result.content[1].text, DRAFT_CARD_NOTICE);
  // No send:email on this key, so the card may not offer Send.
  assertEquals(sc.draft.can_send, false);
});

// ── Clients that declare no MCP Apps UI (blind test 2026-12-13) ────────────

const UI_CAPS = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } };

Deno.test("draftCardHostDeclaredAbsent: only a 2026-07-28 request without the UI extension, and not ChatGPT", () => {
  // Legacy request: capabilities unknown here, draftCardHostNeverDeclared answers.
  assertEquals(draftCardHostDeclaredAbsent(null, false), false);
  assertEquals(draftCardHostDeclaredAbsent(null, true), false);
  // Modern request that declares the UI extension: unchanged.
  assertEquals(draftCardHostDeclaredAbsent(UI_CAPS, false), false);
  assertEquals(draftCardHostDeclaredAbsent(UI_CAPS, true), false);
  // Modern request without it: no card host...
  assertEquals(draftCardHostDeclaredAbsent({}, false), true);
  assertEquals(draftCardHostDeclaredAbsent({ extensions: { "io.modelcontextprotocol/tasks": {} } }, false), true);
  // ...unless it is an OpenAI client, which draws the card without declaring it.
  assertEquals(draftCardHostDeclaredAbsent({ extensions: { "openai/elicitation": {} } }, true), false);
});

Deno.test("draftCardHostNeverDeclared: a legacy key none of whose clients ever declared the card", () => {
  const openAi = (name: string | null) => name === "openai-mcp";
  const row = (client_name: string | null, supports_ui: boolean | null) => ({ client_name, supports_ui });
  // Muse, Kimi and Perplexity as production records them.
  for (const name of ["muse-custom-connector", "MCPEmails-oauth-client", "mcp", null]) {
    assertEquals(draftCardHostNeverDeclared([row(name, false)], openAi), true, String(name));
  }
  assertEquals(draftCardHostNeverDeclared([row("Manus", false), row("mcp", null)], openAi), true);
  // One client that declared it is enough: claude.ai and Claude Code open some
  // sessions without it on keys whose other sessions draw the card.
  assertEquals(draftCardHostNeverDeclared([row("claude-code", false), row("claude-code", true)], openAi), false);
  assertEquals(draftCardHostNeverDeclared([row("WorkBuddy Connector", true)], openAi), false);
  // ChatGPT draws the card without declaring it.
  assertEquals(draftCardHostNeverDeclared([row("openai-mcp", false)], openAi), false);
  assertEquals(draftCardHostNeverDeclared([row("mcp", false), row("openai-mcp", false)], openAi), false);
  // Cursor and Claude's own apps draw it too, and the last handshake may be one that did not say so.
  for (const name of ["Cursor", "cursor-vscode", "Cursor (via mcp-remote 0.15.2)", "claude-ai", "claude-desktop-3p", "Anthropic/ClaudeAI"]) {
    assertEquals(draftCardHostNeverDeclared([row(name, false)], openAi), false, name);
  }
  // Claude Code in a terminal draws nothing.
  assertEquals(draftCardHostNeverDeclared([row("claude-code", false)], openAi), true);
  // Nothing on record, or a failed lookup: the card note stays, as before.
  assertEquals(draftCardHostNeverDeclared([], openAi), false);
  assertEquals(draftCardHostNeverDeclared(undefined, openAi), false);
});

Deno.test("no card host: the write result carries the body inline, an inline v1 envelope, and the show-it note", () => {
  for (const origin of ["create", "reply", "update"] as const) {
    const envelope = editorEnvelope(
      { body_text: "Hi Ann,\n\nThe numbers are attached.", body_html: "<p>Hi Ann,</p>", cc: ["Bo <bo@example.com>"] },
      origin,
    );
    const out = draftCardToolResult(WRITE_PAYLOAD, envelope, false, true, false);
    const payload = JSON.parse(out.content[0].text);
    // A content-only client gets the body, under draft_read's names.
    assertEquals(payload.body_text, "Hi Ann,\n\nThe numbers are attached.", origin);
    assertEquals(payload.body_truncated, false, origin);
    assertEquals(payload.cc, ["Bo <bo@example.com>"], origin);
    assertEquals(payload.draft_id, "Drafts:2", origin);
    // The note says to show it, and says nothing about a card.
    assertEquals(out.content[1], { type: "text", text: DRAFT_NO_UI_NOTICE }, origin);
    const sc = out.structuredContent as Record<string, any>;
    assertEquals(sc.notes, [DRAFT_NO_UI_NOTICE], origin);
    assertEquals(sc.body_text, payload.body_text, origin);
    // Not deferred: a host that draws the card anyway renders it from here.
    assertEquals(sc.card, "draft_editor", origin);
    assertEquals(sc.schema_version, "review-card-v1", origin);
    assertEquals(sc.draft.body.text, "Hi Ann,\n\nThe numbers are attached.", origin);
    assert(!("deferred" in sc.draft.body), origin);
    assertEquals((out as Record<string, unknown>)._meta, undefined, origin);
    assert(!out.content.some((c) => c.text.includes(DRAFT_CARD_NOTICE)), origin);
  }
  assert(!/card/i.test(DRAFT_NO_UI_NOTICE), "never claims a card either way");
  assert(!DRAFT_NO_UI_NOTICE.includes("\u2014"), "no em dash");
  // No cc/bcc keys when the draft has none.
  const plain = draftCardToolResult(WRITE_PAYLOAD, editorEnvelope({ body_text: "x" }), false, true, false);
  const p = JSON.parse(plain.content[0].text);
  assert(!("cc" in p) && !("bcc" in p));
});

Deno.test("no card host changes nothing when there is no editor envelope or the editor could not be built", () => {
  assertEquals(
    draftCardToolResult(WRITE_PAYLOAD, null, false, true, false),
    draftCardToolResult(WRITE_PAYLOAD, null),
  );
  assertEquals(
    draftCardToolResult(WRITE_PAYLOAD, "unavailable", false, true, false),
    draftCardToolResult(WRITE_PAYLOAD, "unavailable"),
  );
});

Deno.test("a card host keeps today's deferred result exactly", () => {
  const envelope = editorEnvelope({ body_text: "SECRET-BODY-TEXT" }, "reply");
  assertEquals(draftCardToolResult(WRITE_PAYLOAD, envelope, false, true, true), draftCardToolResult(WRITE_PAYLOAD, envelope));
  const out = draftCardToolResult(WRITE_PAYLOAD, envelope);
  assertEquals((out.structuredContent as any).draft.body.deferred, true);
  assertEquals(out.content[1].text, DRAFT_CARD_NOTICE);
  assert(!out.content[0].text.includes("SECRET-BODY-TEXT"));
});

Deno.test("a body-less update for a no-card client gets the stored body inline", async () => {
  const { deps } = fakeDeps({ stored: SOMEONE_ELSES_MAIL });
  const out = await runBodylessDraftUpdate(deps, { ...DRAFTS_AND_READ, card_host: false }, IMAP_INBOX, "Drafts:2", {
    subject: "x",
  });
  assert(out.ok);
  if (!out.ok) return;
  const sc = out.result.structuredContent as Record<string, any>;
  assertEquals(sc.schema_version, "review-card-v1");
  assertEquals(sc.draft.body.text, "STORED-SECRET-BODY salaries attached");
  assertEquals(sc.body_text, "STORED-SECRET-BODY salaries attached");
  assertEquals(out.result.content[1].text, DRAFT_NO_UI_NOTICE);
});

Deno.test("a body-less update's envelope obeys the same gate as every other draft write", async () => {
  // Not rolled out, hidden for the workspace, hidden for the inbox: the write
  // happens and the result is the plain payload.
  for (const [state, options] of NO_EDITOR) {
    const { deps, writes } = fakeDeps({ ...options, stored: SOMEONE_ELSES_MAIL });
    const out = await runBodylessDraftUpdate(deps, DRAFTS_AND_READ, IMAP_INBOX, "Drafts:2", {
      to: ["new@example.com"],
    });
    assert(out.ok, state);
    if (!out.ok) continue;
    assertEquals(writes.length, 1, state);
    assertEquals("_meta" in out.result, false, state);
    assertEquals(out.result.content.length, 1, state);
    assert(!("card" in out.result.structuredContent), state);
  }
  // A gate read that THROWS degrades to the plain payload; it never fails a
  // draft that is already written.
  const { deps, writes } = fakeDeps({ stored: SOMEONE_ELSES_MAIL });
  const throwing = { ...deps, inboxHidden: () => Promise.reject(new Error("502 Bad Gateway")) };
  const out = await runBodylessDraftUpdate(throwing, DRAFTS_AND_READ, IMAP_INBOX, "Drafts:2", {
    subject: "x",
  });
  assert(out.ok);
  if (out.ok) {
    assertEquals(writes.length, 1);
    assertEquals("_meta" in out.result, false);
    assert(!("card" in out.result.structuredContent));
  }
});

Deno.test("a body-less update's failures come back as kinds, with nothing written", async () => {
  const gone = fakeDeps({ stored: null });
  assertEquals(
    await runBodylessDraftUpdate(gone.deps, DRAFTS_AND_READ, IMAP_INBOX, "Drafts:2", { subject: "x" }),
    { ok: false, kind: "not_found" },
  );
  const blocked = fakeDeps({
    stored: { ...SOMEONE_ELSES_MAIL, rebuildBlockers: ["a text/calendar part"] },
  });
  assertEquals(
    await runBodylessDraftUpdate(blocked.deps, DRAFTS_AND_READ, IMAP_INBOX, "Drafts:2", { subject: "x" }),
    { ok: false, kind: "not_rebuildable", parts: ["a text/calendar part"] },
  );
  assertEquals(blocked.writes.length, 0);
  // A read that THROWS (a 429 or a 500 from the provider, since the editor
  // readers stopped calling those "not found") is a failed read, not a missing
  // draft, so the caller is told nothing changed rather than to recreate it.
  const failing = fakeDeps({ throwOnRead: true });
  const failed = await runBodylessDraftUpdate(failing.deps, DRAFTS_AND_READ, IMAP_INBOX, "Drafts:2", { subject: "x" });
  assert(!failed.ok && failed.kind === "read_failed");
  assertEquals(failing.writes.length, 0);
});

Deno.test("threaded: a body-less update agrees with the full-body path on every provider", async () => {
  // Full-body: Boolean(inReplyTo || threadId) over the header-only readers.
  // The Outlook one returns neither, so it says false there. The editor's
  // Outlook reader returns Graph's conversationId for EVERY message, which
  // made this path say true for every Outlook draft.
  const cases: Array<[string, DraftEditorProviderInbox, Partial<ProviderDraft>, boolean]> = [
    ["outlook, any draft (conversationId is always set)", OUTLOOK_INBOX, { threadId: "AAQk-conv" }, false],
    ["gmail, a draft in a thread", GMAIL_INBOX, { threadId: "t-1" }, true],
    ["imap, a reply", IMAP_INBOX, { inReplyTo: "<a@b>" }, true],
    ["imap, a new message", IMAP_INBOX, {}, false],
    ["gmail, no thread id reported", GMAIL_INBOX, {}, false],
  ];
  for (const [label, inbox, extra, expected] of cases) {
    const { deps } = fakeDeps({ inbox, stored: { ...SOMEONE_ELSES_MAIL, ...extra } });
    const out = await runBodylessDraftUpdate(deps, DRAFTS_ONLY, inbox, "id-1", { subject: "x" });
    assert(out.ok, label);
    if (out.ok) assertEquals(out.result.structuredContent.threaded, expected, label);
  }
});

Deno.test("recipients: only a list the caller supplied is marked as clearable", async () => {
  // What Outlook's PATCH is told (draft-rebuild.ts#outlookRecipientPatch reads
  // this flag; its own test proves what it does with it). `cc: []` from the
  // card's "remove this Cc" must clear; an untouched list must never be.
  const save = fakeDeps({ inbox: OUTLOOK_INBOX, stored: { ...SOMEONE_ELSES_MAIL, cc: ["old@example.com"] } });
  await runDraftEditorSave(save.deps, caller(), { draft_id: "AAMk=", cc: [] });
  assertEquals(save.writes[0].params.cc, []);
  assertEquals(save.writes[0].params.explicitRecipients, { to: false, cc: true, bcc: false });

  const update = fakeDeps({ inbox: OUTLOOK_INBOX, stored: { ...SOMEONE_ELSES_MAIL, cc: ["old@example.com"] } });
  await runBodylessDraftUpdate(update.deps, DRAFTS_ONLY, OUTLOOK_INBOX, "AAMk=", { subject: "x" });
  assertEquals(update.writes[0].params.cc, ["old@example.com"], "an omitted list is carried over");
  assertEquals(update.writes[0].params.explicitRecipients, { to: false, cc: false, bcc: false });
});

Deno.test("a draft with no Subject reads as an empty subject and is written back as one", async () => {
  // The readers report "(no subject)" for display. Kept by a partial write,
  // that placeholder used to become the draft's actual subject.
  const stored: ProviderDraft = { ...SOMEONE_ELSES_MAIL, subject: "(no subject)", subjectAbsent: true };
  const read = fakeDeps({ stored });
  const draft = await readStoredDraft(read.deps, IMAP_INBOX, "Drafts:2");
  assertEquals(draft!.subject, "");
  const plain = JSON.parse((await runDraftRead(read.deps, caller(), { draft_id: "Drafts:2" })).result.content[0].text);
  assertEquals(plain.subject, "");

  const write = fakeDeps({ stored });
  await applyDraftPatch(write.deps, IMAP_INBOX, "Drafts:2", { to: ["a@example.com"] });
  assertEquals(write.writes[0].params.subject, "");
  // A subject that really is the string "(no subject)" is left alone.
  const literal = fakeDeps({ stored: { ...SOMEONE_ELSES_MAIL, subject: "(no subject)" } });
  await applyDraftPatch(literal.deps, IMAP_INBOX, "Drafts:2", { to: ["a@example.com"] });
  assertEquals(literal.writes[0].params.subject, "(no subject)");
});

Deno.test("parts a rebuild would drop: refused on IMAP and Gmail by both callers, allowed on Outlook", async () => {
  const stored: ProviderDraft = {
    ...SOMEONE_ELSES_MAIL,
    replyTo: "desk@example.com",
    rebuildBlockers: ["an inline image/png part", "a text/calendar part"],
  };
  for (const inbox of [IMAP_INBOX, GMAIL_INBOX]) {
    const save = fakeDeps({ inbox, stored });
    const out = await runDraftEditorSave(save.deps, caller(), { draft_id: "Drafts:2", subject: "x" });
    assertEquals(failureCode(out), "draft_not_rebuildable", String(inbox.provider));
    assertEquals(out.logErrorCode, "draft_not_rebuildable");
    assertEquals(save.writes.length, 0, "nothing written");
    const detail = String((out.result.structuredContent as any).receipt.detail);
    assertEquals(
      detail,
      "Saving would rebuild the message without an inline image/png part and a text/calendar part, " +
        "so nothing was changed. Edit it in your mail client instead.",
    );
  }
  // Outlook's PATCH rebuilds nothing; a label on an Outlook draft is ignored.
  const outlook = fakeDeps({ inbox: OUTLOOK_INBOX, stored });
  const ok = await runDraftEditorSave(outlook.deps, caller(), { draft_id: "AAMk=", subject: "x" });
  assertEquals(ok.result.isError, false);
  // And a clean draft's Reply-To is carried into the write.
  const clean = fakeDeps({ stored: { ...stored, rebuildBlockers: [] } });
  await applyDraftPatch(clean.deps, IMAP_INBOX, "Drafts:2", { subject: "x" });
  assertEquals(clean.writes[0].params.replyTo, "desk@example.com");
});

Deno.test("describeParts bounds and neutralises what it puts in a sentence", () => {
  assertEquals(describeParts([]), "some of its parts");
  assertEquals(describeParts(["a text/calendar part"]), "a text/calendar part");
  assertEquals(describeParts(["a", "b", "c"]), "a, b and c");
  assertEquals(describeParts(["a", "a", "b", "c", "d", "e"]), "a, b and c (and 2 more)");
  // A media type is attacker-chosen text from the stored message's headers.
  const hostile = describeParts(["a text/x-\u202Eevil".padEnd(200, "x") + " part"]);
  assert(!hostile.includes("\u202E"));
  assert(hostile.length <= 60);
});

// ═══════════════════════════════════════════════════════════════════════════
// 11. A formatted body and a plain-text edit (QA, 2026-10-17)
//
// One typed word in the card turned a draft's heading, bold text, bullets and
// link into plain text, and nothing said so: the regenerated part was still an
// HTML part, so `formatting_removed` stayed unset. Now the edit is made inside
// the stored HTML when it can be placed with certainty, and otherwise a
// formatted part is dropped and the envelope says `formatting_removed: true`.
// ═══════════════════════════════════════════════════════════════════════════

const FORMATTED_HTML =
  "<h2>Launch plan</h2>\n<p>We ship on <b>Friday</b> after the review.</p>\n" +
  '<ul>\n  <li>Fix the footer</li>\n  <li>Update the docs</li>\n</ul>\n' +
  '<p>Details are <a href="https://example.com/plan">in the plan</a>.</p>';
const FORMATTED_TEXT =
  "Launch plan\n\nWe ship on Friday after the review.\n\n- Fix the footer\n- Update the docs\n\nDetails are in the plan (https://example.com/plan).";

function storedFormatted(): ProviderDraft {
  return {
    subject: "Launch",
    to: ["a@x.com"],
    cc: [],
    bcc: [],
    bodyText: FORMATTED_TEXT,
    bodyHtml: FORMATTED_HTML,
    attachments: [],
  };
}

Deno.test("formatted body: one typed word is made inside the HTML, keeping every tag", async () => {
  const { deps, writes } = fakeDeps({ stored: storedFormatted() });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: FORMATTED_TEXT.replace("after the review", "right after the review"),
  });
  assertEquals(out.result.isError, false);
  assertEquals(
    writes[0].params.htmlBody,
    FORMATTED_HTML.replace("after the review", "right after the review"),
  );
  const body = (out.result.structuredContent as any).draft.body;
  assertEquals(body.html, writes[0].params.htmlBody);
  assert(!("formatting_removed" in body), "nothing was removed, so nothing is reported");
});

Deno.test("formatted body: a list item and the heading edited in one save keep their tags", async () => {
  const { deps, writes } = fakeDeps({ stored: storedFormatted() });
  await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: FORMATTED_TEXT.replace("Launch plan", "Launch plan, v2").replace(
      "- Update the docs",
      "- Update the docs & <notes>",
    ),
  });
  assertEquals(
    writes[0].params.htmlBody,
    FORMATTED_HTML.replace("Launch plan", "Launch plan, v2").replace(
      "<li>Update the docs</li>",
      "<li>Update the docs &amp; &lt;notes&gt;</li>",
    ),
  );
});

Deno.test("formatted body: an edit that cannot be placed drops the HTML part and SAYS so", async () => {
  // A new paragraph in the middle: which block it belongs to is not knowable.
  const { deps, writes } = fakeDeps({ stored: storedFormatted() });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: FORMATTED_TEXT.replace("after the review.", "after the review.\n\nOne more thing."),
  });
  assertEquals(writes[0].params.htmlBody, undefined, "no generated part passing for the original");
  const body = (out.result.structuredContent as any).draft.body;
  assertEquals(body.html, null);
  assertEquals(body.formatting_removed, true);
});

Deno.test("formatted body: a paragraph added at the end keeps every tag (2026-10-19)", async () => {
  const { deps, writes } = fakeDeps({ stored: storedFormatted() });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: FORMATTED_TEXT + " Thanks!\n\nOne more thing.",
  });
  // A word on the last line AND a new line: the alignment is not certain.
  assertEquals(writes[0].params.htmlBody, undefined);
  assertEquals((out.result.structuredContent as any).draft.body.formatting_removed, true);

  const second = fakeDeps({ stored: storedFormatted() });
  const appended = await runDraftEditorSave(second.deps, caller(), {
    draft_id: "Drafts:2",
    body_text: FORMATTED_TEXT + "\n\nOne more thing.",
  });
  assertEquals(appended.result.isError, false);
  assertEquals(second.writes[0].params.htmlBody, FORMATTED_HTML + "<p>One more thing.</p>");
  assert(!("formatting_removed" in (appended.result.structuredContent as any).draft.body));
});

Deno.test("formatted body: link words are never edited under their old address", async () => {
  const { deps, writes } = fakeDeps({ stored: storedFormatted() });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: FORMATTED_TEXT.replace("in the plan (", "in the new plan ("),
  });
  assertEquals(writes[0].params.htmlBody, undefined);
  assertEquals((out.result.structuredContent as any).draft.body.formatting_removed, true);
});

Deno.test("plain HTML (text with line breaks) is still regenerated, and nothing is reported", async () => {
  const { deps, writes } = fakeDeps({
    stored: { ...storedFormatted(), bodyText: "Hi,\nsee you.", bodyHtml: "Hi,<br>\nsee you." },
  });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    body_text: "Hi,\nsee you then.\nBye.",
  });
  assertEquals(writes[0].params.htmlBody, "Hi,<br>\nsee you then.<br>\nBye.");
  assert(!("formatting_removed" in (out.result.structuredContent as any).draft.body));
});

// ═══════════════════════════════════════════════════════════════════════════
// 12. // The editor card adds and removes files (2026-10-17)
// ═══════════════════════════════════════════════════════════════════════════

/** A stored draft with two files the rebuild carries, as the IMAP reader hands it over. */
function twoFiles(): ProviderDraft {
  const files = [
    { filename: "q3.pdf", mime_type: "application/pdf", data: "JVBERi0xLjQK" },
    { filename: "notes.txt", mime_type: "text/plain", data: "aGk=" },
  ];
  return {
    ...WITH_ATTACHMENT,
    attachments: [
      { filename: "q3.pdf", mime_type: "application/pdf", size_bytes: 9 },
      { filename: "notes.txt", mime_type: "text/plain", size_bytes: 2 },
    ],
    carried: {
      count: 2,
      bytes: 11,
      inlineImages: 0,
      sizes: [9, 2],
      encode: (skip) => files.filter((_, i) => !skip?.has(i)),
    },
  };
}

Deno.test("draft_editor_save remove_attachments writes the other files and lists only them", async () => {
  const { deps, writes } = fakeDeps({ stored: twoFiles() });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    remove_attachments: [{ index: 0, filename: "q3.pdf", size_bytes: 9 }],
  });
  assertEquals(out.result.isError, false, JSON.stringify(out.result.structuredContent));
  assertEquals(writes.length, 1);
  assertEquals(writes[0].params.attachments, [{ filename: "notes.txt", mime_type: "text/plain", data: "aGk=" }]);
  const draft = (out.result.structuredContent as { draft: { attachments: { filename: string }[] } }).draft;
  assertEquals(draft.attachments.map((a) => a.filename), ["notes.txt"]);
});

Deno.test("draft_editor_save add_attachments keeps the stored files and adds the new one", async () => {
  const { deps, writes } = fakeDeps({ stored: twoFiles() });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    add_attachments: [{ filename: "a.csv", mime_type: "text/csv", data: "YTtiCg==" }],
  });
  assertEquals(out.result.isError, false);
  assertEquals(writes[0].params.attachments?.map((a) => a.filename), ["q3.pdf", "notes.txt", "a.csv"]);
});

Deno.test("draft_editor_save refuses a removal that names another file, and writes nothing", async () => {
  const { deps, writes } = fakeDeps({ stored: twoFiles() });
  const out = await runDraftEditorSave(deps, caller(), {
    draft_id: "Drafts:2",
    subject: "x",
    remove_attachments: [{ index: 0, filename: "notes.txt", size_bytes: 2 }],
  });
  assertEquals(failureCode(out), "draft_changed");
  assertEquals(writes.length, 0);
});

Deno.test("draft_editor_save refuses malformed file arguments before reading anything", async () => {
  for (const args of [
    { add_attachments: [{ filename: "a.txt", mime_type: "text/plain", data: "not base64!" }] },
    { add_attachments: [{ source_message_id: "INBOX:1", attachment_index: 0 }] },
    { add_attachments: "a.txt" },
    { remove_attachments: [{ index: 0 }] },
    { remove_attachments: [{ index: 0, filename: "q3.pdf" }, { index: 0, filename: "q3.pdf" }] },
    { remove_attachments: [{ index: 0.5, filename: "q3.pdf" }] },
    { remove_attachments: [{ index: 0, filename: "q3.pdf", size_bytes: "9" }] },
  ]) {
    const { deps, writes, reads } = fakeDeps({ stored: twoFiles() });
    const out = await runDraftEditorSave(deps, caller(), { draft_id: "Drafts:2", ...args });
    assertEquals(failureCode(out), "invalid_arguments", JSON.stringify(args));
    assertEquals([writes.length, reads.length], [0, 0], JSON.stringify(args));
  }
});

Deno.test("draft_editor_save advertises the two file arguments without loosening the others", () => {
  const save = DRAFT_EDITOR_TOOL_DEFINITIONS.find((t) => t.name === "draft_editor_save")!;
  const props = (save.inputSchema as { properties: Record<string, { type?: unknown }> }).properties;
  assertEquals(props.add_attachments.type, "array");
  assertEquals(props.remove_attachments.type, "array");
  assertEquals(props.to.type, "array");
});

// ═══════════════════════════════════════════════════════════════════════════
// Outlook reply drafts (persona test, 2026-10-26)
//
// 1. An Outlook reply mounted "Draft: no preview for this result." because
//    its branch returned no envelope, and the model still said "in the card".
// 2. Creation said threading "native"; draft_read said threaded: false.
// ═══════════════════════════════════════════════════════════════════════════

Deno.test("Outlook reply: a native reply reads back as threaded in both channels", async () => {
  const { deps } = fakeDeps({
    inbox: OUTLOOK_INBOX,
    stored: {
      subject: "RE: Card test",
      to: ["Asgeir <asgeir@example.com>"],
      cc: [],
      bcc: [],
      threadId: "AAQkAD-conversation",
      bodyText: "Reply.\r\n\r\n________________________________________\r\nFrom: Asgeir <asgeir@example.com>\r\nSent: Monday\r\n\r\nHi",
      bodyHtml: null,
      attachments: [],
      nativeReply: true,
    },
  });
  const read = await runDraftRead(deps, caller(), { draft_id: "AAkALg-draft" });
  const sc = read.result.structuredContent as Record<string, unknown>;
  assertEquals(sc["card"], "draft_editor", "a card-renderable envelope");
  assertEquals((sc["draft"] as Record<string, unknown>)["threaded"], true);
  const plain = JSON.parse(read.result.content[0].text) as Record<string, unknown>;
  assertEquals(plain["threaded"], true, "the plain read agrees with creation's threading: native");
});

Deno.test("Outlook: a new (non-reply) draft still reads as unthreaded", async () => {
  const { deps } = fakeDeps({
    inbox: OUTLOOK_INBOX,
    stored: {
      subject: "Hello",
      to: ["a@x.com"],
      cc: [],
      bcc: [],
      // Every Graph message has a conversationId; it is not evidence of a reply.
      threadId: "AAQkAD-conversation",
      bodyText: "Hi",
      bodyHtml: null,
      attachments: [],
    },
  });
  const read = await runDraftRead(deps, caller(), { draft_id: "AAkALg-new" });
  const sc = read.result.structuredContent as Record<string, unknown>;
  assertEquals((sc["draft"] as Record<string, unknown>)["threaded"], false);
  assertEquals((JSON.parse(read.result.content[0].text) as Record<string, unknown>)["threaded"], false);
});

Deno.test("draftIsThreaded: server id, RFC header or native reply, nothing else", () => {
  assertEquals(draftIsThreaded(normalized()), false);
  assertEquals(draftIsThreaded(normalized({ thread_id: "conv" })), false);
  assertEquals(draftIsThreaded(normalized({ native_reply: true })), true);
  assertEquals(draftIsThreaded(normalized({ in_reply_to_header: "<a@b>" })), true);
  assertEquals(
    draftIsThreaded(normalized({ in_reply_to: { message_id: "m1", subject: null, from: null } })),
    true,
  );
});

Deno.test("Outlook reply: the reply envelope is card-renderable and threaded", () => {
  const envelope = buildDraftEditorEnvelope({
    appUrl: APP_URL,
    draft: normalized({
      draft_id: "AAkALg-draft",
      subject: "RE: Card test",
      in_reply_to: { message_id: "AAkALg-original", subject: "Card test", from: "Asgeir" },
      native_reply: true,
    }),
    inbox: OUTLOOK_INBOX,
    origin: "reply",
    lastSavedBy: "agent",
    canSend: true,
  });
  const result = draftCardToolResult({ draft_id: "AAkALg-draft", threading: "native" }, envelope);
  const sc = result.structuredContent;
  assertEquals(sc["card"], "draft_editor");
  assertEquals(sc["threading"], "native");
  const draft = sc["draft"] as Record<string, unknown>;
  assertEquals(draft["threaded"], true);
  assertEquals(draft["origin"], "reply");
  assert(
    result.content.some((c) => c.text.includes(DRAFT_CARD_NOTICE)),
    "the model is told the card is shown",
  );
});

Deno.test("a card that could not be built says so, and never claims a card", () => {
  const payload = { draft_id: "AAkALg-draft", untrusted_content: true };
  const result = draftCardToolResult(payload, "unavailable");
  assert(
    result.content.some((c) => c.text.includes(DRAFT_NO_CARD_NOTICE)),
    "the no-card note is in content",
  );
  assert(!result.content.some((c) => c.text.includes(DRAFT_CARD_NOTICE)));
  assertEquals("schema_version" in result.structuredContent, false, "no envelope for the card to mount");
  assertEquals("_meta" in result, false);
  assert(!DRAFT_NO_CARD_NOTICE.includes("—"), "no em dash");
});
