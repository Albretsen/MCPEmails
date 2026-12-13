// Per-host download delivery (MCPE-32): one copy of the bytes per host.

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  blobHostsFromEnv,
  deliverDownload,
  downloadHostFor,
  type DownloadPayload,
  type FileDelivery,
  type FilesDownloadTarget,
  asciiFileName,
  downloadUriName,
  inlineMaxBytesFor,
  openAiFileUri,
  openAiInlineMaxBytes,
} from "./download-content-blocks.ts";
import {
  DOWNLOAD_OBJECT_TTL_MS,
  downloadFileName,
  type DownloadStore,
  issueDownloadTarget,
  sha256Base64Url,
} from "./files-downloads.ts";
import {
  attachmentDisposition,
  downloadLinkArgs,
  downloadLinkIdFromPath,
  type DownloadLinkRow,
  downloadLinkUrl,
  fileHashPrefix,
  newDownloadLinkId,
} from "./download-links.ts";
import {
  declaredFilesCapability,
  metaClientName,
  FILES_EXTENSION_ID,
  requestRevision,
  serverFilesSettings,
  speaksFilesRevision,
} from "./files-extension.ts";
import { modernDiscoverResult } from "./modern-protocol.ts";

const PDF = btoa("%PDF-1.4\n%\xff\xfe\n"); // not UTF-8
const HELLO = "aGVsbG8="; // "hello"

function payload(mimeType: string, data: string, filename = "T7 test invoice.pdf"): DownloadPayload {
  return { uri: `mcpemails://inbox/i1/message/m1/attachment/1/${encodeURIComponent(filename)}`, filename, mimeType, data };
}
function meta(mimeType: string, data: string): Record<string, unknown> {
  return { message_id: "m1", inbox_id: "i1", attachment_index: 1, filename: "f", mime_type: mimeType, size_bytes: 5, data };
}
const OPENAI: FileDelivery = { host: "openai", blob: true };
const CLAUDE: FileDelivery = { host: "claude", blob: false };

function everyString(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) value.forEach((v) => everyString(v, into));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => everyString(v, into));
  return into;
}

Deno.test("blob host: a PDF is one resource.blob, and the JSON carries no base64", () => {
  const out = deliverDownload(payload("application/pdf", PDF), meta("application/pdf", PDF), OPENAI);
  assertEquals(out.content.length, 2);
  const resource = out.content[0]["resource"] as Record<string, unknown>;
  assertEquals(out.content[0]["type"], "resource");
  assertEquals(resource["blob"], PDF);
  assertEquals(resource["name"], "T7 test invoice.pdf");
  assertEquals(resource["uri"], payload("application/pdf", PDF).uri, "no uriPath: the given URI");
  assertEquals(resource["mimeType"], "application/pdf");
  assertEquals("data" in out.structuredContent, false);
  assertEquals(out.structuredContent["delivery"], "file");
  assertEquals(everyString(out).filter((s) => s === PDF).length, 1, "the base64 appears exactly once");
});

Deno.test("blob host: an .eml is a blob too", () => {
  const out = deliverDownload(payload("message/rfc822", HELLO, "original-message.eml"), meta("message/rfc822", HELLO), OPENAI);
  assertEquals((out.content[0]["resource"] as Record<string, unknown>)["blob"], HELLO);
});

Deno.test("keepJsonData keeps the duplicate for the experiment", () => {
  const out = deliverDownload(payload("application/pdf", PDF), meta("application/pdf", PDF), { ...OPENAI, keepJsonData: true });
  assertEquals(out.structuredContent["data"], PDF);
});

Deno.test("non-blob host: a PDF keeps the legacy inline base64 and no blob key", () => {
  const out = deliverDownload(payload("application/pdf", PDF), meta("application/pdf", PDF), CLAUDE);
  assertEquals(out.content.length, 1);
  assertEquals(out.structuredContent["data"], PDF);
  assertEquals(JSON.stringify(out).includes("\"blob\""), false);
});

Deno.test("images: one copy for blob hosts; every other client keeps data as before", () => {
  for (const d of [OPENAI, { host: "claude", blob: true } as FileDelivery]) {
    const out = deliverDownload(payload("image/png", HELLO, "a.png"), meta("image/png", HELLO), d);
    assertEquals(out.content[0]["type"], "image");
    assertEquals(everyString(out).filter((s) => s === HELLO).length, 1, `${d.host}: one copy`);
    assertEquals(out.structuredContent["delivery"], "image");
  }
  for (const d of [CLAUDE, { host: "other", blob: false } as FileDelivery]) {
    const out = deliverDownload(payload("image/png", HELLO, "a.png"), meta("image/png", HELLO), d);
    assertEquals(out.content[0]["type"], "image");
    assertEquals(out.structuredContent["data"], HELLO, `${d.host}: legacy data kept`);
    assertEquals(JSON.parse((out.content[1] as { text: string }).text)["data"], HELLO);
  }
});

Deno.test("text: UTF-8 is decoded once; a non-blob host keeps data; invalid UTF-8 on a blob host is a blob", () => {
  const a = deliverDownload(payload("text/plain", HELLO, "a.txt"), meta("text/plain", HELLO), OPENAI);
  assertEquals((a.content[0]["resource"] as Record<string, unknown>)["text"], "hello");
  assertEquals("data" in a.structuredContent, false);
  const b = deliverDownload(payload("text/plain", HELLO, "a.txt"), meta("text/plain", HELLO), CLAUDE);
  assertEquals(b.structuredContent["data"], HELLO);
  const latin1 = btoa("caf\xe9");
  const c = deliverDownload(payload("text/plain", latin1, "a.txt"), meta("text/plain", latin1), OPENAI);
  assertEquals((c.content[0]["resource"] as Record<string, unknown>)["blob"], latin1);
});

Deno.test("files download: the URL appears only in the target, and no base64 is inline", () => {
  const target: FilesDownloadTarget = {
    name: "T7 test invoice.pdf",
    mimeType: "application/pdf",
    size: 13,
    digest: { algorithm: "sha-256", value: "x" },
    url: "https://ref.supabase.co/storage/v1/object/sign/attachment-downloads/w/u?token=SECRET",
    credentials: "omit",
  };
  const out = deliverDownload(payload("application/pdf", PDF), meta("application/pdf", PDF), CLAUDE, target);
  const files = (out._meta?.["io.modelcontextprotocol/files"] as { downloads: FilesDownloadTarget[] }).downloads;
  assertEquals(files, [target]);
  const strings = everyString({ content: out.content, structuredContent: out.structuredContent });
  assert(!strings.some((s) => s.includes("SECRET")), "URL not repeated");
  assert(!strings.includes(PDF), "bytes not inline");
  assertEquals(out.structuredContent["delivery"], "download");
});

Deno.test("link: a file too large to inline carries no bytes, only the link", () => {
  const link = { url: "https://s.example/x?token=t", expiresAt: "2026-12-06T23:00:00.000Z", size: 2_000_000, limit: 1_000_000 };
  const out = deliverDownload(payload("application/pdf", PDF), meta("application/pdf", PDF), OPENAI, null, link);
  assertEquals(out.structuredContent["delivery"], "link");
  assertEquals(out.structuredContent["download_url"], link.url);
  assert(!everyString(out).includes(PDF));
  assertEquals(JSON.stringify(out).includes("\"blob\""), false);
  assertEquals(openAiInlineMaxBytes(undefined), 1_000_000);
  assertEquals(openAiInlineMaxBytes("1500000"), 1_500_000);
});

Deno.test("host detection", () => {
  assertEquals(downloadHostFor({ clientHost: "openai", keyName: null }), "openai");
  assertEquals(downloadHostFor({ clientHost: "claude", keyName: null }), "claude");
  assertEquals(downloadHostFor({ clientHost: null, keyName: "OAuth: Claude (2)" }), "claude");
  assertEquals(downloadHostFor({ clientHost: null, keyName: "OAuth: chatgpt.com" }), "openai");
  assertEquals(downloadHostFor({ clientHost: null, keyName: "dash" }), "other");
});

Deno.test("blob hosts from env: default openai, explicit list, none", () => {
  assertEquals([...blobHostsFromEnv(undefined)].sort(), ["claude", "listed", "openai"]);
  assertEquals([...blobHostsFromEnv("openai")], ["openai"]);
  assertEquals([...blobHostsFromEnv("openai, claude")].sort(), ["claude", "openai"]);
  assertEquals([...blobHostsFromEnv("none")], []);
});

Deno.test("issueDownloadTarget stores a new object, signs it, and digests in base64url", async () => {
  const puts: string[] = [];
  const removed: string[] = [];
  const store: DownloadStore = {
    put: (path) => {
      puts.push(path);
      return Promise.resolve();
    },
    sign: (path, ttl) => Promise.resolve(`https://s.example/${path}?ttl=${ttl}`),
    listOlderThan: (prefix, before) => {
      assertEquals(prefix, "ws1");
      assert(before < new Date(Date.now() - DOWNLOAD_OBJECT_TTL_MS + 5000).toISOString());
      return Promise.resolve(["ws1/old"]);
    },
    remove: (paths) => {
      removed.push(...paths);
      return Promise.resolve();
    },
  };
  const bytes = new TextEncoder().encode("hello");
  const t = await issueDownloadTarget(store, { workspaceId: "ws1", filename: "a/b/c.pdf", mimeType: "application/pdf", bytes });
  assertEquals(t.name, "c.pdf");
  assertEquals(t.size, 5);
  assertEquals(t.credentials, "omit");
  // sha256("hello") = 2cf24dba...; base64url, no padding.
  assertEquals(t.digest.value, "LPJNul-wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ");
  assertEquals(await sha256Base64Url(bytes), t.digest.value);
  assert(puts[0].startsWith("ws1/"));
  assertEquals(removed, ["ws1/old"]);
  assertEquals(t.url, `https://s.example/${puts[0]}?ttl=3600`);
  assertEquals(downloadFileName(""), "file");
});

Deno.test("2026-07-28 declarations count only on that revision", () => {
  const caps = {
    "io.modelcontextprotocol/clientCapabilities": { extensions: { "io.modelcontextprotocol/files": { download: {} } } },
  };
  assertEquals(declaredFilesCapability(caps, "2025-06-18"), null);
  assertEquals(declaredFilesCapability(caps, "2026-07-28"), { upload: false, download: true });
  assertEquals(
    declaredFilesCapability({ ...caps, "io.modelcontextprotocol/protocolVersion": "2026-07-28" }, null),
    { upload: false, download: true },
  );
  assertEquals(requestRevision({}, " 2026-07-28 "), "2026-07-28");
  assertEquals(speaksFilesRevision("2025-11-25"), false);
  assertEquals(metaClientName({ "io.modelcontextprotocol/clientInfo": { name: "claude-code" } }), "claude-code");
});

Deno.test("server/discover advertises the files extension and 2026-07-28", () => {
  // The discover result is built in modern-protocol.ts since the 2026-07-28
  // work; the files extension contributes its settings only.
  const r = modernDiscoverResult({
    serverInfo: { name: "mcpemails", version: "1" },
    instructions: "",
    resources: {},
    filesExtension: { id: FILES_EXTENSION_ID, settings: serverFilesSettings() },
  });
  assertEquals((r.supportedVersions as string[])[0], "2026-07-28");
  const ext = (r.capabilities as { extensions: Record<string, Record<string, unknown>> }).extensions["io.modelcontextprotocol/files"];
  assertEquals(ext.upload, {});
  assertEquals("download" in ext, false);
});

Deno.test("URI name: the filename itself, minus what breaks a path or URI", () => {
  assertEquals(downloadUriName("T7 test.pdf"), "T7%20test.pdf");
  assertEquals(downloadUriName("a/b?.pdf", "plain"), "a_b_.pdf");
  assertEquals(downloadUriName("x.pdf", "neutral"), "attachment.pdf");
  assertEquals(asciiFileName("T7 test invoice.pdf"), "T7 test invoice.pdf");
  assertEquals(asciiFileName("Fakturå mars 2026 – Ærø.pdf"), "Faktura mars 2026 - AEro.pdf");
  assertEquals(asciiFileName("a/b%#?.pdf"), "a_b___.pdf");
  assertEquals(asciiFileName("日本.pdf"), "__.pdf");
  assertEquals(openAiFileUri("inbox/i/message/INBOX%3A1/attachment/1", "T7 test.pdf"), "mcpemails:inbox/i/message/INBOX%3A1/attachment/1/T7 test.pdf");
});

Deno.test("inline ceilings per host", () => {
  const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });
  assertEquals(inlineMaxBytesFor("openai", env({})), 1_000_000);
  assertEquals(inlineMaxBytesFor("claude", env({})), 10_500_000);
  assert(4_500_840 <= inlineMaxBytesFor("claude", env({}))!, "the 4.5 MB PDF proven in claude.ai stays inline");
  assert(1_998_839 > inlineMaxBytesFor("openai", env({}))!, "the 2 MB PDF that stopped ChatGPT gets a link");
  assertEquals(inlineMaxBytesFor("claude", env({ MCP_CLAUDE_INLINE_MAX_BYTES: "1000000" })), 1_000_000);
  assertEquals(inlineMaxBytesFor("other", env({})), null);
});

Deno.test("OpenAI blob URI ends in the folded name; Claude keeps the given URI", () => {
  const p = { ...payload("application/pdf", PDF, "Fakturå mars.pdf"), uriPath: "inbox/i1/message/m1/attachment/0" };
  const a = deliverDownload(p, meta("application/pdf", PDF), OPENAI);
  const ra = a.content[0]["resource"] as Record<string, unknown>;
  assertEquals(ra["uri"], "mcpemails:inbox/i1/message/m1/attachment/0/Faktura mars.pdf");
  assertEquals(ra["name"], "Fakturå mars.pdf");
  const c = deliverDownload(p, meta("application/pdf", PDF), { host: "claude", blob: true });
  assertEquals((c.content[0]["resource"] as Record<string, unknown>)["uri"], p.uri);
});

Deno.test("download link: a short random id, and the route parses only a well-formed one", () => {
  const ids = new Set(Array.from({ length: 200 }, () => newDownloadLinkId()));
  assertEquals(ids.size, 200, "random");
  for (const id of ids) assert(/^[A-Za-z0-9_-]{22}$/.test(id), id);
  const id = [...ids][0];
  const url = downloadLinkUrl("https://x.supabase.co/functions/v1/mcp-server/", id);
  assertEquals(url, `https://x.supabase.co/functions/v1/mcp-server/download-link/${id}`);
  assert(url.length < 100, "short enough for a model to copy");
  assertEquals(downloadLinkIdFromPath(`/mcp-server/download-link/${id}`), id);
  assertEquals(downloadLinkIdFromPath(`/functions/v1/mcp-server/download-link/${id}/`), id);
  assertEquals(downloadLinkIdFromPath("/mcp-server/download-link"), null);
  assertEquals(downloadLinkIdFromPath("/mcp-server/download-link/short"), null);
  assertEquals(downloadLinkIdFromPath(`/mcp-server/download-link/${id}x`), null);
  assertEquals(downloadLinkIdFromPath("/mcp-server"), undefined);
  assertEquals(downloadLinkIdFromPath("/mcp-server/web"), undefined);
  assertEquals(downloadLinkIdFromPath("/mcp-server/download-linked"), undefined);
});

Deno.test("download link: a row names the executor call that fetches the file", () => {
  const row: DownloadLinkRow = {
    id: "x".repeat(22), workspace_id: "w", api_key_id: "k", inbox_id: "i", message_id: "INBOX:12",
    attachment_index: 2, content_id: null, sha_prefix: "0".repeat(32), expires_at: "2026-12-07T10:00:00Z",
  };
  assertEquals(downloadLinkArgs(row), { dispatchName: "email_attachment", args: { inbox_id: "i", message_id: "INBOX:12", attachment_index: 2 } });
  assertEquals(downloadLinkArgs({ ...row, attachment_index: null }), { dispatchName: "email_original", args: { inbox_id: "i", message_id: "INBOX:12" } });
  assertEquals(
    downloadLinkArgs({ ...row, attachment_index: null, content_id: "img1@x" }),
    { dispatchName: "email_attachment", args: { inbox_id: "i", message_id: "INBOX:12", content_id: "img1@x" } },
  );
});

Deno.test("download link: hash prefix and Content-Disposition", async () => {
  assertEquals(await fileHashPrefix(new TextEncoder().encode("hello")), "2cf24dba5fb0a30e26e83b2ac5b9e29e");
  assertEquals(
    attachmentDisposition("Fakturå mars \"2026\".pdf"),
    `attachment; filename="Faktura mars _2026_.pdf"; filename*=UTF-8''Faktur%C3%A5%20mars%20_2026_.pdf`,
  );
});
