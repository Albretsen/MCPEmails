import { assertEquals } from "jsr:@std/assert@1";
import { jsonBody, jsonPieces, longStringChars, STREAM_THRESHOLD_CHARS } from "./json-stream.ts";

const big = (n: number, unit = "QUJD") => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);

Deno.test("jsonPieces joins to exactly JSON.stringify's output", () => {
  const meta = { a: 1, b: null, c: [1, "x", undefined, true], d: undefined, e: "é\"\\\n😀", data: big(300_000) };
  const value = {
    jsonrpc: "2.0",
    id: 7,
    result: {
      content: [{ type: "text", text: JSON.stringify(meta) }, { type: "image", data: meta.data, mimeType: "image/png" }],
      structuredContent: meta,
      isError: false,
    },
  };
  assertEquals([...jsonPieces(value)].join(""), JSON.stringify(value));
});

Deno.test("a slice boundary inside a surrogate pair still decodes to the same text", () => {
  // 256 KiB slices: put an emoji across the first boundary.
  const s = "a".repeat(256 * 1024 - 1) + "😀" + "b".repeat(100_000);
  const joined = [...jsonPieces({ s })].join("");
  assertEquals(JSON.parse(joined), { s });
});

Deno.test("small bodies stay strings; large ones stream the same bytes and call onDone once", async () => {
  const small = jsonBody({ ok: true });
  assertEquals(small, { body: '{"ok":true}', streamed: false });

  const value = { result: { text: big(STREAM_THRESHOLD_CHARS + 10), n: 3 } };
  assertEquals(longStringChars(value) >= STREAM_THRESHOLD_CHARS, true);
  let done = 0;
  const { body, streamed } = jsonBody(value, () => done++);
  assertEquals(streamed, true);
  const text = await new Response(body).text();
  assertEquals(text, JSON.stringify(value));
  assertEquals(done, 1);
});

Deno.test("a cancelled stream still calls onDone", async () => {
  let done = 0;
  const { body } = jsonBody({ t: big(STREAM_THRESHOLD_CHARS + 1) }, () => done++);
  const reader = (body as ReadableStream<Uint8Array>).getReader();
  await reader.read();
  await reader.cancel();
  assertEquals(done, 1);
});
