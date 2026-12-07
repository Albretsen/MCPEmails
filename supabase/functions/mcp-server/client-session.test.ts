// Per-session client identification, the allowlist hook and resource links (MCPE-37).

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  fileClientEntries,
  fileClientFor,
  issueSessionId,
  sessionClientName,
  takesResourceLinks,
} from "./client-session.ts";
import { deliverDownload, downloadHostFor, type FileDelivery } from "./download-content-blocks.ts";

const SECRET = "service-role-key-for-tests-0123456789";

Deno.test("session id: carries this session's client name, for this key only", async () => {
  const id = (await issueSessionId({ keyId: "key-1", clientName: "claude-code" }, SECRET))!;
  assert(/^[\x21-\x7e]+$/.test(id), "visible ASCII, as Streamable HTTP requires");
  assertEquals(await sessionClientName(id, "key-1", SECRET), "claude-code");
  assertEquals(await sessionClientName(` ${id} `, "key-1", SECRET), "claude-code");
  assertEquals(await sessionClientName(id, "key-2", SECRET), null, "another key's session names nobody");
  assertEquals(await sessionClientName(id, "key-1", SECRET + "x"), null, "another secret");
  const two = (await issueSessionId({ keyId: "key-1", clientName: "claude-code" }, SECRET))!;
  assert(two !== id, "unique per initialize");
});

Deno.test("session id: forged, truncated, foreign or empty ids name nobody", async () => {
  const id = (await issueSessionId({ keyId: "key-1", clientName: "my-script" }, SECRET))!;
  const [v, body, sig] = id.split(".");
  const forgedBody = btoa(JSON.stringify({ k: "key-1", c: "claude-code", t: 1, n: "x" }))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assertEquals(await sessionClientName(`${v}.${forgedBody}.${sig}`, "key-1", SECRET), null);
  for (const bad of [null, undefined, "", id.slice(0, -2), `${v}.${body}`, "8f2c1a0e-uuid-from-another-server", "s1.!!.??"]) {
    assertEquals(await sessionClientName(bad, "key-1", SECRET), null, String(bad));
  }
  const nameless = (await issueSessionId({ keyId: "key-1", clientName: null }, SECRET))!;
  assertEquals(await sessionClientName(nameless, "key-1", SECRET), null, "a session without a name is unknown");
  assertEquals(await issueSessionId({ keyId: "key-1", clientName: "x" }, ""), null, "no secret, no session");
});

/** The host a session's client name gets, the way fileDeliveryForCall decides it. */
function hostOf(clientName: string | null, keyName = "My key", env?: string) {
  const entry = fileClientFor(clientName, fileClientEntries(env));
  return downloadHostFor({ clientHost: entry?.host ?? null, keyName });
}

Deno.test("allowlist: the docs-confirmed clients, and production's shapes kept where unproven", () => {
  // Confirmed by docs, source or staging.
  assertEquals(hostOf("claude-code"), "claude");
  assertEquals(hostOf("Anthropic/ClaudeAI"), "claude");
  assertEquals(hostOf("openai-mcp"), "openai");
  assertEquals(hostOf("Visual Studio Code"), "listed");
  assertEquals(hostOf("Visual Studio Code - Insiders"), "listed");
  assertEquals(hostOf("mcp-inspector"), "listed");
  assertEquals(fileClientFor("Visual Studio Code", fileClientEntries(undefined))?.inlineMaxBytes, 10_500_000);
  // As production treated them since #677, unchanged without evidence.
  assertEquals(hostOf("openai-mcp (Codex)"), "openai");
  assertEquals(hostOf("openai-mcp (Agent Builder)"), "openai");
  assertEquals(hostOf("claude-ai"), "claude");
  assertEquals(hostOf("Claude"), "claude");
  // Base64: documented to drop or inline blobs, or unknown.
  for (const name of ["codex-mcp-client", "Cursor", "cursor-vscode", "Cursor (via mcp-remote 0.17.2)", "Gemini", "zed", "Cline", "continue-client", "n8n", "mcp", "Anthropic/Toolbox", "python-script", null]) {
    assertEquals(hostOf(name), "other", String(name));
  }
});

Deno.test("host without a session: only an OAuth grant issued to ChatGPT or Claude names it", () => {
  assertEquals(hostOf(null, "OAuth: ChatGPT"), "openai");
  assertEquals(hostOf(null, "OAuth: chatgpt.com (3)"), "openai");
  assertEquals(hostOf(null, "OAuth: claude.ai"), "claude");
  assertEquals(hostOf(null, "OAuth: Claude (2)"), "claude");
  assertEquals(hostOf(null, "OAuth: Codex"), "other", "Codex is not ChatGPT");
  assertEquals(hostOf(null, "OAuth: Claude Code"), "other", "identified by its session instead");
  assertEquals(hostOf(null, "My key"), "other");
  assertEquals(hostOf("codex-mcp-client", "OAuth: Codex"), "other");
  assertEquals(hostOf("openai-mcp (Codex)", "OAuth: Codex"), "openai", "as in production");
});

Deno.test("MCP_FILE_CLIENTS adds valid entries, which win over the built-in list", () => {
  const env = JSON.stringify([
    { name: "goose-app", match: "exact", host: "listed", inlineMaxBytes: 5_000_000, evidence: "x" },
    { name: "Cursor", match: "exact", host: "listed", evidence: "missing ceiling, ignored" },
    { name: "", match: "exact", host: "claude", evidence: "x" },
  ]);
  assertEquals(hostOf("goose-app", "k", env), "listed");
  assertEquals(hostOf("Cursor", "k", env), "other");
  assertEquals(fileClientEntries("not json").length, fileClientEntries(undefined).length);
});

Deno.test("resource_link clients: only those known to take the block", () => {
  for (const n of ["Visual Studio Code", "mcp-inspector", "goose-app", "gemini-cli-mcp-client", "codex-mcp-client"]) {
    assertEquals(takesResourceLinks(n), true, n);
  }
  for (const n of ["continue-client", "continue-cli-client", "Cursor", "cursor-vscode", "python-script", null]) {
    assertEquals(takesResourceLinks(n), false, String(n));
  }
});

const PDF = btoa("%PDF-1.4\n%\xff\xfe\n");
const payload = { uri: "mcpemails://inbox/i/message/m/attachment/0/a.pdf", filename: "a.pdf", mimeType: "application/pdf", data: PDF };
const meta = () => ({ message_id: "m", inbox_id: "i", filename: "a.pdf", mime_type: "application/pdf", size_bytes: 13, data: PDF });
const LINK = { url: "https://x/functions/v1/mcp-server/download-link/abcdefghijklmnopqrstuv", expiresAt: "2026-12-07T13:00:00.000Z", size: 13, limit: Infinity };

Deno.test("large file, base64 client: the link is added as JSON fields; every existing field and block stays", () => {
  const other: FileDelivery = { host: "other", blob: false };
  const before = deliverDownload(payload, meta(), other);
  const after = deliverDownload(payload, meta(), other, null, null, LINK);
  assertEquals(after.structuredContent, { ...before.structuredContent, download_url: LINK.url, download_expires_at: LINK.expiresAt });
  assertEquals(after.content.length, before.content.length, "no new block for a client not known to take one");
  assertEquals(JSON.parse((after.content[0] as { text: string }).text), after.structuredContent, "mirror matches");
  assertEquals(after.structuredContent["data"], PDF, "data unchanged");
  const img = deliverDownload({ ...payload, mimeType: "image/png" }, { ...meta(), mime_type: "image/png" }, other, null, null, LINK);
  assertEquals(img.content[0]["type"], "image");
  assertEquals(img.structuredContent["download_url"], LINK.url);
});

Deno.test("large file, a client known to take resource_link: the JSON fields plus one resource_link block at the end", () => {
  const vscodeLike: FileDelivery = { host: "other", blob: false, resourceLinks: true };
  const before = deliverDownload(payload, meta(), { host: "other", blob: false });
  const after = deliverDownload(payload, meta(), vscodeLike, null, null, LINK);
  assertEquals(after.content.length, before.content.length + 1);
  assertEquals(after.content.at(-1), {
    type: "resource_link",
    uri: LINK.url,
    name: "a.pdf",
    mimeType: "application/pdf",
    size: 13,
    description: "A download link for this file, valid until 2026-12-07T13:00:00.000Z.",
  });
});

Deno.test("resource link: never added for a blob host", () => {
  const out = deliverDownload(payload, meta(), { host: "claude", blob: true }, null, null, LINK);
  assertEquals(out.content.some((b) => b["type"] === "resource_link"), false);
  assertEquals("download_url" in out.structuredContent, false);
});
