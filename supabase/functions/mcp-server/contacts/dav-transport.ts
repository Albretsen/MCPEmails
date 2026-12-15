// Only built-in hosts use fetch. Custom DAV requires a connection pinned to
// an approved public address while still verifying the original TLS hostname.
import { guardHttpsHost, isAllowedAddress } from "../host-guard.ts";
import { ContactError, requireValid } from "./model.ts";

const invalid = "Invalid CardDAV address.";
const malformed = "Incomplete CardDAV HTTP response.";

const maxBytes = 3_000_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

type Reader = { read(buffer: Uint8Array): Promise<number | null> };

// A bounded HTTP/1.1 reader. One request per TLS socket, no connection
// reuse, no decompression and no unbounded buffering of chunk metadata.
export async function readDavResponse(socket: Reader) {
  const wire = new Uint8Array(maxBytes + 128 * 1024);
  let pos = 0, used = 0;
  async function more() {
    requireValid(
      used < wire.length,
      "Too much contact data. Choose a smaller address book.",
    );
    const count = await socket.read(
      wire.subarray(used, Math.min(used + 32768, wire.length)),
    );
    if (count === null) return false;
    used += count;
    return true;
  }
  async function line() {
    let i = pos;
    for (;;) {
      while (i + 1 < used) {
        requireValid(i - pos <= 16_384, malformed);
        if (wire[i] === 13 && wire[i + 1] === 10) {
          const value = dec.decode(wire.subarray(pos, i));
          pos = i + 2;
          return value;
        }
        i++;
      }
      requireValid(await more(), malformed);
    }
  }
  async function take(n: number) {
    requireValid(Number.isSafeInteger(n) && n >= 0 && n <= maxBytes, malformed);
    while (used - pos < n) requireValid(await more(), malformed);
    pos += n;
    return wire.subarray(pos - n, pos);
  }
  const status = Number(
    (await line()).match(/^HTTP\/1\.[01] ([2-5]\d\d)(?: |$)/)?.[1],
  );
  requireValid(status, malformed);
  const headers = new Headers();
  for (;;) {
    const field = await line();
    requireValid(pos <= 64 * 1024, malformed);
    if (!field) break;
    const index = field.indexOf(":");
    requireValid(index > 0, malformed);
    headers.append(field.slice(0, index), field.slice(index + 1));
  }
  const meta = { status, headers };
  // Status and headers alone suffice for redirects, errors and empty writes.
  if (status >= 300 || status === 204 || status === 205) {
    return new Response(null, meta);
  }
  const coding = headers.get("transfer-encoding")?.toLowerCase();
  const size = headers.get("content-length");
  requireValid(
    (!coding || coding === "chunked" && size === null) &&
      (headers.get("content-encoding") ?? "identity") === "identity",
    malformed,
  );
  if (coding === "chunked") {
    const body = new Uint8Array(maxBytes);
    let at = 0;
    for (let i = 0; i < 16384; i++) {
      const count = (await line()).split(";", 1)[0];
      requireValid(/^[0-9a-f]{1,12}$/i.test(count), malformed);
      const n = parseInt(count, 16);
      if (n === 0) {
        while (await line()) { /* discard bounded trailers */ }
        return new Response(body.subarray(0, at), meta);
      }
      requireValid(at + n <= maxBytes, malformed);
      body.set(await take(n), at);
      at += n;
      requireValid(await line() === "", malformed);
    }
    throw new ContactError(malformed);
  }
  if (size !== null) {
    requireValid(/^\d+$/.test(size), malformed);
    return new Response(await take(Number(size)), meta);
  }
  while (await more()) requireValid(used - pos <= maxBytes, malformed);
  requireValid(used - pos <= maxBytes, malformed);
  return new Response(wire.subarray(pos, used), meta);
}

export async function pinnedDav(url: URL, init: RequestInit) {
  const { signal } = init;
  requireValid(
    url.protocol === "https:" && !url.port && !url.username && !url.password &&
      !url.search && !url.hash,
    invalid,
  );
  const verdict = await guardHttpsHost(url.hostname);
  requireValid(verdict.ok, "Public CardDAV server unavailable.");
  const method = init.method ?? "GET";
  requireValid(
    ["GET", "PROPFIND", "REPORT", "DELETE", "PUT"].includes(method),
    invalid,
  );
  const payload = enc.encode(String(init.body ?? ""));
  const headers = new Headers(init.headers);
  const lines = [
    method + " " + url.pathname + " HTTP/1.1",
    "Host: " + url.hostname,
    "Connection: close",
    "Accept-Encoding: identity",
    "Content-Length: " + payload.length,
  ];
  for (const [key, value] of headers) {
    requireValid(
      ["authorization", "depth", "content-type", "if-match", "if-none-match"]
        .includes(key) && /^[\x20-\x7e]*$/.test(value),
      invalid,
    );
    lines.push(key + ": " + value);
  }
  signal?.throwIfAborted();
  let socket: Deno.TcpConn | Deno.TlsConn | undefined;
  const close = () => {
    try {
      socket?.close();
    } catch { /* closed or transferred */ }
  };
  signal?.addEventListener("abort", close, { once: true });
  try {
    socket = await Deno.connect({ hostname: verdict.address, port: 443 });
    signal?.throwIfAborted();
    requireValid(isAllowedAddress(socket.remoteAddr.hostname), invalid);
    socket = await Deno.startTls(socket, { hostname: url.hostname });
    signal?.throwIfAborted();
    for (
      const bytes of [enc.encode(lines.join("\r\n") + "\r\n\r\n"), payload]
    ) {
      for (let at = 0; at < bytes.length;) {
        at += await socket.write(bytes.subarray(at));
      }
    }
    return await readDavResponse(socket);
  } finally {
    signal?.removeEventListener("abort", close);
    close();
  }
}
