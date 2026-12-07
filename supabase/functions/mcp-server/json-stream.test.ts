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

Deno.test("a stream cut off at any chunk never parses as JSON (no silent truncation)", async () => {
  // If the worker dies mid-stream the client holds a 200 with a body cut short.
  // Every such prefix of a JSON-RPC response is invalid JSON, so a client fails
  // loudly (as it does on a 546), and never decodes a shortened file.
  const value = { jsonrpc: "2.0", id: 1, result: { structuredContent: { data: big(STREAM_THRESHOLD_CHARS + 5) }, isError: false } };
  const { body } = jsonBody(value);
  const reader = (body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let soFar = "";
  let cuts = 0;
  for (;;) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    soFar += decoder.decode(chunk, { stream: true });
    if (soFar.length === JSON.stringify(value).length) break;
    let parsed = true;
    try {
      JSON.parse(soFar);
    } catch {
      parsed = false;
    }
    assertEquals(parsed, false);
    cuts++;
  }
  assertEquals(cuts > 2, true);
  assertEquals(JSON.parse(soFar), value);
});

Deno.test("a streamed body declares its exact byte length", async () => {
  const meta = { a: 1, b: null, c: [1, "x", undefined, true, () => 1], d: undefined, e: "é\"\\\n😀 ", data: big(300_000) };
  const surrogateSplit = "a".repeat(256 * 1024 - 1) + "😀" + "b".repeat(100_000);
  const values = [
    { result: { text: big(STREAM_THRESHOLD_CHARS + 10), n: 3 } },
    {
      jsonrpc: "2.0",
      id: 7,
      result: {
        content: [{ type: "text", text: JSON.stringify({ ...meta, data: big(STREAM_THRESHOLD_CHARS) }) }],
        structuredContent: { ...meta, data: big(STREAM_THRESHOLD_CHARS) },
      },
    },
    { s: surrogateSplit + big(STREAM_THRESHOLD_CHARS), t: "ünïcödé ".repeat(20_000), q: '"'.repeat(70_000) },
  ];
  for (const value of values) {
    const { body, streamed, length } = jsonBody(value);
    assertEquals(streamed, true);
    const bytes = new Uint8Array(await new Response(body).arrayBuffer());
    assertEquals(length, bytes.length);
    assertEquals(JSON.parse(new TextDecoder().decode(bytes)), JSON.parse(JSON.stringify(value)));
  }
  assertEquals(jsonBody({ ok: true }).length, undefined);
});

Deno.test("a cancelled stream still calls onDone", async () => {
  let done = 0;
  const { body } = jsonBody({ t: big(STREAM_THRESHOLD_CHARS + 1) }, () => done++);
  const reader = (body as ReadableStream<Uint8Array>).getReader();
  await reader.read();
  await reader.cancel();
  assertEquals(done, 1);
});
