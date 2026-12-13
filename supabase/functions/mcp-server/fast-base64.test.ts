import { assertEquals } from "jsr:@std/assert@1";
import { decodeBase64Lenient, decodeBase64LenientJs, decodeBase64Url, encodeBase64, encodeBase64Js, encodeBase64Url } from "./fast-base64.ts";
import { base64DecodedLength } from "./mime.ts";

function slowEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function wrap76(b64: string): string {
  return b64.replace(/.{1,76}/g, (line) => line + "\r\n");
}

Deno.test("encodeBase64 matches btoa for every tail length and all byte values", () => {
  for (let n = 0; n < 70; n++) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 37 + n * 11) & 255);
    assertEquals(encodeBase64(bytes), slowEncode(bytes));
  }
  const all = new Uint8Array(256).map((_, i) => i);
  assertEquals(encodeBase64(all), slowEncode(all));
});

Deno.test("decodeBase64Lenient round-trips MIME-wrapped base64", () => {
  for (const n of [0, 1, 2, 3, 4, 57, 58, 59, 1000, 65_536]) {
    const bytes = crypto.getRandomValues(new Uint8Array(n));
    const text = wrap76(slowEncode(bytes));
    assertEquals(decodeBase64Lenient(text), bytes);
  }
});

Deno.test("decodeBase64Lenient refuses what the lenient MIME path must handle", () => {
  assertEquals(decodeBase64Lenient("QUJD=REVG"), null); // data after padding
  assertEquals(decodeBase64Lenient("QUJDRA"), null); // not whole quanta, no padding
  assertEquals(decodeBase64Lenient("QUJDR"), null); // one stray sextet
  assertEquals(decodeBase64Lenient("QQ==="), null); // too much padding
  assertEquals(decodeBase64Lenient("QQ=="), new TextEncoder().encode("A"));
  assertEquals(decodeBase64Lenient("QUI="), new TextEncoder().encode("AB"));
  // Characters outside the alphabet are skipped, as the old regex clean did.
  assertEquals(decodeBase64Lenient("QUéJD\t"), new TextEncoder().encode("ABC"));
});

Deno.test("the JS encoder and decoder agree with the public ones (native or not)", () => {
  for (const n of [0, 1, 2, 3, 100, 4097]) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 131 + 7) & 255);
    assertEquals(encodeBase64Js(bytes), encodeBase64(bytes));
    const text = wrap76(encodeBase64(bytes));
    assertEquals(decodeBase64LenientJs(text), bytes);
    assertEquals(decodeBase64Lenient(text), bytes);
  }
  for (const odd of ["QUJD=REVG", "QUJDRA", "QUJDR", "QQ==="]) {
    assertEquals(decodeBase64LenientJs(odd), null);
  }
});

Deno.test("encodeBase64Url is the url alphabet without padding", () => {
  for (let n = 0; n < 40; n++) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 251 + n * 3) & 255);
    const expected = slowEncode(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
    assertEquals(encodeBase64Url(bytes), expected);
  }
});

Deno.test("base64DecodedLength (fast scan) equals the decoded length, CRLF or LF, any tail", () => {
  for (let n = 0; n < 200; n++) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 13 + n) & 255);
    const b64 = encodeBase64(bytes);
    assertEquals(base64DecodedLength(wrap76(b64)), n);
    assertEquals(base64DecodedLength(wrap76(b64).replaceAll("\r\n", "\n")), n);
    // A cut partial quantum is dropped, as the decode does.
    if (b64.length > 4 && !b64.includes("=")) {
      assertEquals(base64DecodedLength(b64.slice(0, -1)), ((b64.length - 4) / 4) * 3);
    }
  }
  assertEquals(base64DecodedLength("QUJD=REVG"), null);
});

Deno.test("decodeBase64Url gives the bytes the old regex swap + atob gave (Gmail data/raw)", () => {
  const old = (s: string) => {
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  };
  for (const n of [0, 1, 2, 3, 4, 100, 65_537, 300_001]) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 197 + n) & 255);
    const url = encodeBase64Url(bytes);
    assertEquals(decodeBase64Url(url), old(url));
    assertEquals(decodeBase64Url(url), bytes);
    const padded = url + "=".repeat((4 - (url.length % 4)) % 4);
    assertEquals(decodeBase64Url(padded), bytes);
  }
});
