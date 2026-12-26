// A connection without delete:email cannot put mail in Trash, or delete it, by
// any other route. Driven through the real handleRequest over fake Gmail,
// Graph, IMAP and PostgREST, so what is pinned is the answer a client gets and
// what reached the mailbox. All mail here is invented.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { ALL_SCOPES, dashboardKey, INBOX, type Outcome, type Row, rpc, run, world } from "./http-harness-fake.ts";
import { ImapClient } from "./imap-client.ts";
import { labelTargetFor } from "./label-target.ts";
import { runBulkExecute } from "./mcp-app-bulk.ts";
import { undoTarget } from "./mcp-app-undo.ts";
import { FakeImapServer, type FakeMailbox, fakeTextMessage } from "./imap-fake-server.ts";

const ENCRYPTION_KEY = "5a".repeat(32);
const NO_DELETE = ALL_SCOPES.filter((s) => s !== "delete:email");
const ENV = {
  ENCRYPTION_KEY,
  GMAIL_CLIENT_ID: "x",
  GMAIL_CLIENT_SECRET: "x",
  OUTLOOK_CLIENT_ID: "x",
  OUTLOOK_CLIENT_SECRET: "x",
};

/** The wire format of encryptForStorage: base64url(iv || ciphertext || tag). */
async function encrypt(plain: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new Uint8Array(32).fill(0x5a), "AES-GCM", false, ["encrypt"]);
  const iv = new Uint8Array(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain)));
  return btoa(String.fromCharCode(...iv, ...ct)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

// ── Providers ───────────────────────────────────────────────────────────────

const GMAIL_LABELS = [
  { id: "INBOX", name: "INBOX", type: "system" },
  { id: "TRASH", name: "TRASH", type: "system" },
  { id: "SPAM", name: "SPAM", type: "system" },
  { id: "Label_1", name: "Receipts", type: "user" },
  { id: "Label_2", name: "Papierkorb", type: "user" },
];
const GRAPH_FOLDERS = [
  { id: "AAinbox", displayName: "Inbox", parentFolderId: "AAroot", totalItemCount: 3, childFolderCount: 0 },
  { id: "AAtrash", displayName: "Gelöschte Elemente", parentFolderId: "AAroot", totalItemCount: 1, childFolderCount: 1 },
  { id: "AAsub", displayName: "Old", parentFolderId: "AAtrash", totalItemCount: 0, childFolderCount: 0 },
  { id: "AAwork", displayName: "Work", parentFolderId: "AAroot", totalItemCount: 2, childFolderCount: 0 },
  { id: "AAempty", displayName: "Empty", parentFolderId: "AAroot", totalItemCount: 0, childFolderCount: 0 },
];

/** Every provider request that would change the mailbox. */
let writes: string[] = [];
let reads = 0;

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function provider(url: URL, method: string): Response {
  if (method !== "GET") writes.push(`${method} ${url.pathname}`);
  else reads++;
  if (url.host === "gmail.googleapis.com") {
    if (url.pathname.endsWith("/labels")) return answer({ labels: GMAIL_LABELS });
    return answer({ id: "m1", threadId: "t1", labelIds: ["INBOX"] });
  }
  const path = decodeURIComponent(url.pathname);
  if (path.endsWith("/$batch")) return answer({ responses: [] });
  const one = /\/mailFolders\/([^/]+)$/i.exec(path);
  if (one && method === "GET") {
    const id = one[1] === "deleteditems" ? "AAtrash" : one[1] === "inbox" ? "AAinbox" : one[1];
    const folder = GRAPH_FOLDERS.find((f) => f.id === id);
    return folder ? answer(folder) : answer({ error: { code: "ErrorItemNotFound", message: "gone" } }, 404);
  }
  const children = /\/mailFolders\/([^/]+)\/childFolders$/i.exec(path);
  if (children) return answer({ value: GRAPH_FOLDERS.filter((f) => f.parentFolderId === children[1]) });
  if (/\/mailFolders$/i.test(path)) return answer({ value: GRAPH_FOLDERS.filter((f) => f.parentFolderId === "AAroot") });
  if (method === "DELETE") return new Response(null, { status: 204 });
  return answer({ id: "m1-new", parentFolderId: "AAwork" }, method === "POST" ? 201 : 200);
}

const postgrest = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.host !== "gmail.googleapis.com" && url.host !== "graph.microsoft.com") return postgrest(input, init);
  return Promise.resolve(provider(url, (init?.method ?? "GET").toUpperCase()));
}) as typeof fetch;

type Provider = "gmail" | "outlook" | "imap";

async function inbox(kind: Provider): Promise<Row> {
  const secret = await encrypt("invented");
  return {
    ...world().inboxes[0],
    provider: kind,
    ...(kind === "imap"
      ? {
        imap_host: "imap.example.com",
        imap_port: 993,
        imap_security: "tls",
        imap_username: "owner@example.com",
        imap_password: secret,
      }
      : {
        oauth_access_token: secret,
        oauth_refresh_token: secret,
        oauth_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      }),
  };
}

async function call(kind: Provider, tool: string, args: Row, scopes: string[], headers = {}): Promise<Outcome> {
  writes = [];
  reads = 0;
  const w = world({ key: dashboardKey({ scopes }), inboxes: [await inbox(kind)] });
  return await run(w, rpc("tools/call", { name: tool, arguments: { inbox_id: INBOX, ...args } }, { headers }), ENV);
}

/** The mailboxes one IMAP call sees, and every command it sent. */
async function callImap(
  mailboxes: FakeMailbox[],
  tool: string,
  args: Row,
  scopes: string[],
  capabilities?: string[],
): Promise<{ out: Outcome; boxes: FakeMailbox[]; commands: string[] }> {
  const servers: FakeImapServer[] = [];
  const boxes = structuredClone(mailboxes);
  const original = ImapClient.connect;
  ImapClient.connect = () => {
    const server = new FakeImapServer({ mailboxes: boxes, ...(capabilities ? { capabilities } : {}) });
    servers.push(server);
    const client = server.client();
    // The real connect() learns these at sign-in, which the fake skips.
    if (capabilities) Object.assign(client, { capabilities: new Set(capabilities) });
    return Promise.resolve(client);
  };
  try {
    const out = await call("imap", tool, args, scopes);
    return { out, boxes: servers.at(-1)?.mailboxes ?? boxes, commands: servers.flatMap((s) => s.commands) };
  } finally {
    ImapClient.connect = original;
  }
}

const box = (name: string, attrs: string[] = [], uids: number[] = []): FakeMailbox => ({
  name,
  attrs,
  messages: uids.map((uid) => fakeTextMessage(uid)),
});
const MAILBOXES = [
  box("INBOX", [], [1, 2]),
  box("Work", [], [7]),
  box("Empty"),
  box("Spam", ["\\Junk"]),
  box("Müll", ["\\Trash"]),
  box("Müll/2025"),
  box("Papierkorb"),
];
const uids = (boxes: FakeMailbox[], name: string) => boxes.find((b) => b.name === name)?.messages.length;

/** Exactly what a missing delete:email costs on email_delete itself. */
function assertNeedsDelete(out: Outcome, label: string): void {
  assertEquals(out.status, 403, `${label}: ${out.text.slice(0, 300)}`);
  assertEquals(out.body.error?.code, -32004, label);
  assertEquals(out.body.error.data.required_scope, "delete:email", label);
  assert(out.headers["www-authenticate"]?.includes("insufficient_scope"), `${label}: ${out.headers["www-authenticate"]}`);
  assert(out.headers["www-authenticate"].includes("delete:email"), label);
}
function assertAllowed(out: Outcome, label: string): void {
  assertEquals(out.status, 200, `${label}: ${out.text.slice(0, 300)}`);
  assertEquals(out.body.error, undefined, label);
  assertEquals(out.body.result.isError ?? false, false, `${label}: ${out.text.slice(0, 300)}`);
}

const ROUTES: Array<[string, (dest: string, id: string) => Row]> = [
  ["email_move", (d, id) => ({ message_id: id, destination_folder_id: d })],
  ["email_move_batch", (d, id) => ({ message_ids: [id], destination_folder_id: d })],
  ["email_organize", (d, id) => ({ action: "move", message_ids: [id], destination_folder_id: d })],
  ["email_search_and_move", (d) => ({ from: "sender1@example.com", destination_folder_id: d })],
];

// ── Moves and copies ────────────────────────────────────────────────────────

Deno.test("Gmail: no move tool files mail in Trash without delete:email", async () => {
  for (const [tool, args] of ROUTES) {
    for (const dest of ["trash", "TRASH", "deleted"]) {
      const out = await call("gmail", tool, args(dest, "m1"), NO_DELETE);
      assertNeedsDelete(out, `${tool} ${dest}`);
      assertEquals(writes, [], `${tool} ${dest}`);
    }
  }
});

Deno.test("Outlook: nor by well-known name, localised name, opaque id, or a folder inside it", async () => {
  for (const [tool, args] of ROUTES) {
    for (const dest of ["trash", "deleteditems", "recoverableitemsdeletions", "Gelöschte Elemente", "AAtrash", "AAsub"]) {
      const out = await call("outlook", tool, args(dest, "m1"), NO_DELETE);
      assertNeedsDelete(out, `${tool} ${dest}`);
      assertEquals(writes, [], `${tool} ${dest}`);
    }
  }
});

Deno.test("IMAP: nor by alias, special-use flag, localised name, or a folder inside it", async () => {
  for (const [tool, args] of ROUTES) {
    for (const dest of ["trash", "Müll", "Müll/2025", "Papierkorb"]) {
      const { out, boxes } = await callImap(MAILBOXES, tool, args(dest, "INBOX:1"), NO_DELETE);
      assertNeedsDelete(out, `${tool} ${dest}`);
      assertEquals(uids(boxes, "INBOX"), 2, `${tool} ${dest}`);
    }
  }
});

Deno.test("copying into Trash is refused the same way", async () => {
  for (const args of [{ message_id: "INBOX:1" }, { message_ids: ["INBOX:1"] }]) {
    const tool = "message_id" in args ? "email_copy" : "email_copy_batch";
    const { out, boxes } = await callImap(MAILBOXES, tool, { ...args, destination_folder_id: "Müll" }, NO_DELETE);
    assertNeedsDelete(out, tool);
    assertEquals(uids(boxes, "Müll"), 0);
  }
  assertNeedsDelete(await call("outlook", "email_copy", { message_id: "m1", destination_folder_id: "AAtrash" }, NO_DELETE), "outlook");
});

Deno.test("a name every provider reads as Trash is refused before any provider call", async () => {
  for (const kind of ["gmail", "outlook"] as const) {
    await call(kind, "email_move", { message_id: "m1", destination_folder_id: "trash" }, NO_DELETE);
    assertEquals(reads + writes.length, 0, kind);
  }
  const { commands } = await callImap(MAILBOXES, "email_move", { message_id: "INBOX:1", destination_folder_id: "Papierkorb" }, NO_DELETE);
  assertEquals(commands, []);
});

Deno.test("the refusal is the one email_delete gives", async () => {
  const del = await call("gmail", "email_delete", { action: "delete", message_id: "m1" }, NO_DELETE);
  const move = await call("outlook", "email_move", { message_id: "m1", destination_folder_id: "AAtrash" }, NO_DELETE);
  assertEquals(del.body.error.data, move.body.error.data);
  assertEquals(del.headers["www-authenticate"], move.headers["www-authenticate"]);
  assertEquals(del.body.error.message.replace("email_delete", "email_move"), move.body.error.message);
});

Deno.test("other folders, Spam, and moving out of Trash need only manage:folders", async () => {
  for (const dest of ["Receipts", "Papierkorb", "spam", "inbox"]) {
    assertAllowed(await call("gmail", "email_move", { message_id: "m1", destination_folder_id: dest }, NO_DELETE), `gmail ${dest}`);
  }
  for (const dest of ["Work", "AAwork", "junkemail", "inbox"]) {
    assertAllowed(await call("outlook", "email_move", { message_id: "m1", destination_folder_id: dest }, NO_DELETE), `outlook ${dest}`);
  }
  for (const dest of ["Work", "spam"]) {
    assertAllowed((await callImap(MAILBOXES, "email_move", { message_id: "INBOX:1", destination_folder_id: dest }, NO_DELETE)).out, dest);
  }
  const trashed = MAILBOXES.map((b) => b.name === "Müll" ? box("Müll", ["\\Trash"], [4]) : b);
  const { out, boxes } = await callImap(trashed, "email_move", { message_id: "Müll:4", destination_folder_id: "INBOX" }, NO_DELETE);
  assertAllowed(out, "out of Trash");
  assertEquals(uids(boxes, "Müll"), 0);
});

Deno.test("Gmail: a move to Trash is messages.trash, any other move is messages.modify", async () => {
  for (const [tool, args] of ROUTES.slice(0, 3)) {
    for (const [dest, method] of [["trash", "trash"], ["TRASH", "trash"], ["Receipts", "modify"], ["spam", "modify"]]) {
      assertAllowed(await call("gmail", tool, args(dest, "m1"), ALL_SCOPES), `${tool} ${dest}`);
      assertEquals(writes, [`POST /gmail/v1/users/me/messages/m1/${method}`], `${tool} ${dest}`);
    }
  }
});

Deno.test("with delete:email every one of those moves still works", async () => {
  assertAllowed(await call("gmail", "email_move", { message_id: "m1", destination_folder_id: "trash" }, ALL_SCOPES), "gmail");
  for (const dest of ["trash", "AAtrash"]) {
    assertAllowed(await call("outlook", "email_move", { message_id: "m1", destination_folder_id: dest }, ALL_SCOPES), `outlook ${dest}`);
  }
  for (const dest of ["trash", "Müll"]) {
    const { out, boxes } = await callImap(MAILBOXES, "email_move", { message_id: "INBOX:1", destination_folder_id: dest }, ALL_SCOPES);
    assertAllowed(out, dest);
    assertEquals(uids(boxes, "Müll"), 1);
  }
});

// ── Folders ─────────────────────────────────────────────────────────────────

Deno.test("deleting a folder that holds mail needs delete:email; an empty one does not", async () => {
  const work = await callImap(MAILBOXES, "folder_delete", { folder_id: "Work" }, NO_DELETE);
  assertNeedsDelete(work.out, "imap Work");
  assertEquals(uids(work.boxes, "Work"), 1);
  assertNeedsDelete(await call("outlook", "folder_delete", { folder_id: "AAwork" }, NO_DELETE), "outlook Work");
  assertEquals(writes, []);

  const empty = await callImap(MAILBOXES, "folder_delete", { folder_id: "Empty" }, NO_DELETE);
  assertAllowed(empty.out, "imap Empty");
  assertEquals(uids(empty.boxes, "Empty"), undefined);
  assertAllowed(await call("outlook", "folder_delete", { folder_id: "AAempty" }, NO_DELETE), "outlook Empty");
  assertAllowed((await callImap(MAILBOXES, "folder_delete", { folder_id: "Work" }, ALL_SCOPES)).out, "with delete:email");
});

Deno.test("deleting a Gmail label only takes the label off, so it stays allowed", async () => {
  assertAllowed(await call("gmail", "folder_delete", { folder_id: "Label_1" }, NO_DELETE), "api");
  const overImap = await callImap(MAILBOXES, "folder_delete", { folder_id: "Work" }, NO_DELETE, ["IMAP4rev1", "UIDPLUS", "MOVE", "X-GM-EXT-1"]);
  assertAllowed(overImap.out, "imap");
});

Deno.test("IMAP: a folder cannot be renamed into Trash without delete:email", async () => {
  const into = await callImap(MAILBOXES, "folder_rename", { folder_id: "Work", new_name: "Müll/Work" }, NO_DELETE);
  assertNeedsDelete(into.out, "rename");
  assertEquals(uids(into.boxes, "Work"), 1);
  assertAllowed((await callImap(MAILBOXES, "folder_rename", { folder_id: "Work", new_name: "Jobs" }, NO_DELETE)).out, "plain rename");
});

// ── Drafts ──────────────────────────────────────────────────────────────────

Deno.test("IMAP: draft_delete and draft_update cannot expunge received mail without delete:email", async () => {
  for (const [tool, extra] of [["draft_delete", {}], ["draft_update", { subject: "x", body: "y" }]] as const) {
    const { out, boxes } = await callImap(MAILBOXES, tool, { draft_id: "INBOX:1", ...extra }, NO_DELETE);
    assertEquals(out.body.result?.isError, true, `${tool}: ${out.text.slice(0, 300)}`);
    assertEquals(uids(boxes, "INBOX"), 2, tool);
  }
});

Deno.test("IMAP: real drafts are still discarded, flagged or in the Drafts folder", async () => {
  const drafts = [...MAILBOXES, box("Entwürfe", ["\\Drafts"], [3]), {
    name: "Elsewhere",
    messages: [{ ...fakeTextMessage(5), flags: ["\\Draft"] }],
  }];
  for (const id of ["Entwürfe:3", "Elsewhere:5"]) {
    const { out, boxes } = await callImap(drafts, "draft_delete", { draft_id: id }, NO_DELETE);
    assertAllowed(out, id);
    assertEquals(uids(boxes, id.split(":")[0]), 0, id);
  }
});

// ── Bulk plans, undo, automations ───────────────────────────────────────────

Deno.test("a move plan into Trash prepared by another key is not run without delete:email", async () => {
  for (const [intoTrash, code] of [[true, "scope_denied"], [new Error("down"), "destination_check_failed"]] as const) {
    let executed = 0;
    let updates = 0;
    const row = {
      id: "99999999-9999-4999-8999-999999999999",
      workspace_id: "w",
      inbox_id: INBOX,
      api_key_id: "k",
      operation: "email_move_batch",
      action: "move_batch",
      scope: { message_ids: ["INBOX:1"], destination_id: "Müll", permanent: false, description: "" },
      scope_encrypted: false,
      match_count: 1,
      scope_kind: "ids",
      permanent: false,
      status: "pending",
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    };
    // deno-lint-ignore no-explicit-any
    const query: any = new Proxy({}, {
      get: (_t, name) => {
        if (name === "then") return undefined;
        if (name === "maybeSingle" || name === "single") return () => Promise.resolve({ data: row, error: null });
        return () => {
          if (name === "update") updates++;
          return query;
        };
      },
    });
    const result = await runBulkExecute(
      {
        // deno-lint-ignore no-explicit-any
        db: { from: () => query } as any,
        encrypt: (s) => Promise.resolve(s),
        decrypt: (s) => Promise.resolve(s),
        // deno-lint-ignore no-explicit-any
        compatibility: () => ({}) as any,
        execute: () => {
          executed++;
          return Promise.resolve({ succeeded: 1, failed: 0, error_code: null });
        },
        isTrash: () => intoTrash instanceof Error ? Promise.reject(intoTrash) : Promise.resolve(intoTrash),
        appUrl: "https://example.com",
      },
      { id: "k", workspace_id: "w", name: "k", inbox_ids: null, scopes: ["manage:folders"] },
      { plan_id: row.id },
    );
    assertEquals(result.logErrorCode, code);
    assertEquals([executed, updates], [0, 0], "nothing ran and the plan stays pending");
  }
});

Deno.test("Undo is not offered back into Trash without delete:email", () => {
  const input = {
    action: "move_batch" as const,
    inbox: { id: INBOX, provider: "imap" },
    requested: 1,
    succeeded: ["Trash:1"],
    failed: 0,
    newIds: { "Trash:1": "INBOX:9" },
    permanent: false,
    destination: "INBOX",
    stopped: false,
  };
  assertEquals(undoTarget(input, ["manage:folders"]), null);
  assertEquals(undoTarget(input, ["manage:folders", "delete:email"])?.back, "Trash");
});

Deno.test("an automation cannot delete through Gmail's Trash label; elsewhere it is only a word", () => {
  for (const label of ["Trash", " TRASH "]) assertEquals(labelTargetFor("gmail", label).ok, false);
  assertEquals(labelTargetFor("gmail", "Trash day").ok, true);
  assertEquals(labelTargetFor("outlook", "Trash").ok, true);
  assertEquals(labelTargetFor("imap", "Trash").ok, true);
});

Deno.test("a refused call releases its idempotency key, so the retry after a step-up runs", async () => {
  const out = await call("outlook", "email_move", {
    message_id: "m1",
    destination_folder_id: "AAtrash",
    idempotency_key: "step-up-retry-1",
  }, NO_DELETE);
  assertNeedsDelete(out, "keyed move");
  assert(out.labels.includes("DELETE outbound_idempotency"), out.labels.join(", "));
});
