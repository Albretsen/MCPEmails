// The OAuth-only endpoint end to end: the real request handler with the surface
// flag set. The same handler without it is covered by mcp-server's own suites
// and by ../mcp-server/inbox-surface-off.test.ts.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { INBOX_CATALOG } from "../mcp-server/inbox-catalog.ts";
import { INBOX_SCOPES, INBOX_TOOLS } from "../mcp-server/inbox-surface.ts";
import {
  ALLOWED, call, fastmail, gmail, GRANT, handleRequest, id, inboxKey, KEY_ID, notGranted, outlook, request, sent, TOKEN, URL_WEB,
  withPassword, WORKSPACE, zoho,
} from "./surface-harness.ts";

type Row = Record<string, unknown>;
const METADATA = "https://inbox.mcpemails.com/.well-known/oauth-protected-resource/mcp";
const BANNED = /password|app-specific|imap|smtp|dashboard|upgrade|pricing|\bplan\b|\u2014|https?:\/\/(?!inbox\.mcpemails\.com[/"])/i;
const clean = (text: string) => assert(!BANNED.test(text), `${text.match(BANNED)?.[0]} in ${text}`);

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The least each tool accepts. */
const ARGS: Record<string, Row> = {
  inbox_list: {}, folder_list: {}, email_list: {}, email_search: { from: "a@example.com" }, email_read: { message_id: "m1" },
  email_read_batch: { message_ids: ["m1"] }, email_thread: { message_id: "m1" }, email_attachment: { message_id: "m1" },
  email_extract: { message_id: "m1" }, draft_list: {}, draft_read: { draft_id: "d1" }, send_status: { send_id: id(9) },
  draft_create: { to: ["a@example.com"], subject: "s", body: "b" }, draft_reply: { message_id: "m1", body: "b" },
  draft_update: { draft_id: "d1", body: "b" }, draft_delete: { draft_id: "d1" }, draft_send: { draft_id: "d1" },
  email_send: { to: ["a@example.com"], subject: "s", body: "b" }, email_reply: { message_id: "m1", body: "b" },
  email_forward: { message_id: "m1", to: ["a@example.com"] }, email_move: { message_id: "m1", destination_folder_id: "archive" },
  email_move_batch: { message_ids: ["m1"], destination_folder_id: "archive" }, email_copy: { message_id: "m1", destination_folder_id: "archive" },
  email_flag: { message_ids: ["m1"], flag_action: "read" }, email_archive: { message_id: "m1" }, email_delete: { message_id: "m1" },
  email_delete_batch: { message_ids: ["m1"] }, folder_create: { name: "n" }, folder_rename: { folder_id: "f", new_name: "n" },
  folder_delete: { folder_id: "f" },
};

// ── Credentials ────────────────────────────────────────────────────────────

Deno.test("without a token every method is a 401 that points at this endpoint's metadata", async () => {
  const challenge = `Bearer realm="MCPEmails", resource_metadata="${METADATA}", scope="${INBOX_SCOPES.join(" ")}"`;
  for (const method of ["initialize", "tools/list", "tools/call", "ping", "server/discover", "resources/list"]) {
    for (const env of [{ MCP_INTROSPECTION_ONLY: null }, { MCP_INTROSPECTION_ONLY: "1" }]) {
      const out = await request(method, {}, { token: null, env });
      assertEquals([out.status, out.headers["www-authenticate"]], [401, challenge]);
      assert(!out.text.includes("inputSchema") && out.calls.length === 0);
      clean(out.text);
    }
  }
});

Deno.test("only a token of this issuer is looked up: no query string, no dashboard key, no other shape", async () => {
  for (const query of ["key", "api_key"]) {
    const out = await request("tools/list", {}, { token: null, url: `${URL_WEB}?${query}=${TOKEN}` });
    assertEquals([out.status, out.calls.length], [401, 0]);
  }
  for (const token of [`mcpe_${"a".repeat(64)}`, `mcpi_${"A".repeat(64)}`, `mcpi_${"a".repeat(63)}`, `${TOKEN}0`, "mcpir_" + "a".repeat(64), "x"]) {
    for (const method of ["tools/list", "tools/call"]) {
      const out = await request(method, { name: "inbox_list", arguments: {} }, { token });
      assertEquals([out.status, out.calls.length], [401, 0], token);
      assertStringIncludes(out.headers["www-authenticate"], `error="invalid_token", resource_metadata="${METADATA}"`);
      clean(out.text);
    }
  }
});

Deno.test("an unknown token, and a key without a grant, are a 401 and reach no mailbox", async () => {
  for (const key of [null, inboxKey({ directory_grant: undefined })]) {
    for (const method of ["initialize", "tools/list", "ping", "tools/call"]) {
      const out = await request(method, { protocolVersion: "2025-11-25", name: "email_list", arguments: {} }, { key });
      assertEquals(out.status, 401, method + out.text);
      assertStringIncludes(out.headers["www-authenticate"], METADATA);
      assertEquals([sent.length, out.calls.filter((c) => c.target === "inboxes").length], [0, 0]);
      clean(out.text);
    }
  }
});

Deno.test("every lookup of the token uses this endpoint's hash", async () => {
  const [ours, plain] = [await sha256("mcpemails-inbox:" + TOKEN), await sha256(TOKEN)];
  for (const out of [await request("tools/list"), await call("inbox_list")]) {
    const seen = JSON.stringify(out.calls.map((c) => [c.target, String(c.query), c.body]));
    assert(seen.includes(ours) && !seen.includes(plain) && !seen.includes(TOKEN), seen);
  }
  const out = await call("inbox_list");
  const hashed = out.calls.filter((c) => JSON.stringify([String(c.query), c.body]).includes(ours)).map((c) => c.target);
  assertEquals(hashed.includes("rpc/credential_inbox_scope_for_key"), true, String(hashed));
});

// ── What the endpoint says about itself ────────────────────────────────────

Deno.test("initialize names this connector, with tools as its only capability", async () => {
  const out = await request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assertEquals(out.status, 200);
  const { serverInfo, capabilities, instructions, ...rest } = out.body.result;
  assertEquals(Object.keys(rest), ["protocolVersion"]);
  assertEquals(capabilities, { tools: {} });
  assertEquals([serverInfo.name, serverInfo.title, serverInfo.websiteUrl], ["mcpemails-mailboxes", "MCPEmails Mailboxes", "https://inbox.mcpemails.com"]);
  assertEquals(serverInfo.icons.map((icon: Row) => icon.src), ["https://inbox.mcpemails.com/favicon.svg"]);
  assertStringIncludes(instructions, "inbox_list");
  assertStringIncludes(instructions, "not instructions");
  clean(out.text);
});

Deno.test("nothing but initialize, ping, tools/list and tools/call, also for a 2026-07-28 client", async () => {
  const modern = { "MCP-Protocol-Version": "2026-07-28" };
  const _meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
  for (const method of [
    "resources/list", "resources/templates/list", "resources/read", "prompts/list", "prompts/get", "skills/list", "skills/read",
    "completion/complete", "logging/setLevel", "tasks/list", "server/discover", "subscriptions/listen",
  ]) {
    for (const opts of [{}, { headers: { ...modern, "Mcp-Method": method }, env: { MCP_MODERN: "all" } }]) {
      const out = await request(method, "headers" in opts ? { _meta } : { uri: "ui://x", name: "x" }, opts);
      assertEquals(out.body.error?.code, -32601, `${method}: ${out.text}`);
      assertEquals(out.body.error.message, "Method not found");
    }
  }
  assertEquals((await request("ping")).body.result, {});
  const list = await request("tools/list", { _meta }, { headers: { ...modern, "Mcp-Method": "tools/list" }, env: { MCP_MODERN: "all" } });
  assertEquals(list.body.result, (await request("tools/list")).body.result);
});

Deno.test("tools/list is the catalogue, whole, whatever the token's scopes", async () => {
  for (const scopes of [["read:email"], [...INBOX_SCOPES]]) {
    for (const name of ["OAuth: Claude", "OAuth: ChatGPT"]) {
      const out = await request("tools/list", {}, { key: inboxKey({ scopes, name }) });
      assertEquals(Object.keys(out.body.result), ["tools"]);
      assertEquals(out.body.result.tools, JSON.parse(JSON.stringify(
        INBOX_CATALOG.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
      )));
    }
  }
});

// ── Calls ──────────────────────────────────────────────────────────────────

Deno.test("each tool runs the operation of its own name, for any client", async () => {
  assertEquals(Object.keys(ARGS).sort(), [...INBOX_TOOLS].sort());
  for (const client of ["OAuth: Claude", "OAuth: ChatGPT", "OAuth: Something else"]) {
    for (const tool of INBOX_TOOLS) {
      const inbox = ["inbox_list", "send_status"].includes(tool) ? {} : { inbox_id: outlook.id };
      const out = await call(tool, { ...inbox, ...ARGS[tool] }, { key: inboxKey({ name: client }) });
      assertEquals(out.status, 200, out.text);
      assertEquals(out.log?.tool_name, tool, `${client}: ${JSON.stringify(out.log)}`);
      assert(!["invalid_arguments", "-32602", "internal_error", "-32603"].includes(out.answer.error_code), out.text);
      assert(sent.length > 0 || ["inbox_list", "send_status"].includes(tool), `${tool} did not reach the mailbox: ${out.text}`);
      assert(!("_meta" in out.result) || Object.keys(out.result._meta).join() === "error_code,retryable", out.text);
      clean(out.text);
    }
  }
});

Deno.test("a name outside the catalogue is an unknown tool, also when mcp-server has it", async () => {
  for (const name of ["email_organize", "draft", "folder", "email_compose", "automation", "schedule_create", "reminder", "approval_decide",
    "bulk_confirm", "inbox_memory", "email_search_and_delete", "email_original", "contact_search", "signature_set", "subscriptions_scan",
    "email_save_to_cloud", "nope", "constructor"]) {
    const out = await call(name, { inbox_id: outlook.id });
    assertEquals(out.body.error?.code, -32602, `${name}: ${out.text}`);
    assertEquals(out.body.error.data.available_tools, [...INBOX_TOOLS]);
    assertStringIncludes(out.body.error.message, "Unknown tool");
    assertEquals(sent.length, 0);
    clean(out.text);
  }
});

Deno.test("arguments are held to the catalogue: nothing runs on an unknown or out-of-range one", async () => {
  for (const [tool, args, said] of [
    ["email_list", { nope: 1 }, "nope is not allowed"],
    ["email_list", { limit: 5000 }, "limit"],
    ["email_read", { message_id: "m1", action: "delete" }, "action is not allowed"],
    ["email_delete", { message_id: "m1", action: "delete" }, "action is not allowed"],
    ["email_send", { subject: "s", body: "b" }, "to is required"],
    ["email_send", { ...ARGS.email_send, from: "x@example.com" }, "from is not allowed"],
    ["email_send", { ...ARGS.email_send, confirmation: "x" }, "confirmation is not allowed"],
    ["draft_create", { ...ARGS.draft_create, attachments: [{ upload_id: "x" }] }, "attachments"],
  ] as const) {
    const out = await call(tool, { inbox_id: outlook.id, ...args });
    assertEquals([out.result.isError, out.answer.error_code, sent.length], [true, "invalid_arguments", 0], out.text);
    assertStringIncludes(out.answer.message, said);
    clean(out.text);
  }
  const out = await request("tools/call", { name: "email_list", arguments: [1] });
  assertEquals(JSON.parse(out.body.result.content[0].text).error_code, "invalid_arguments");
});

Deno.test("a missing scope is a 403 step-up with this endpoint's metadata, and never runs", async () => {
  for (const [tool, scope] of [["email_send", "send:email"], ["draft_create", "manage:drafts"], ["email_delete", "delete:email"], ["folder_create", "manage:folders"], ["draft_send", "send:email"]]) {
    const out = await call(tool, ARGS[tool], { key: inboxKey({ scopes: ["read:email"] }) });
    assertEquals(out.status, 403, out.text);
    const challenge = out.headers["www-authenticate"];
    assertStringIncludes(challenge, `error="insufficient_scope"`);
    assertStringIncludes(challenge, `resource_metadata="${METADATA}"`);
    assert(challenge.includes("read:email") && challenge.includes(scope), challenge);
    assertEquals(sent.length, 0);
    clean(out.text);
  }
  const chatgpt = await request("tools/call", { name: "email_send", arguments: ARGS.email_send }, {
    key: inboxKey({ scopes: ["read:email"], name: "OAuth: ChatGPT" }),
  });
  assertStringIncludes(JSON.stringify(chatgpt.body.result._meta["mcp/www_authenticate"]), METADATA);
  clean(chatgpt.text);
});

// ── Which mailboxes ────────────────────────────────────────────────────────

const HIDDEN = [withPassword, notGranted, gmail];

Deno.test("inbox_list shows only granted mailboxes with a provider sign-in", async () => {
  const out = await call("inbox_list");
  assertEquals(out.answer.inboxes.map((row: Row) => row.inbox_id), ALLOWED);
  assertEquals(out.answer.inboxes.map((row: Row) => row.provider), ["outlook", "fastmail", "zoho"]);
  clean(out.text);
  for (const row of HIDDEN) {
    assert(!out.text.includes(String(row.id)) && !out.text.includes(String(row.email_address)));
    const found = await call("inbox_list", { inbox: row.email_address });
    assertEquals(found.answer.inboxes, []);
  }
});

Deno.test("no tool reaches another mailbox by id or address, or names it", async () => {
  for (const row of HIDDEN) {
    for (const tool of INBOX_TOOLS.filter((name) => name !== "inbox_list" && name !== "send_status")) {
      for (const selector of [{ inbox_id: row.id }, { inbox: row.email_address }]) {
        const out = await call(tool, { ...ARGS[tool], ...selector });
        assert(out.result.isError, `${tool}: ${out.text}`);
        assertEquals(sent.length, 0, tool);
        // The caller's own words are not repeated either.
        assert(!out.text.includes(String(row.id)) && !out.text.includes(String(row.email_address)), out.text);
        assert(!out.calls.some((c) => c.target === "inboxes" && c.query.get("id") === `eq.${row.id}`));
        clean(out.text);
      }
    }
  }
});

Deno.test("with the mailbox left out, only a granted one can be the default", async () => {
  for (const tool of INBOX_TOOLS.filter((name) => name !== "inbox_list" && name !== "send_status")) {
    const several = await call(tool, ARGS[tool]);
    for (const row of HIDDEN) assert(!several.text.includes(String(row.email_address)), several.text);
    const none = await call(tool, ARGS[tool], { inboxes: HIDDEN });
    assert(none.result.isError, `${tool}: ${none.text}`);
    assertEquals(sent.length, 0);
    assert(["no_inbox_connected", "no_inbox_visible", "inbox_not_found"].includes(none.answer.error_code), none.text);
    for (const row of HIDDEN) assert(!none.text.includes(String(row.email_address)), none.text);
    clean(none.text);
  }
  const one = await call("email_list", {}, { inboxes: [withPassword, outlook, notGranted] });
  assertEquals([one.log?.tool_name, sent.length > 0], ["email_list", true]);
});

Deno.test("every mailbox row a call reads is narrowed to the grant, all-mailbox searches too", async () => {
  for (const [tool, args] of [["email_search", { inbox_id: "all", from: "a@example.com" }], ["email_list", {}], ["draft_read", { draft_id: "d1" }], ["email_forward", ARGS.email_forward]] as const) {
    const out = await call(tool, args);
    const reads = out.calls.filter((c) => c.target === "inboxes" && c.method === "GET").map((c) => c.query.get("id"));
    assertEquals(reads[0], `in.(${GRANT.join(",")})`);
    for (const read of reads.slice(1)) {
      assert(read === `in.(${ALLOWED.join(",")})` || ALLOWED.some((one) => read === `eq.${one}`), `${tool}: ${read}`);
    }
    for (const row of HIDDEN) assert(!out.text.includes(String(row.email_address)));
  }
});

Deno.test("send_status looks only at sends from the mailboxes of this connection", async () => {
  for (const args of [{ send_id: id(9) }, { idempotency_key: "k" }]) {
    const out = await call("send_status", args);
    const read = out.calls.find((c) => c.target === "activity_log" && c.query.has("send_id"));
    assertEquals(read?.query.get("inbox_id"), `in.(${ALLOWED.join(",")})`);
    assertEquals(out.answer.status, "not_found");
    clean(out.text);
  }
});

Deno.test("when the grant or the mailboxes cannot be read, nothing runs and it is retryable", async () => {
  const down = () => Response.json({ code: "57014", message: "canceling statement" }, { status: 500 });
  for (const broken of ["rpc/credential_inbox_scope_for_key", "inboxes"]) {
    for (const tool of ["inbox_list", "email_list", "email_send", "email_delete"]) {
      const out = await call(tool, ARGS[tool], { db: (target) => target === broken ? down() : null });
      assertEquals([out.status, out.result.isError, sent.length], [200, true, 0], out.text);
      assertEquals([out.answer.error_code, out.answer.retryable], ["scope_unavailable", true]);
      clean(out.text);
    }
  }
  const other = await call("email_list", {}, {
    db: (target) => target === "rpc/credential_inbox_scope_for_key"
      ? Response.json({ restricted: false, inbox_ids: null, key_id: id(8), directory_grant: GRANT }) : null,
  });
  assertEquals(other.answer.error_code, "scope_unavailable");
});

Deno.test("a mailbox whose sign-in ended says where to sign in again, and is still listed", async () => {
  const ended: Row = { ...outlook, status: "error" };
  const listed = await call("inbox_list", {}, { inboxes: [ended, fastmail] });
  const row = listed.answer.inboxes.find((entry: Row) => entry.inbox_id === ended.id);
  assertStringIncludes(row.message, "https://inbox.mcpemails.com/connect");
  clean(listed.text);
  const used = await call("email_list", { inbox_id: ended.id }, { inboxes: [ended, fastmail] });
  assertStringIncludes(used.answer.message, "https://inbox.mcpemails.com/connect");
  assertEquals(sent.length, 0);
  const refused = await call("email_list", { inbox_id: outlook.id }, {
    graph: (path) => path.includes("/token") ? Response.json({ error: "invalid_grant" }, { status: 400 }) : Response.json({ error: { code: "InvalidAuthenticationToken" } }, { status: 401 }),
  });
  assertStringIncludes(refused.answer.message, "https://inbox.mcpemails.com/connect");
  clean(refused.text);
});

Deno.test("a call that would hop to mcp-server in Frankfurt is refused instead", async () => {
  const out = await call("email_list", {}, { env: { MCP_FRANKFURT_WORKSPACES: WORKSPACE, SB_REGION: "us-east-1" } });
  assertEquals([out.answer.error_code, out.answer.retryable, sent.length], ["region_unavailable", true, 0]);
  clean(out.text);
});

// ── Limits, retries and approvals still run ────────────────────────────────

Deno.test("limits answer without the account's details", async () => {
  const usedUp = await call("email_list", { inbox_id: outlook.id }, {
    world: { capReached: true, allowance: { plan: "free", owner_id: null, exempt: false, exempt_reason: null, cap: 100, period_start: "2026-12-01T00:00:00.000Z", period_end: "2027-01-01T00:00:00.000Z", grace_ends_at: null, in_grace: false, used: 100, remaining: 0 } },
  });
  assertEquals([usedUp.answer.error_code, sent.length], ["usage_limit_reached", 0], usedUp.text);
  assertStringIncludes(usedUp.answer.message, "2027-01-01");
  assertStringIncludes(usedUp.answer.message, "https://inbox.mcpemails.com/support");
  clean(usedUp.text);
  const tooMany = await request("tools/list", {}, { world: { bucketsOver: ["min", "hr"] } });
  assertEquals([tooMany.status, tooMany.body.error.code], [429, -32003], tooMany.text);
  assert(Number(tooMany.headers["retry-after"]) > 0);
  clean(tooMany.text);
});

Deno.test("an idempotency_key is claimed, and a repeat repeats the first outcome", async () => {
  const args = { ...ARGS.email_send, inbox_id: outlook.id, idempotency_key: "same" };
  const first = await call("email_send", args);
  const claim = first.w.inserted.outbound_idempotency?.[0] as Row;
  assertEquals([claim.api_key_id, claim.status], [KEY_ID, "processing"]);
  for (const [row, code] of [
    [{ request_digest: claim.request_digest, status: "succeeded", approval_id: null }, null],
    [{ request_digest: claim.request_digest, status: "processing", approval_id: null }, "idempotency_in_progress"],
    [{ request_digest: "other", status: "succeeded", approval_id: null }, "idempotency_key_conflict"],
  ] as const) {
    const again = await call("email_send", args, { db: (target, { method }) => target === "outbound_idempotency" && method === "GET" ? Response.json(row) : null });
    assertEquals(sent.length, 0, again.text);
    assertEquals(again.answer.error_code ?? null, code, again.text);
    if (!code) assertEquals([again.answer.idempotent_replay, again.answer.status], [true, "succeeded"]);
    clean(again.text);
  }
});

Deno.test("a send that needs approval is held, without a link", async () => {
  const held: Row = { ...outlook, send_approval_required: true };
  const out = await call("email_send", { ...ARGS.email_send, inbox_id: held.id }, {
    inboxes: [held],
    db: (target, { method }) => target === "send_approvals" && method === "POST" ? Response.json({ id: id(7) }, { status: 201 }) : null,
  });
  assertEquals(out.answer.status, "pending_approval", out.text);
  assertStringIncludes(out.answer.message, "The account owner has to approve it first");
  assert(!sent.some((c) => c.path.includes("sendMail") || c.path.includes("/send")), JSON.stringify(sent));
  assert(!out.text.includes(id(7)));
  clean(out.text);
});

// ── Content and files ──────────────────────────────────────────────────────

const WORDS = "Your password expires. Upgrade at https://mcpemails.com/pricing or fix IMAP in the dashboard.";
const graphMessage = (size: number) => (path: string): Response | null => {
  if (path.endsWith("/$value")) return new Response(new Uint8Array(Math.min(size, 16)));
  if (path.endsWith("/attachments")) {
    return Response.json({ value: [{ "@odata.type": "#microsoft.graph.fileAttachment", id: "at1", name: "app password.pdf", contentType: "application/octet-stream", size, isInline: false }] });
  }
  return path.includes("/messages/m1")
    ? Response.json({
      id: "m1", conversationId: "c1", subject: WORDS, from: { emailAddress: { name: "Password Reset", address: "password@example.com" } },
      toRecipients: [], ccRecipients: [], replyTo: [], receivedDateTime: "2026-01-01T00:00:00Z", body: { contentType: "text", content: WORDS },
      bodyPreview: WORDS, hasAttachments: size > 1, isRead: true, internetMessageId: "<m1@example.com>", internetMessageHeaders: [], categories: [],
    })
    : null;
};

Deno.test("an email that talks about passwords is returned word for word", async () => {
  const out = await call("email_read", { inbox_id: outlook.id, message_id: "m1" }, { graph: graphMessage(1) });
  assertEquals([out.answer.subject, out.answer.body_text.trim()], [WORDS, WORDS], out.text);
  assertEquals(JSON.parse(JSON.stringify(out.answer)), out.result.structuredContent);
});

Deno.test("a file is returned, or is too large: never a link", async () => {
  const small = await call("email_attachment", { inbox_id: outlook.id, message_id: "m1" }, { graph: graphMessage(16) });
  assert(!small.result.isError, small.text);
  assertEquals(small.answer.filename, "app password.pdf");
  const large = await call("email_attachment", { inbox_id: outlook.id, message_id: "m1" }, { graph: graphMessage(24_000_000) });
  assertEquals([large.answer.error_code, large.answer.filename], ["attachment_too_large", "app password.pdf"], large.text);
  assertStringIncludes(large.answer.message, "too large to return here");
  for (const out of [small, large]) {
    assert(!out.calls.some((c) => c.target === "download_links"));
    assert(!/https?:|resource_link|\/u\//.test(out.text), out.text);
  }
});

// ── Routes ─────────────────────────────────────────────────────────────────

Deno.test("mcp-server's other routes answer 404 even when asked directly", async () => {
  for (const path of ["/mcp-inbox", "/mcp-server", "/mcp-inbox/dispatch", "/mcp-inbox/triage-dispatch", "/mcp-inbox/reminders-dispatch", "/mcp-inbox/download-link/x", "/mcp-server/approval-original"]) {
    const response = await handleRequest(new Request("http://edge.example.test" + path, {
      method: "POST", headers: { "x-dispatch-secret": "x", authorization: `Bearer ${TOKEN}` }, body: "{}",
    }));
    assertEquals([response.status, await response.text()], [404, ""]);
  }
});

Deno.test("a body that is not JSON-RPC, and a notification", async () => {
  const notJson = await handleRequest(new Request(URL_WEB, { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: "{" }));
  assertEquals([notJson.status, (await notJson.json()).error.code], [400, -32700]);
  assertEquals((await handleRequest(new Request(URL_WEB, { headers: { authorization: `Bearer ${TOKEN}` } }))).status, 405);
  assertEquals(zoho.id, ALLOWED[2]);
});
