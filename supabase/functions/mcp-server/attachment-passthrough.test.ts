import { assertEquals } from "jsr:@std/assert@1";
import { canonicalBase64, decodeBase64Lenient, encodeBase64, isPlainBase64 } from "./fast-base64.ts";
import { parseEmail } from "./mime.ts";
import { partData, withAttachmentBytesSink } from "./attachment-bytes.ts";
import { singleByteTextToBytes } from "./imap-client.ts";

const wrap76 = (b64: string, eol = "\r\n") => b64.replace(/.{1,76}/g, (l) => l + eol);

function messageWith(bytes: Uint8Array): string {
  return [
    "From: a@example.com",
    "To: b@example.com",
    "Subject: t",
    'Content-Type: multipart/mixed; boundary="B"',
    "",
    "--B",
    "Content-Type: text/plain",
    "",
    "hello",
    "--B",
    'Content-Type: application/pdf; name="x.pdf"',
    "Content-Transfer-Encoding: base64",
    'Content-Disposition: attachment; filename="x.pdf"',
    "",
    wrap76(encodeBase64(bytes)).trimEnd(),
    "--B--",
    "",
  ].join("\r\n");
}

Deno.test("canonicalBase64 strips line breaks from plain base64 and refuses anything else", () => {
  for (const n of [0, 1, 2, 3, 57, 1000, 200_000]) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 7 + n) & 255);
    const b64 = encodeBase64(bytes);
    assertEquals(canonicalBase64(wrap76(b64)), b64);
    assertEquals(canonicalBase64(wrap76(b64, "\n")), b64);
  }
  assertEquals(isPlainBase64("QUJD\r\nREVG"), true);
  assertEquals(canonicalBase64("QUJD=REVG"), null);
  assertEquals(canonicalBase64("QUJDRA"), null);
  assertEquals(canonicalBase64("QU JD"), null);
  assertEquals(canonicalBase64("QQ==="), null);
});

Deno.test("a large plain body decodes natively to the same bytes", () => {
  const bytes = new Uint8Array(300_000).map((_, i) => (i * 31) & 255);
  assertEquals(decodeBase64Lenient(wrap76(encodeBase64(bytes))), bytes);
});

Deno.test("a download hands on the part's own base64; a sink still gets the bytes", async () => {
  const bytes = new Uint8Array(150_000).map((_, i) => (i * 13 + 5) & 255);
  const part = parseEmail(messageWith(bytes)).attachments[0];
  assertEquals(part.size, bytes.length);
  const encode = (_: Uint8Array) => "ENCODED";
  assertEquals(partData(part, encode), encodeBase64(bytes));
  const sink = { bytes: null as Uint8Array | null };
  const data = await withAttachmentBytesSink(sink, () => Promise.resolve(partData(part, encode)));
  assertEquals(data, "");
  assertEquals(sink.bytes, bytes);
});

Deno.test("singleByteTextToBytes takes the native path for a long one-octet string", () => {
  const bytes = new Uint8Array(100_000).map((_, i) => i & 255);
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  assertEquals(singleByteTextToBytes(text), bytes);
});
