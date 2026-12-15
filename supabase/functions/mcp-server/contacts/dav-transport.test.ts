import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { pinnedDav, readDavResponse } from "./dav-transport.ts";
import { ContactError } from "./model.ts";

Deno.test("CardDAV blocks private addresses before sending credentials", async () => {
  for (const address of ["127.0.0.1", "169.254.169.254", "[::1]"]) {
    await assertRejects(
      () =>
        pinnedDav(new URL("https://" + address + "/"), { method: "PROPFIND" }),
      ContactError,
    );
  }
});

function read(wire: string, step = 3) {
  const bytes = new TextEncoder().encode(wire);
  let pos = 0;
  return readDavResponse({
    read(buffer) {
      const length = Math.min(step, bytes.length - pos, buffer.length);
      buffer.set(bytes.subarray(pos, pos + length));
      pos += length;
      return Promise.resolve(length || null);
    },
  });
}
Deno.test("Pinned DAV reads fragmented byte-counted, chunked, empty and close-delimited responses", async () => {
  const head = "HTTP/1.1 207 Multi-Status\r\n";
  for (const step of [1, 7, 10000]) {
    assertEquals(
      await (await read(head + "Content-Length: 4\r\n\r\ncøt", step)).text(),
      "cøt",
    );
    assertEquals(
      await (await read(
        head +
          "Transfer-Encoding: chunked\r\n\r\n2\r\nab\r\n3;foo=bar\r\ncde\r\n0\r\nExample: trailer\r\n\r\n",
        step,
      )).text(),
      "abcde",
    );
    assertEquals(
      await (await read(head + "\r\ncontent", step)).text(),
      "content",
    );
    assertEquals(
      (await read('HTTP/1.1 204 No Content\r\nETag: "value"\r\n\r\n', step))
        .headers.get("etag"),
      '"value"',
    );
  }
});
Deno.test("Pinned DAV refuses malformed, conflicting, truncated and oversized response framing", async () => {
  for (
    const body of [
      "Content-Length: 3000001\r\n\r\n",
      "Content-Length: 6\r\n\r\nhello",
      "Content-Length: 2\r\nContent-Length: 2\r\n\r\nhi",
      "Transfer-Encoding: chunked\r\nContent-Length: 2\r\n\r\nhi",
      "Transfer-Encoding: chunked\r\n\r\n4\r\nabc",
      "Transfer-Encoding: chunked\r\n\r\nNaN\r\n",
      "Content-Encoding: gzip\r\n\r\nabc",
    ]
  ) {
    await assertRejects(
      () => read("HTTP/1.1 200 OK\r\n" + body),
      ContactError,
    );
  }
});
