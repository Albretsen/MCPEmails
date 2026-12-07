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

// ── Differential check against the pre-MCPE-34 pipeline ─────────────────────
// What a download returned before: the part decoded by the old decodeContent
// (regex clean, whole quanta, atob; QP and 7bit/8bit as octets) and encoded by
// the old chunked btoa. The pass-through must give the very same string, and
// the same size and bytes, for every transfer encoding and line shape.

function oldDecode(body: string, cte: string): Uint8Array {
  const latin = (s: string) => {
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
    return b;
  };
  if (cte === "base64") {
    const clean = body.replace(/[^A-Za-z0-9+/=]/g, "");
    const whole = clean.slice(0, clean.length - (clean.length % 4));
    try {
      const bin = atob(whole);
      return latin(bin);
    } catch {
      return latin(body);
    }
  }
  if (cte === "quoted-printable") {
    return latin(
      body.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))),
    );
  }
  return latin(body);
}

function oldEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8190) out += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190)));
  return out;
}

function messageWithBody(body: string, cte: string): string {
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
    'Content-Type: application/octet-stream; name="x.bin"',
    `Content-Transfer-Encoding: ${cte}`,
    'Content-Disposition: attachment; filename="x.bin"',
    "",
    body,
    "--B--",
    "",
  ].join("\r\n");
}

Deno.test("pass-through equals the old decode+encode for every encoding and line shape", () => {
  const sample = (n: number, seed: number) => new Uint8Array(n).map((_, i) => (i * 131 + seed * 7 + (i >> 3)) & 255);
  const wrap = (b64: string, width: number, eol: string) =>
    b64.replace(new RegExp(`.{1,${width}}`, "g"), (l) => l + eol).replace(/(\r\n|\n)$/, "");
  const bodies: Array<{ name: string; body: string; cte: string }> = [];
  for (const n of [0, 1, 2, 3, 4, 5, 57, 58, 59, 1000, 70_001, 200_002]) {
    const b64 = encodeBase64(sample(n, n));
    bodies.push({ name: `b64 76 crlf n=${n}`, body: wrap(b64, 76, "\r\n"), cte: "base64" });
    bodies.push({ name: `b64 76 lf n=${n}`, body: wrap(b64, 76, "\n"), cte: "base64" });
    bodies.push({ name: `b64 64 crlf n=${n}`, body: wrap(b64, 64, "\r\n"), cte: "base64" });
    bodies.push({ name: `b64 odd 61 n=${n}`, body: wrap(b64, 61, "\r\n"), cte: "base64" });
    bodies.push({ name: `b64 odd 999 n=${n}`, body: wrap(b64, 999, "\r\n"), cte: "base64" });
    bodies.push({ name: `b64 one line n=${n}`, body: b64, cte: "base64" });
    bodies.push({ name: `b64 trailing blank line n=${n}`, body: wrap(b64, 76, "\r\n") + "\r\n", cte: "base64" });
    bodies.push({ name: `b64 uppercase cte n=${n}`, body: wrap(b64, 76, "\r\n"), cte: "BASE64" });
  }
  // Odd base64 the old decoder tolerated.
  bodies.push({ name: "stray tail bits ==", body: "QR==", cte: "base64" });
  bodies.push({ name: "stray tail bits =", body: "QUJ=", cte: "base64" });
  bodies.push({ name: "stray tail bits long", body: wrap(encodeBase64(sample(70_000, 1)).slice(0, -4) + "QR==", 76, "\r\n"), cte: "base64" });
  bodies.push({ name: "no padding", body: "QUJDRA", cte: "base64" });
  bodies.push({ name: "spaces in body", body: "QUJD REVG", cte: "base64" });
  bodies.push({ name: "trailing spaces per line", body: "QUJD \r\nREVG \r\n", cte: "base64" });
  bodies.push({ name: "tabs", body: "QUJD\tREVG", cte: "base64" });
  bodies.push({ name: "padding mid-body", body: "QQ==QUJD", cte: "base64" });
  bodies.push({ name: "too much padding", body: "QQ===", cte: "base64" });
  bodies.push({ name: "garbage chars", body: "QUJD*REVG!", cte: "base64" });
  bodies.push({ name: "partial quantum", body: "QUJDR", cte: "base64" });
  // Other transfer encodings: decoded and encoded as before, never passed through.
  bodies.push({ name: "quoted-printable", body: "caf=C3=A9 =\r\nsoft break=3D\r\nline", cte: "quoted-printable" });
  bodies.push({ name: "7bit", body: "plain text\r\nline two", cte: "7bit" });
  bodies.push({ name: "8bit", body: "caf\xc3\xa9 \xff\xfe", cte: "8bit" });
  bodies.push({ name: "binary", body: "\x00\x01\x02\xff", cte: "binary" });

  for (const { name, body, cte } of bodies) {
    const part = parseEmail(messageWithBody(body, cte)).attachments[0];
    if (!part) continue; // an empty part is not listed, then or now
    const old = oldDecode(body, cte.toLowerCase());
    assertEquals(part.size, old.length, `${name}: size`);
    assertEquals(part.content, old, `${name}: bytes`);
    assertEquals(partData(part, encodeBase64), oldEncode(old), `${name}: base64`);
  }
});
