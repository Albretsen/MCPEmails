import { assert, assertEquals } from "jsr:@std/assert@1";
import { extractPdfSnippets, extractPdfTextOperators } from "./pdf-text.ts";

const latin1 = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
const fromLatin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

async function deflate(text: string | Uint8Array): Promise<Uint8Array> {
  const input = typeof text === "string" ? new TextEncoder().encode(text) : text;
  const stream = new Blob([input as unknown as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function concat(...parts: (string | Uint8Array)[]): Uint8Array {
  const arrays = parts.map((p) => (typeof p === "string" ? fromLatin1(p) : p));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

/** Seeded noise, so a failure reproduces. */
function noise(size: number, seed = 1): Uint8Array {
  const out = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}

Deno.test("text operators: Tj, ' and \" strings are collected", () => {
  const source = "BT /F1 12 Tf (Hello) Tj (next line) ' 1 2 (spaced) \" ET";
  assertEquals(extractPdfTextOperators(source), ["Hello", "next line", "spaced"]);
});

Deno.test("text operators: TJ arrays keep their strings, skip kerning numbers and hex", () => {
  const source = "[(Inv) -20 (oice) 120.5 <48656C6C6F> (total)] TJ";
  assertEquals(extractPdfTextOperators(source), ["Inv", "oice", "total"]);
});

Deno.test("text operators: strings not drawn by a text operator are ignored", () => {
  const source = "/Title (Not body text) /Author (Nobody) [0 0 612 792] /MediaBox [(x)] 0 d";
  assertEquals(extractPdfTextOperators(source), []);
});

Deno.test("text operators: escapes use ONE backslash and decode", () => {
  // The old regex required two backslashes, so these strings were dropped.
  const source = String.raw`(a \(b\) c\\d) Tj (line\nbreak) Tj (\101\102C) Tj (cont\
inued) Tj (unknown \q) Tj`;
  assertEquals(extractPdfTextOperators(source), ["a (b) c\\d", "line\nbreak", "ABC", "continued", "unknown q"]);
});

Deno.test("text operators: balanced parentheses nest inside a literal", () => {
  assertEquals(extractPdfTextOperators("(f(x) = y) Tj"), ["f(x) = y"]);
});

Deno.test("text operators: an unclosed literal does not hide later text", () => {
  const source = "(" + "x".repeat(20_000) + " (after) Tj";
  // The unclosed literal is abandoned at its length cap and scanning resumes.
  assertEquals(extractPdfTextOperators(source), ["after"]);
});

Deno.test("text operators: linear on inputs that made the old regex quadratic", () => {
  // Each of these took the old regexes O(n^2): every `[` (or `(`) without its
  // operator rescanned to the end of the input. 512 KB of noise took 187 ms
  // there and 2 MB about 3 s; 4 MB of each pattern here must stay far below
  // the worker's 2 s CPU budget in total.
  const size = 4 * 1024 * 1024;
  const inputs = [
    latin1(noise(size)),
    "[".repeat(size),
    "[ 1 ".repeat(size / 4),
    "(".repeat(size),
    "[<a".repeat(size / 3),
    "[(a)".repeat(size / 4),
  ];
  const t0 = performance.now();
  for (const input of inputs) extractPdfTextOperators(input);
  const ms = performance.now() - t0;
  assert(ms < 1500, `scanning ${inputs.length} x 4 MB took ${Math.round(ms)} ms`);
});

Deno.test("pdf: text inside a FlateDecode stream is found even when the deflate data holds CR/LF bytes", async () => {
  // Find content whose compressed form contains a 0x0A or 0x0D byte. The old
  // code stripped every such byte before inflating, which corrupted the stream.
  let content = "";
  let compressed: Uint8Array = new Uint8Array();
  for (let i = 0; i < 500; i++) {
    // The padding makes deflate really compress (a short input is stored
    // verbatim), so the text is only reachable by inflating.
    content = `BT /F1 12 Tf (Invoice ${i} due) Tj [(Tot) -15 (al 42)] TJ ET\n` + "q 1 0 0 1 0 0 cm Q\n".repeat(50);
    compressed = await deflate(content);
    if (compressed.includes(0x0a) || compressed.includes(0x0d)) break;
  }
  assert(compressed.includes(0x0a) || compressed.includes(0x0d), "no test content with CR/LF in its deflate data");
  assert(!latin1(compressed).includes("Invoice"), "deflate stored the text verbatim");

  const pdf = concat(
    "%PDF-1.4\n1 0 obj << /Length ", String(compressed.length), " /Filter /FlateDecode >>\nstream\r\n",
    compressed,
    "\r\nendstream\nendobj\n%%EOF\n",
  );
  const snippets = await extractPdfSnippets(pdf);
  const number = content.match(/Invoice (\d+)/)![1];
  assertEquals(snippets, [`Invoice ${number} due`, "Tot", "al 42"]);
});

Deno.test("pdf: inflated output is capped, so a deflate bomb cannot exhaust memory", async () => {
  const bomb = await deflate(new Uint8Array(64 * 1024 * 1024)); // 64 MB of zeros, ~64 KB compressed
  const text = await deflate("BT (still read) Tj ET\n" + "q Q\n".repeat(100));
  const pdf = concat(
    "%PDF-1.4\n1 0 obj << /Filter /FlateDecode >>\nstream\n", bomb, "\nendstream\nendobj\n",
    "2 0 obj << /Filter /FlateDecode >>\nstream\n", text, "\nendstream\nendobj\n",
  );
  const t0 = performance.now();
  const snippets = await extractPdfSnippets(pdf);
  assertEquals(snippets, ["still read"]);
  assert(performance.now() - t0 < 2000);
});

Deno.test("pdf: corrupt stream data is skipped without throwing", async () => {
  const pdf = concat("%PDF-1.4\n<< /Filter /FlateDecode >>\nstream\n", noise(4096, 7), "\nendstream\n(raw) Tj");
  assertEquals(await extractPdfSnippets(pdf), ["raw"]);
});
