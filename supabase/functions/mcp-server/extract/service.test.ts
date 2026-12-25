import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { extractAuditDetails, isChatGptKeyName, legacyStatus, runExtraction, type WireResult, withoutImages } from "./service.ts";

const enc = new TextEncoder();
const bytes = enc.encode("plain words");
// Not text, not an image: these go to attachment-extract.
const pdf = enc.encode("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
const rtf = enc.encode("{\\rtf1\\ansi Hello from RTF}");

function fakeFetch(status: number, body?: unknown, seen?: Request[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen?.push(new Request(input, init));
    return new Response(body === undefined ? "nope" : JSON.stringify(body), { status });
  }) as typeof fetch;
}

const neverFetch = (() => {
  throw new Error("text and images must not leave mcp-server");
}) as typeof fetch;

Deno.test("remote: posts raw bytes with the service key and the escaped name", async () => {
  const seen: Request[] = [];
  const wire: WireResult = { outcome: "ok", format: "pdf", text: "pdf words", truncated: false, warnings: [], images: [], ms: 3 };
  const r = await runExtraction(pdf, "Årsrapport 2026.pdf", "application/pdf", { url: "https://x/functions/v1/attachment-extract", serviceKey: "k", fetch: fakeFetch(200, wire, seen) });
  assertEquals([r.outcome, r.text, r.engine], ["ok", "pdf words", "remote"]);
  assertEquals(seen[0].headers.get("Authorization"), "Bearer k");
  assertEquals(decodeURIComponent(seen[0].headers.get("X-Filename")!), "Årsrapport 2026.pdf");
  assertEquals(new Uint8Array(await seen[0].arrayBuffer()), pdf);
});

Deno.test("remote: a pinned region travels in the header and a redirect is refused; unpinned sends neither", async () => {
  const wire: WireResult = { outcome: "ok", format: "pdf", text: "x", truncated: false, warnings: [], images: [], ms: 1 };
  const seen: Request[] = [];
  const deps = { url: "https://x/functions/v1/attachment-extract", serviceKey: "k", fetch: fakeFetch(200, wire, seen) };
  await runExtraction(pdf, "a.pdf", "application/pdf", { ...deps, region: "eu-central-1" });
  await runExtraction(pdf, "a.pdf", "application/pdf", deps);
  assertEquals(seen.map((r) => [r.headers.get("x-region"), r.redirect]), [["eu-central-1", "error"], [null, "follow"]]);
});

Deno.test("text and images are read in-process: no hop, no dependency on attachment-extract", async () => {
  const txt = await runExtraction(bytes, "a.txt", "text/plain", { url: "https://x", serviceKey: "k", fetch: neverFetch });
  assertEquals([txt.outcome, txt.text, txt.engine], ["ok", "plain words", "local"]);
  const csv = await runExtraction(enc.encode("a,b\n1,2\n"), "a.csv", "application/octet-stream", { url: "https://x", serviceKey: "k", fetch: neverFetch });
  assertEquals([csv.outcome, csv.format, csv.engine], ["ok", "csv", "local"]);
  const html = await runExtraction(enc.encode("<html><body><p>Hi</p></body></html>"), "a.html", "text/html", { url: "https://x", serviceKey: "k", fetch: neverFetch });
  assertEquals([html.outcome, html.engine], ["ok", "local"]);
  const json = await runExtraction(enc.encode('{"a":1}'), "a.json", "application/json", { url: "https://x", serviceKey: "k", fetch: neverFetch });
  assertEquals([json.outcome, json.engine], ["ok", "local"]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 10, 0, 0, 0, 10, 8, 2, 0, 0, 0]);
  const img = await runExtraction(png, "a.png", "image/png", { url: "https://x", serviceKey: "k", fetch: neverFetch });
  assertEquals([img.outcome, img.images.length, img.engine], ["ok", 1, "local"]);
});

Deno.test("an .eml goes remote even though it is text (it can hold a PDF)", async () => {
  const seen: Request[] = [];
  const wire: WireResult = { outcome: "ok", format: "eml", text: "x", truncated: false, warnings: [], images: [], ms: 1 };
  const r = await runExtraction(enc.encode("From: a@b\r\n\r\nhi"), "m.eml", "message/rfc822", { url: "https://x", serviceKey: "k", fetch: fakeFetch(200, wire, seen) });
  assertEquals([r.engine, seen.length], ["remote", 1]);
});

Deno.test("remote not deployed (404): falls back to the in-process extractor", async () => {
  const r = await runExtraction(rtf, "a.rtf", "application/rtf", { url: "https://x", serviceKey: "k", fetch: fakeFetch(404) });
  assertEquals([r.outcome, r.engine], ["ok", "local"]);
  assertStringIncludes(r.text, "Hello from RTF");
});

Deno.test("remote unreachable or erroring: a non-PDF is read in-process, a PDF fails", async () => {
  const dns = (() => Promise.reject(new TypeError("dns"))) as typeof fetch;
  const down = await runExtraction(rtf, "a.rtf", "application/rtf", { url: "https://x", serviceKey: "k", fetch: dns });
  assertEquals([down.outcome, down.engine], ["ok", "local_fallback"]);
  const e503 = await runExtraction(rtf, "a.rtf", "application/rtf", { url: "https://x", serviceKey: "k", fetch: fakeFetch(503) });
  assertEquals([e503.outcome, e503.engine], ["ok", "local_fallback"]);
  const garbled = await runExtraction(rtf, "a.rtf", "application/rtf", { url: "https://x", serviceKey: "k", fetch: fakeFetch(200, { nope: 1 }) });
  assertEquals([garbled.outcome, garbled.engine], ["ok", "local_fallback"]);
  const pdfDown = await runExtraction(pdf, "a.pdf", "application/pdf", { url: "https://x", serviceKey: "k", fetch: dns });
  assertEquals([pdfDown.outcome, pdfDown.engine], ["failed", "remote"]);
  assertStringIncludes(pdfDown.warnings[0], "could not be reached");
});

Deno.test("remote resource kill (546), timeout: failed, never retried in-process", async () => {
  const killed = await runExtraction(pdf, "a.pdf", "application/pdf", { url: "https://x", serviceKey: "k", fetch: fakeFetch(546) });
  assertEquals([killed.outcome, killed.engine, killed.format], ["failed", "remote", "pdf"]);
  assertStringIncludes(killed.warnings[0], "too heavy");
  const killedRtf = await runExtraction(rtf, "a.rtf", "application/rtf", { url: "https://x", serviceKey: "k", fetch: fakeFetch(546) });
  assertEquals([killedRtf.outcome, killedRtf.engine], ["failed", "remote"]);
  const slow = (() => Promise.reject(new DOMException("t", "TimeoutError"))) as typeof fetch;
  const timedOut = await runExtraction(rtf, "a.rtf", "application/rtf", { url: "https://x", serviceKey: "k", fetch: slow });
  assertEquals([timedOut.outcome, timedOut.engine], ["failed", "remote"]);
  const garbage = await runExtraction(pdf, "a.pdf", "application/pdf", { url: "https://x", serviceKey: "k", fetch: fakeFetch(200, { nope: 1 }) });
  assertEquals(garbage.outcome, "failed");
});

Deno.test("no URL: runs locally", async () => {
  const r = await runExtraction(rtf, "a.rtf", "application/rtf", { url: null, serviceKey: "" });
  assertEquals(r.engine, "local");
});

Deno.test("audit details are value-free and countable", () => {
  const d = extractAuditDetails(
    { outcome: "ok", format: "docx", text: "secret text", truncated: false, warnings: ["w"], images: [], ms: 12, engine: "remote" },
    5000,
    40.4,
  );
  assertEquals(d, { phase: "extract", outcome: "ok", format: "docx", bytes: 5000, chars_out: 11, images: 0, truncated: false, engine: "remote", extract_ms: 12, wait_ms: 40 });
  assert(!JSON.stringify(d).includes("secret"));
  const odd = extractAuditDetails({ outcome: "unsupported", format: "Kari's file name!", text: "", truncated: false, warnings: [], images: [], ms: 0, engine: "local" }, 1, 1);
  assertEquals(odd.format, "other");
});

Deno.test("withoutImages: a host that never shows tool images gets a true note and an honest outcome", () => {
  const base = { truncated: false, ms: 1, engine: "local" as const };
  const img = { mime_type: "image/jpeg", data: "AA==", source: "attachment", size_bytes: 1 };
  const photo = withoutImages({ ...base, outcome: "ok", format: "jpeg", text: "", warnings: ["The image is attached as image content for you to view. Text in it is not extracted (no OCR)."], images: [img] });
  assertEquals([photo.outcome, photo.images.length, legacyStatus(photo.outcome)], ["unsupported", 0, "unsupported_format"]);
  assertEquals(photo.warnings.length, 1);
  assertStringIncludes(photo.warnings[0], "does not show images");
  const scan = withoutImages({ ...base, outcome: "ok", format: "pdf", text: "", warnings: ["This PDF has no text layer (probably a scan). Its page image is attached for you to read; there is no OCR."], images: [img] });
  assertEquals([scan.outcome, scan.images.length], ["empty", 0]);
  const some = withoutImages({ ...base, outcome: "ok", format: "pdf", text: "Page 1 header", warnings: [], images: [img] });
  assertEquals([some.outcome, some.text], ["ok", "Page 1 header"]);
  const plain = { ...base, outcome: "ok" as const, format: "txt", text: "x", warnings: [], images: [] };
  assertEquals(withoutImages(plain), plain);
});

Deno.test("isChatGptKeyName: ChatGPT's OAuth keys only, by the key's own name", () => {
  for (const n of ["OAuth: ChatGPT", "OAuth: chatgpt.com", "OAuth: chatgpt.com (2)", "OAuth: OpenAI"]) assert(isChatGptKeyName(n), n);
  for (const n of ["OAuth: Codex", "OAuth: claude.ai", "OAuth: Claude (2)", "staging-seed", "My ChatGPT key", "", null, undefined]) {
    assert(!isChatGptKeyName(n), String(n));
  }
});

Deno.test("legacy status words stay for older callers", () => {
  assertEquals(["ok", "empty", "unsupported", "too_large", "failed"].map((o) => legacyStatus(o as never)), [
    "success",
    "partial",
    "unsupported_format",
    "limit_exceeded",
    "failed",
  ]);
});
