import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { extractAuditDetails, legacyStatus, runExtraction, type WireResult } from "./service.ts";

const enc = new TextEncoder();
const bytes = enc.encode("plain words");

function fakeFetch(status: number, body?: unknown, seen?: Request[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen?.push(new Request(input, init));
    return new Response(body === undefined ? "nope" : JSON.stringify(body), { status });
  }) as typeof fetch;
}

Deno.test("remote: posts raw bytes with the service key and the escaped name", async () => {
  const seen: Request[] = [];
  const wire: WireResult = { outcome: "ok", format: "txt", text: "plain words", truncated: false, warnings: [], images: [], ms: 3 };
  const r = await runExtraction(bytes, "Årsrapport 2026.txt", "text/plain", { url: "https://x/functions/v1/attachment-extract", serviceKey: "k", fetch: fakeFetch(200, wire, seen) });
  assertEquals([r.outcome, r.text, r.engine], ["ok", "plain words", "remote"]);
  assertEquals(seen[0].headers.get("Authorization"), "Bearer k");
  assertEquals(decodeURIComponent(seen[0].headers.get("X-Filename")!), "Årsrapport 2026.txt");
  assertEquals(new Uint8Array(await seen[0].arrayBuffer()), bytes);
});

Deno.test("remote not deployed (404): falls back to the in-process extractor", async () => {
  const r = await runExtraction(bytes, "a.txt", "text/plain", { url: "https://x", serviceKey: "k", fetch: fakeFetch(404) });
  assertEquals([r.outcome, r.text, r.engine], ["ok", "plain words", "local"]);
});

Deno.test("remote resource kill (546) and errors: failed, never retried in-process", async () => {
  const killed = await runExtraction(bytes, "a.pdf", "application/pdf", { url: "https://x", serviceKey: "k", fetch: fakeFetch(546) });
  assertEquals([killed.outcome, killed.engine, killed.format], ["failed", "remote", "pdf"]);
  assertStringIncludes(killed.warnings[0], "too heavy");
  const thrown = await runExtraction(bytes, "a.pdf", "application/pdf", {
    url: "https://x",
    serviceKey: "k",
    fetch: (() => Promise.reject(new TypeError("dns"))) as typeof fetch,
  });
  assertEquals(thrown.outcome, "failed");
  const garbage = await runExtraction(bytes, "a.pdf", "application/pdf", { url: "https://x", serviceKey: "k", fetch: fakeFetch(200, { nope: 1 }) });
  assertEquals(garbage.outcome, "failed");
});

Deno.test("no URL: runs locally", async () => {
  const r = await runExtraction(bytes, "a.txt", "text/plain", { url: null, serviceKey: "" });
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

Deno.test("legacy status words stay for older callers", () => {
  assertEquals(["ok", "empty", "unsupported", "too_large", "failed"].map((o) => legacyStatus(o as never)), [
    "success",
    "partial",
    "unsupported_format",
    "limit_exceeded",
    "failed",
  ]);
});
