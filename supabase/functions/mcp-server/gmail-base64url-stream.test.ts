import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { decodeGmailBase64UrlField } from "./gmail-base64url-stream.ts";
import { encodeBase64Url } from "./fast-base64.ts";

function streamOf(text: string, chunk: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i >= bytes.length) return c.close();
      c.enqueue(bytes.slice(i, i + chunk));
      i += chunk;
    },
  });
}

const sample = (n: number) => new Uint8Array(n).map((_, i) => (i * 131 + (i >> 5)) & 255);

Deno.test("decodes Gmail's attachment body for every size and chunking", async () => {
  for (const n of [0, 1, 2, 3, 4, 5, 1000, 65_537, 300_001]) {
    const bytes = sample(n);
    const body = `{\n  "size": ${n},\n  "data": "${encodeBase64Url(bytes)}"\n}\n`;
    for (const chunk of [1, 3, 7, 64, 4096, 1 << 20]) {
      const got = await decodeGmailBase64UrlField(streamOf(body, chunk), "data", n);
      assertEquals(got ?? new Uint8Array(0), bytes, `n=${n} chunk=${chunk}`);
    }
  }
});

Deno.test("decodes a raw message whose field comes after others, padded or not, short estimate", async () => {
  const bytes = sample(200_003);
  const url = encodeBase64Url(bytes);
  const padded = url + "=".repeat((4 - (url.length % 4)) % 4);
  for (const value of [url, padded]) {
    const body = JSON.stringify({ id: "x", snippet: 'says \"raw\": "no"', sizeEstimate: 5, raw: value });
    assertEquals(await decodeGmailBase64UrlField(streamOf(body, 1000), "raw", 10), bytes);
  }
});

Deno.test("an unexpected body shape falls back to JSON.parse", async () => {
  const bytes = sample(5000);
  const body = JSON.stringify({ data: { nested: true }, other: 1 }).replace("}", `, "x": "${"y".repeat(10)}"}`);
  assertEquals(await decodeGmailBase64UrlField(streamOf(body, 50), "data"), null);
  // A field with an escape in it is not base64url: parsed the old way.
  const odd = `{"data": "${encodeBase64Url(bytes)}\\u0041"}`;
  const viaJson = await decodeGmailBase64UrlField(streamOf(odd, 1 << 20), "data");
  assertEquals(viaJson?.length !== undefined, true);
  assertEquals(await decodeGmailBase64UrlField(streamOf('{"size": 0}', 4), "data"), null);
  assertEquals(await decodeGmailBase64UrlField(null, "data"), null);
});

Deno.test("a body cut off inside the value is an error, never a short file", async () => {
  const body = `{"size": 9999, "data": "${encodeBase64Url(sample(9999)).slice(0, 5000)}`;
  await assertRejects(() => decodeGmailBase64UrlField(streamOf(body, 512), "data", 9999), Error, "gmail_body_unreadable");
});
