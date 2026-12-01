import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  canManageMailbox,
  decideMailboxManage,
  MAILBOX_MANAGE_REFUSED_CODE,
  type MailboxManageDeps,
  mailboxManageRefusalText,
} from "./mailbox-manage.ts";
import { type DraftEditorCaller, type DraftEditorDeps, runDraftEditorHide } from "./mcp-app-drafts.ts";

const W = "w1";
const OWNER = "user-owner";
const ADMIN = "user-admin";
const MEMBER = "user-member";
const VIEWER = "user-viewer";
const COMPANY = { visibility: "company", owner_user_id: MEMBER };
const PERSONAL = { visibility: "private", owner_user_id: MEMBER };

Deno.test("company mailbox: owner and admin manage it, a member with Can send does not", () => {
  assert(canManageMailbox("owner", COMPANY, OWNER));
  assert(canManageMailbox("admin", COMPANY, ADMIN));
  assert(!canManageMailbox("member", COMPANY, MEMBER), "even the member who connected it");
  assert(!canManageMailbox("viewer", COMPANY, VIEWER));
  assert(!canManageMailbox("something", COMPANY, OWNER), "unknown role fails closed");
});

Deno.test("personal mailbox: only the person who connected it", () => {
  assert(canManageMailbox("member", PERSONAL, MEMBER));
  assert(!canManageMailbox("owner", PERSONAL, OWNER), "owners never act on someone else's personal mailbox");
  assert(!canManageMailbox("admin", PERSONAL, ADMIN));
  assert(!canManageMailbox("viewer", { visibility: "private", owner_user_id: VIEWER }, VIEWER));
  assert(!canManageMailbox("member", { visibility: "private", owner_user_id: null }, MEMBER));
});

Deno.test("a row without visibility is treated as company (the stricter side)", () => {
  assert(!canManageMailbox("member", { owner_user_id: MEMBER }, MEMBER));
  assert(canManageMailbox("admin", {}, ADMIN));
  assert(!canManageMailbox("owner", null, OWNER));
  assert(!canManageMailbox("owner", COMPANY, null));
});

function deps(options: {
  mailbox?: { visibility?: string | null; owner_user_id?: string | null } | null;
  roles?: Record<string, string>;
  owner?: string | null;
  throwOn?: "mailbox" | "role";
} = {}): MailboxManageDeps & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    mailbox: () => {
      if (options.throwOn === "mailbox") return Promise.reject(new Error("db down"));
      return Promise.resolve(options.mailbox === undefined ? COMPANY : options.mailbox);
    },
    workspaceOwner: () => Promise.resolve(options.owner === undefined ? OWNER : options.owner),
    role: (_w, userId) => {
      asked.push(userId);
      if (options.throwOn === "role") return Promise.reject(new Error("db down"));
      return Promise.resolve(
        (options.roles ?? { [OWNER]: "owner", [ADMIN]: "admin", [MEMBER]: "member" })[userId] ?? null,
      );
    },
  };
}

Deno.test("decideMailboxManage: member refused on a company mailbox, admin allowed", async () => {
  assertEquals(await decideMailboxManage(deps(), W, MEMBER, "i1"), { ok: false, personal: false });
  assertEquals(await decideMailboxManage(deps(), W, ADMIN, "i1"), { ok: true });
});

Deno.test("decideMailboxManage: personal mailbox for its owner only", async () => {
  assertEquals(await decideMailboxManage(deps({ mailbox: PERSONAL }), W, MEMBER, "i1"), { ok: true });
  assertEquals(await decideMailboxManage(deps({ mailbox: PERSONAL }), W, OWNER, "i1"), { ok: false, personal: true });
});

Deno.test("decideMailboxManage: a key with no creator acts as the workspace owner", async () => {
  const d = deps();
  assertEquals(await decideMailboxManage(d, W, null, "i1"), { ok: true });
  assertEquals(d.asked, [OWNER]);
  assertEquals(await decideMailboxManage(deps({ owner: null }), W, null, "i1"), { ok: false, personal: false });
});

Deno.test("decideMailboxManage fails closed", async () => {
  assertEquals((await decideMailboxManage(deps({ mailbox: null }), W, OWNER, "i1")).ok, false, "no row");
  assertEquals((await decideMailboxManage(deps({ throwOn: "mailbox" }), W, OWNER, "i1")).ok, false);
  assertEquals((await decideMailboxManage(deps({ throwOn: "role" }), W, OWNER, "i1")).ok, false);
  assertEquals((await decideMailboxManage(deps({ roles: {} }), W, OWNER, "i1")).ok, false, "not a member");
});

Deno.test("the refusal says nothing changed and who can change it", () => {
  const company = mailboxManageRefusalText("support@acme.test", false, "signature or sender name");
  assertStringIncludes(company, "Nothing was changed.");
  assertStringIncludes(company, "support@acme.test");
  assertStringIncludes(company, "owner or admin");
  const personal = mailboxManageRefusalText("kari@acme.test", true, "signature or sender name");
  assertStringIncludes(personal, "only the person who connected it");
  assertEquals(MAILBOX_MANAGE_REFUSED_CODE, "insufficient_role");
});

// ── Wiring in index.ts ─────────────────────────────────────────────────────

Deno.test("signature_set checks mailbox management before it writes", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const start = source.indexOf("async function executeSetSignature(");
  const end = source.indexOf("\n}\n", start);
  assert(start > 0 && end > start);
  const body = source.slice(start, end);
  const gate = body.indexOf("decideMailboxManage(mailboxManageDeps, apiKey.workspace_id, apiKey.created_by, inbox.id)");
  const write = body.indexOf(".update(update)");
  assert(gate > 0, "signature_set calls decideMailboxManage");
  assert(write > gate, "the gate runs before the inboxes update");
  assertStringIncludes(body.slice(gate, write), "MAILBOX_MANAGE_REFUSED_CODE");
});

Deno.test("the draft editor deps wire the mailbox settings gate", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const start = source.indexOf("function draftEditorDepsFor(");
  const end = source.indexOf("\nfunction ", start + 10);
  assertStringIncludes(source.slice(start, end), "mailboxSettingsGate: (inboxId) =>");
});

// ── draft_editor_hide{scope:"inbox"} ───────────────────────────────────────

const INBOX = { id: "i1", email_address: "support@acme.test", provider: "imap" } as unknown;
const CALLER: DraftEditorCaller = {
  id: "k1",
  workspace_id: W,
  scopes: ["manage:drafts"],
  inbox_ids: null,
  user_id: MEMBER,
};

function hideDeps(gate: { ok: true } | { ok: false; personal: boolean } | undefined) {
  const hides: string[] = [];
  const d = {
    appUrl: "https://mcpemails.test",
    workspaceGate: () => Promise.resolve({ rolledOut: true, hidden: false }),
    inboxHidden: () => Promise.resolve(false),
    workspaceRole: () => Promise.resolve("owner"),
    resolveInbox: () => Promise.resolve({ ok: true as const, inbox: INBOX }),
    getDraft: () => Promise.resolve(null),
    updateDraft: () => Promise.resolve({ draft_id: "x" }),
    isValidEmailAddress: () => true,
    setDraftEditorHidden: (scope: string) => {
      hides.push(scope);
      return Promise.resolve();
    },
    ...(gate ? { mailboxSettingsGate: () => Promise.resolve(gate) } : {}),
  } as unknown as DraftEditorDeps;
  return { deps: d, hides };
}

function receiptCode(out: { result: { structuredContent?: unknown } }): string {
  // deno-lint-ignore no-explicit-any
  return String((out.result.structuredContent as any)?.receipt?.error_code);
}

Deno.test("draft_editor_hide inbox scope: refused on a company mailbox the caller cannot manage", async () => {
  const { deps: d, hides } = hideDeps({ ok: false, personal: false });
  const out = await runDraftEditorHide(d, CALLER, { scope: "inbox" });
  assertEquals(out.result.isError, true);
  assertEquals(receiptCode(out), "insufficient_role");
  assertStringIncludes(out.result.content[0].text, "owner or admin");
  assertEquals(hides, [], "nothing written");
});

Deno.test("draft_editor_hide inbox scope: someone else's personal mailbox is refused", async () => {
  const { deps: d, hides } = hideDeps({ ok: false, personal: true });
  const out = await runDraftEditorHide(d, CALLER, { scope: "inbox", hidden: false });
  assertEquals(receiptCode(out), "insufficient_role");
  assertStringIncludes(out.result.content[0].text, "person who connected");
  assertEquals(hides, []);
});

Deno.test("draft_editor_hide inbox scope: allowed when the caller manages the mailbox", async () => {
  const { deps: d, hides } = hideDeps({ ok: true });
  const out = await runDraftEditorHide(d, CALLER, { scope: "inbox" });
  assertEquals(out.result.isError, false);
  assertEquals(hides, ["inbox"]);
});
