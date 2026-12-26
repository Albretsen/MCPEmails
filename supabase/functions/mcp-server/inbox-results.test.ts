// What leaves the OAuth-only endpoint, for every error code and notice the
// server can produce. Pure: the end-to-end half is in ../mcp-inbox/.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { DRAFT_KEPT_AFTER_SEND_NOTE } from "./draft-removal.ts";
import { buildUsageMeterNote } from "./usage-meter-note.ts";
import { unknownNewIdNote } from "./imap-copyuid.ts";
import { imapSearchStoppedEarlyNote } from "./imap-search-budget.ts";
import { missingPreviewsNote, partialFoldersNote, partialPageNote, partialPagingNote } from "./imap-search-partial.ts";
import { INBOX_CATALOG } from "./inbox-catalog.ts";
import {
  cleanBody,
  cleanToolResult,
  INBOX_ERROR_CODES,
  inboxArgumentErrorResult,
  inboxErrorResult,
  RESULT_FIELDS,
} from "./inbox-results.ts";
import { INBOX_TOOLS } from "./inbox-surface.ts";
import { allFoldersCappedNote, allFoldersExtrasDroppedNote } from "./include-folders-all.ts";
import { planOutlookFolderFanout } from "./search-folder-scope.ts";
import { buildUnappliedSearchNote } from "./search-translate.ts";
import { SENT_COPY_NOT_SAVED_NOTE } from "./sent-copy.ts";
import { ZOHO_REPLY_NOT_THREADED_NOTE } from "./zoho-oauth.ts";

// index.ts reads its environment at module load, so it is set before the import.
Deno.env.set("MCP_INTROSPECTION_ONLY", "1");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
const { PER_OPERATION_LISTING, TOOL_REGISTRY } = await import("./index.ts");

type Json = Record<string, unknown>;
const appUrl = "https://mcpemails.com";
const CONNECT = "https://inbox.mcpemails.com/connect";
const SUPPORT = "https://inbox.mcpemails.com/support";
const ctx = (tool: string, code: string | null = null) => ({ tool, code, appUrl });

/** Words and links no text of the server's own may have here. */
const BANNED = /password|app-specific|imap|smtp|dashboard|upgrade|pricing|\bplan\b|\bpro\b|2FA|\u2014|https?:\/\/(?!inbox\.mcpemails\.com\/(connect|support)\b)/i;
function clean(value: unknown) {
  const text = JSON.stringify(value);
  assert(!BANNED.test(text), `${text.match(BANNED)?.[0]} in ${text}`);
}
// deno-lint-ignore no-explicit-any
const read = (result: any) => JSON.parse(result.content[0].text) as Record<string, any>;

/** A server error with everything in it that must not get out. */
const loud = (extra: Json = {}): Json => ({
  content: [{ type: "text", text: "IMAP login failed for other@example.com. Create an app password, or upgrade at https://mcpemails.com/dashboard/billing." }],
  isError: true,
  ...extra,
});

Deno.test("every known code, on every tool, gives a text of this endpoint", () => {
  for (const code of INBOX_ERROR_CODES) {
    for (const tool of INBOX_TOOLS) {
      const result = cleanToolResult(loud(), ctx(tool, code));
      clean(result);
      const body = read(result);
      assert(result.isError === true && typeof body.message === "string" && body.message.length > 20, code);
      assertEquals(result._meta, { error_code: body.error_code, retryable: body.retryable });
      assert(!JSON.stringify(result).includes("other@example.com"));
    }
  }
});

Deno.test("a code nobody listed becomes internal_error, and an open send says so", () => {
  const listed = read(cleanToolResult(loud(), ctx("email_list", "smtp_password_missing")));
  assertEquals(listed.error_code, "internal_error");
  const sent = read(cleanToolResult(loud(), ctx("email_send", "smtp_password_missing")));
  assertEquals(sent.retryable, false);
  assertStringIncludes(sent.message, "not known whether the email was sent");
});

/** Codes in index.ts that only tools this endpoint does not have return. */
const ELSEWHERE = new Set(["invoice_status_unavailable", "cloud_upload_failed"]);

Deno.test("every code index.ts logs a tool call under is listed", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const from = source.indexOf("async function executeListInboxes(");
  const logged = [
    ...source.slice(from).matchAll(/logErrorCode(?::|\s=)\s"([a-z_0-9-]+)"/g),
    ...source.slice(from).matchAll(/toolError\((?:(?!toolError\()[\s\S]){0,900}?,\s*"([a-z_0-9-]+)",?\s*\)/g),
  ].map((match) => match[1]).filter((code) => !INBOX_CATALOG.some(({ name }) => name === code));
  assert(logged.length > 100);
  const missing = [...new Set(logged)].filter((code) => !INBOX_ERROR_CODES.includes(code) && !ELSEWHERE.has(code));
  assertEquals(missing.sort(), []);
});

Deno.test("a mailbox that must sign in again is sent to this host's connect page", () => {
  for (const code of ["auth_failed", "imap_auth_failed", "gmail_auth_failed", "outlook_auth_failed", "inbox_needs_reconnect"]) {
    assertStringIncludes(read(cleanToolResult(loud(), ctx("email_list", code))).message, CONNECT);
  }
  const listed = cleanToolResult({
    content: [],
    structuredContent: { inboxes: [
      { inbox_id: "a", email_address: "a@example.com", provider: "outlook", status: "reconnect_required", reconnect_url: `${appUrl}/auth/outlook`, hint: "Open the dashboard" },
      { inbox_id: "b", email_address: "b@example.com", provider: "imap", service: "fastmail", status: "parked", hint: "Upgrade to Pro" },
      { inbox_id: "c", email_address: "c@example.com", provider: "imap", service: "zoho" },
    ] },
  }, ctx("inbox_list"));
  clean(listed);
  const [first, second, third] = read(listed).inboxes;
  assertStringIncludes(first.message, CONNECT);
  assertStringIncludes(second.message, SUPPORT);
  assertEquals(third, { inbox_id: "c", email_address: "c@example.com", provider: "zoho", service: "zoho", status: "connected" });
});

Deno.test("the usage allowance: used up, when it resets, and only the support link", () => {
  const result = cleanToolResult(loud({
    _meta: { "com.mcpemails/usage_limit": {
      error_code: "usage_limit_reached", cap: 100, reset_at: "2027-01-01T00:00:00.000Z", upgrade_url: `${appUrl}/pricing`, retryable: false,
    } },
  }), ctx("email_send", "usage_limit_reached"));
  clean(result);
  assertEquals(read(result), {
    error_code: "usage_limit_reached",
    message: `The usage allowance for this account is used up, so nothing was done. It resets on 2027-01-01. Questions: ${SUPPORT}.`,
    retryable: false,
    reset_at: "2027-01-01T00:00:00.000Z",
  });
});

Deno.test("what is known about the delivery decides the text of a failed send", () => {
  const unknown = read(cleanToolResult(loud({ delivery_status: "unknown" }), ctx("email_send", "provider_error")));
  assertStringIncludes(unknown.message, "send_status");
  assertEquals([unknown.retryable, unknown.delivery_status], [false, "unknown"]);
  const refused = read(cleanToolResult(loud({ delivery_status: "not_sent" }), ctx("email_send", "provider_error")));
  assertStringIncludes(refused.message, "Nothing was sent.");
  assert(!refused.message.includes("send_status"));
});

Deno.test("a change the provider did not confirm is not offered for a blind retry; a read is", () => {
  const change = read(cleanToolResult(loud(), ctx("draft_create", "provider_error")));
  assertEquals(change.retryable, false);
  assertStringIncludes(change.message, "Check the mailbox");
  assertEquals(read(cleanToolResult(loud(), ctx("email_list", "provider_error"))).retryable, true);
});

Deno.test("the server's own schema errors keep the argument and get our words", () => {
  const result = cleanToolResult(loud({
    _meta: { "com.mcpemails/invalid_arguments": {
      error_code: "invalid_arguments",
      errors: [{ path: "arguments.since", keyword: "format", message: "see https://mcpemails.com/docs" }],
    } },
  }), ctx("email_search", "-32602"));
  clean(result);
  assertStringIncludes(read(result).message, "since has the wrong format");
  clean(inboxArgumentErrorResult([{ path: "arguments.limit", message: "must be at most 100" }]));
});

Deno.test("error details: a file's facts stay", () => {
  const facts = { error: "attachment_too_large", index: 0, filename: "password list.pdf", size_bytes: 11, max_bytes: 10, message: "Use the link https://mcpemails.com/u/x" };
  const body = read(cleanToolResult({ content: [{ type: "text", text: JSON.stringify(facts) }], isError: true }, ctx("email_attachment", "attachment_too_large")));
  assertStringIncludes(body.message, "too large to return here");
  assertEquals([body.filename, body.size_bytes, body.max_bytes], ["password list.pdf", 11, 10]);
});

Deno.test("error details: the files to choose from have the argument's name, and an unknown folder is named", () => {
  const files = { error: "attachment_index_out_of_range", total_attachments: 1, attachments: [{ index: 0, filename: "a.pdf", mime_type: "application/pdf", size_bytes: 3 }] };
  const file = read(cleanToolResult({ content: [{ type: "text", text: JSON.stringify(files) }], isError: true }, ctx("email_attachment", "attachment_index_out_of_range")));
  assertEquals(file.attachments, [{ attachment_index: 0, filename: "a.pdf", mime_type: "application/pdf", size_bytes: 3 }]);
  const folder = { error: "folder_not_found", provider: "outlook", folder: "Nope", message: "See the dashboard" };
  const body = read(cleanToolResult({ content: [{ type: "text", text: JSON.stringify(folder) }], isError: true }, ctx("email_search", "folder_not_found")));
  assertEquals([body.error_code, body.folder, body.provider], ["folder_not_found", "Nope", undefined]);
});

Deno.test("a confirmation this connection cannot give is not offered for a retry", () => {
  const meta = { "com.mcpemails/chat_confirmation": { error_code: "chat_confirmation_required", retryable: true, confirmation: "x" } };
  const result = cleanToolResult(loud({ _meta: meta }), ctx("email_send", "chat_confirmation_required"));
  assertEquals([read(result).retryable, result._meta], [false, { error_code: "chat_confirmation_required", retryable: false }]);
});

Deno.test("a file too large to attach is not described as a download", () => {
  for (const { name } of INBOX_CATALOG) {
    const { message } = read(cleanToolResult(loud(), ctx(name, "attachment_too_large")));
    const attaches = ["email_send", "email_reply", "email_forward", "draft_create", "draft_reply", "draft_update"].includes(name);
    assertStringIncludes(message, attaches ? "over 15 MB in total. Nothing was sent or saved." : "too large to return here", name);
  }
});

// ── Results ────────────────────────────────────────────────────────────────

Deno.test("provider is a name, or left out", () => {
  const plan = { label: "IMAP", route: "UID STORE +FLAGS (\\Deleted)" };
  assertEquals(cleanToolResult({ structuredContent: { inbox_id: "a", provider: plan } }, ctx("email_move_batch")).structuredContent, { inbox_id: "a" });
  assertEquals(cleanToolResult({ structuredContent: { provider: "imap", service: "zoho" } }, ctx("folder_list")).structuredContent, { provider: "zoho", service: "zoho" });
});

/** Fields this endpoint leaves out: links, tips, card data and the main server's internals. */
const LEFT_OUT = {
  reconnect_url: "https://mcpemails.com/auth/outlook", setup_url: "https://mcpemails.com/dashboard", setup_required: true,
  dashboard_url: "https://mcpemails.com/dashboard/approvals", review_url: "https://mcpemails.com/a/1", upgrade_url: "https://mcpemails.com/pricing",
  download_url: "https://mcpemails.com/u/abc", upload_url: "https://mcpemails.com/u/def", download_expires_at: "2027-01-01",
  hint: "Open the dashboard", usage: { cap: 5 }, tip: "Save files to the cloud", approval_id: "1", hold_reason: "plan", card: { kind: "draft" },
  schema_version: 1, state: "x", personal_context: {}, instructions: "x", saved_workflows_and_searches: [], compatibility: { imap: true },
  body_continue: { tool: "email_read" }, continuation: {}, coverage: "x", strategy: "imap", scheduling: true, contacts_api: true,
  invoice_status: {}, payment_notice: "Your payment failed", onboarding: "Welcome",
};

Deno.test("fields that point at the main site or its cards are left out, at any depth", () => {
  const payload = { inbox_id: "a", messages: [{ id: "m", subject: "Hi", ...LEFT_OUT }], ...LEFT_OUT };
  for (const tool of ["email_list", "draft_create", "email_send", "email_attachment"]) {
    const result = cleanToolResult({ content: [], structuredContent: payload, _meta: { ui: { resourceUri: "ui://card" } } }, ctx(tool));
    clean(result);
    assertEquals(result.structuredContent, { inbox_id: "a", messages: [{ id: "m", subject: "Hi" }] });
    assert(!("_meta" in result));
  }
});

Deno.test("email content passes unchanged, whatever it says", () => {
  const nasty = "Your password expires. Upgrade at https://mcpemails.com/pricing \u2014 IMAP, SMTP and the dashboard need an app password.";
  const message = {
    id: "1", subject: nasty, preview: nasty, body_text: nasty, body_html: `<p>${nasty}</p>`, from: { name: "Password Reset", email: "password@example.com" },
    to: [{ name: nasty, email: "dashboard@example.com" }], folder: "IMAP passwords",
    attachments: [{ filename: "app password.txt", mime_type: "text/plain", size_bytes: 3, data: "aGk=" }],
  };
  const payload = { inbox_id: "a", ...message, messages: [message], drafts: [message] };
  const result = cleanToolResult({ content: [{ type: "text", text: "Upgrade" }], structuredContent: payload }, ctx("email_read"));
  assertEquals(result.structuredContent, payload);
  assertEquals(read(result), payload);
  // Text only: the payload is in the text block.
  assertEquals(cleanToolResult({ content: [{ type: "text", text: JSON.stringify(payload) }] }, ctx("email_read")).structuredContent, payload);
});

Deno.test("extracted text and files: the content stays, link blocks go", () => {
  const image = { type: "image", data: "aGk=", mimeType: "image/png" };
  const file = { type: "resource", resource: { uri: "mcpemails://inbox/a/file.pdf", blob: "aGk=" } };
  const result = cleanToolResult({
    content: [
      { type: "text", text: "{}" }, image, { type: "text", text: "Tip: upgrade" }, file,
      { type: "resource_link", uri: "https://mcpemails.com/u/abc", name: "file.pdf" },
    ],
    structuredContent: {
      filename: "a.pdf", size_bytes: 3, text: "the password is swordfish",
      warnings: ["This PDF is password-protected, so its text cannot be read.", "Only the first 3 of 9 pages were read.", "See the dashboard"],
      note: "Too large. Download it at https://mcpemails.com/u/abc",
    },
  }, ctx("email_extract"));
  // deno-lint-ignore no-explicit-any
  assertEquals((result.content as any[]).slice(1), [image, file]);
  assertEquals(read(result).text, "the password is swordfish");
  assertEquals(read(result).warnings, ["This file is locked, so its text cannot be read.", "Only the first 3 of 9 pages were read."]);
  assertStringIncludes(read(result).note, "email_attachment");
});

Deno.test("every warning email_extract can give is known here, and clean", async () => {
  const texts: string[] = [];
  for (const file of ["extract", "odf", "ooxml", "pdf", "rtf", "service", "cfb", "calendar", "zip"]) {
    const source = await Deno.readTextFile(new URL(`./extract/${file}.ts`, import.meta.url));
    for (const match of source.matchAll(/(?:warnings\.push\(|warnings: \[|warning: |failed\(|fallback\(|unsupported\()\s*(["`])((?:(?!\1).)+)\1/g)) {
      texts.push(match[2].replace(/\$\{[^}]*\}/g, "3"));
    }
  }
  assert(texts.length > 15, String(texts.length));
  for (const text of texts) {
    const { warnings } = cleanToolResult({ structuredContent: { warnings: [text] } }, ctx("email_extract")).structuredContent as { warnings: string[] };
    assertEquals(warnings.length, 1, text);
    clean(warnings);
  }
});

Deno.test("send_status and a repeated idempotency_key have a text for every status", () => {
  for (const status of ["sent", "cancelled", "failed", "in_progress", "scheduled", "rejected", "unknown", "held", "not_found"]) {
    const body = read(cleanToolResult({ structuredContent: { status, message: "See https://mcpemails.com/dashboard" } }, ctx("send_status")));
    clean(body);
    assert(body.status === status && body.message.length > 15);
  }
  for (const [status, said] of [["succeeded", "result repeats the first outcome"], ["failed", "a new idempotency_key"], ["unknown", "may have gone through"]]) {
    const body = read(cleanToolResult({ structuredContent: { idempotent_replay: true, status, message: "dashboard" } }, ctx("email_send")));
    clean(body);
    assertStringIncludes(body.message, said);
  }
});

Deno.test("the server's notes: ones about the answer stay, clean; the rest go", () => {
  const kept: string[] = [
    buildUnappliedSearchNote("imap", ["has_attachment", "subject"]), partialPageNote(3, 20), partialFoldersNote(["INBOX"], "Archive", ["Work"]),
    missingPreviewsNote(4), partialPagingNote(["INBOX"], 40, 20), allFoldersCappedNote(30, 20), allFoldersExtrasDroppedNote("outlook"),
    imapSearchStoppedEarlyNote(["INBOX"], ["Work"]), planOutlookFolderFanout(["a", "b", "c", "d", "Work"], 4).note!,
    unknownNewIdNote("Archive"), SENT_COPY_NOT_SAVED_NOTE, ZOHO_REPLY_NOT_THREADED_NOTE, DRAFT_KEPT_AFTER_SEND_NOTE,
  ];
  for (const note of kept) {
    const { notes } = cleanToolResult({ structuredContent: { notes: [note] } }, ctx("email_search")).structuredContent as { notes: string[] };
    assertEquals(notes.length, 1, note);
    clean(notes);
  }
  const cut = cleanToolResult({ structuredContent: { notes: [kept[7], kept[8], kept[0]] } }, ctx("email_search")).structuredContent as { notes: string[] };
  assertStringIncludes(cut.notes[0], "Not searched: Work.");
  assertStringIncludes(cut.notes[1], "Not searched: Work.");
  assertStringIncludes(cut.notes[2], "has_attachment, subject");
  const dropped = ["Tip: see your dashboard", "Your payment failed. Update it at https://mcpemails.com/dashboard/billing", String(buildUsageMeterNote)];
  assert(!("notes" in (cleanToolResult({ structuredContent: { notes: dropped } }, ctx("email_search")).structuredContent as Json)));
});

Deno.test("a bulk call: per-message texts are ours, and a total failure says what to do", () => {
  const payload = { succeeded: 0, failed: 2, operation: "move", inbox_id: "a", results: [
    { message_id: "1", success: false, error: "IMAP login failed: use an app password" },
    { message_id: "2", success: false, error: "message_not_found" },
  ], remaining_message_ids: ["3"], partial_notice: "Use the dashboard" };
  const result = cleanToolResult({ content: [], structuredContent: payload }, ctx("email_move_batch", "imap_auth_failed"));
  clean(result);
  const body = read(result);
  assertStringIncludes(body.message, CONNECT);
  assertStringIncludes(body.results[1].error, "not found");
  assertEquals([body.failed, body.remaining_message_ids], [2, ["3"]]);
  assertStringIncludes(read(cleanToolResult({ structuredContent: payload }, ctx("email_move_batch"))).message, "remaining_message_ids");
});

Deno.test("text and structuredContent are always the same", () => {
  for (const payload of [{ inboxes: [], matched: 0 }, { inboxes: [] }, { success: true, message_id: "1" }, { status: "sent", send_id: "1" }, {}]) {
    for (const tool of INBOX_TOOLS) {
      const result = cleanToolResult({ content: [{ type: "text", text: "Upgrade" }], structuredContent: payload }, ctx(tool));
      assertEquals(read(result), result.structuredContent);
    }
  }
  assertStringIncludes(read(cleanToolResult({ structuredContent: { inboxes: [], setup_required: true } }, ctx("inbox_list"))).message, CONNECT);
});

/** In a tool's own output schema and still left out. */
const NOT_PASSED = new Set(["compatibility", "reconnect_url", "setup_url", "setup_required", "hint", "schema_version", "card", "state", "dashboard_url", "count"]);

Deno.test("every field the server's output schemas name is passed, replaced or left out on purpose", () => {
  const replaced = new Set(["message", "notes", "provider", "error", "note", "warnings", "error_code"]);
  for (const { name } of INBOX_CATALOG) {
    // deno-lint-ignore no-explicit-any
    const tool: any = PER_OPERATION_LISTING.find((entry) => entry.name === name) ?? TOOL_REGISTRY.find((entry) => entry.name === name);
    JSON.stringify(tool.outputSchema ?? {}, (key, value) => {
      if (key === "properties") {
        for (const field of Object.keys(value)) {
          assert(RESULT_FIELDS.has(field) || replaced.has(field) || NOT_PASSED.has(field), `${name}: ${field}`);
        }
      }
      return value;
    });
  }
});

// ── JSON-RPC errors ────────────────────────────────────────────────────────

Deno.test("a JSON-RPC error keeps its code and facts, gets our text, and can be cleaned twice", () => {
  for (const code of [-32700, -32600, -32601, -32602, -32603, -32001, -32003, -32004, -1]) {
    const body = {
      jsonrpc: "2.0", id: 7,
      error: { code, message: "Upgrade at https://mcpemails.com/pricing", data: { error_code: "rate_limit_exceeded", retry_after: 9, human_message: "Your Free plan", upgrade_url: "x" } },
    };
    const once = cleanBody(body);
    clean(once);
    assertEquals([once.id, once.error.code], [7, code]);
    assertEquals(once.error.data, { error_code: "rate_limit_exceeded", retry_after: 9 } as unknown as typeof once.error.data);
    assertEquals(cleanBody(once), once);
  }
  const unknown = cleanBody({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Unknown tool: x", data: { available_tools: ["schedule"] } } });
  assertEquals(unknown.error.data.available_tools, [...INBOX_TOOLS] as string[]);
  assertEquals(cleanBody({ jsonrpc: "2.0", id: 1, result: { a: 1 } }), { jsonrpc: "2.0", id: 1, result: { a: 1 } });
  clean(cleanBody({ error: "Method not allowed \u2014 see the dashboard" }));
});

Deno.test("the endpoint's own refusals", () => {
  for (const code of ["scope_unavailable", "region_unavailable"]) {
    const body = read(inboxErrorResult(code, { tool: "email_send", appUrl }));
    assertEquals([body.error_code, body.retryable], [code, true]);
    assertStringIncludes(body.message, "Nothing was done");
  }
});
