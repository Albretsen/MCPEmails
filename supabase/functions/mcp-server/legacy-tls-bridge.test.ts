import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";

import {
  charterHandshakeFailed,
  charterImapTarget,
  isLegacyTlsHandshakeFailure,
  legacyTlsBridgeUrl,
  legacyTlsHost,
  LegacyTlsConn,
  signLegacyTlsTarget,
  upgradeAfterStartTls,
} from "./legacy-tls-bridge.ts";

/** Also asserted by apps/web/src/lib/email/legacy-tls-bridge.test.ts. */
const VECTOR = "1c25947601a50434318f158b1698e787424ec1128b6bf9cab08017b07dbdb120";

Deno.test("signature matches the vector the web side verifies", async () => {
  const sig = await signLegacyTlsTarget(
    { host: "exchange.ionos.com", port: 993, protocol: "imap", mode: "tls" },
    1_800_000_000,
    "unit-secret",
  );
  assertEquals(sig, VECTOR);
});

Deno.test("only the listed hosts are bridged", () => {
  assert(legacyTlsHost("exchange.ionos.com"));
  assert(legacyTlsHost("Exchange.IONOS.com."));
  assert(legacyTlsHost("smtp.exchange.ionos.com"));
  assert(legacyTlsHost("exchange.ionos.eu"));
  assert(legacyTlsHost("imap.139.com"));
  assert(!legacyTlsHost("smtp.139.com"));
  assert(!legacyTlsHost("exchange2019.ionos.eu"));
  assert(!legacyTlsHost("imap.gmail.com"));
  assert(!legacyTlsHost("evil-exchange.ionos.com"));
});

Deno.test("only a TLS-level failure qualifies", () => {
  const eof = new Error("unexpected end of file");
  eof.name = "UnexpectedEof";
  assert(isLegacyTlsHandshakeFailure(eof));
  assert(isLegacyTlsHandshakeFailure(new Error("unexpected end of file")));
  // Deno's wording for imap.139.com, probed 2026-12-26.
  assert(isLegacyTlsHandshakeFailure(new Error("received fatal alert: HandshakeFailure")));
  assert(!isLegacyTlsHandshakeFailure(new Error("IMAP authentication failed: NO LOGIN failed")));
  assert(!isLegacyTlsHandshakeFailure(new Error("IMAP connect to x:993 timed out after 15000ms")));
  assert(!isLegacyTlsHandshakeFailure("unexpected end of file"));
});

Deno.test("bridge URL is wss on the app origin and carries the signed target", async () => {
  const url = new URL(
    await legacyTlsBridgeUrl(
      { host: "smtp.exchange.ionos.com", port: 587, protocol: "smtp", mode: "starttls" },
      { secret: "unit-secret", appUrl: "https://mcpemails.com" },
      1_000_000_000_000,
    ),
  );
  assertEquals(url.protocol, "wss:");
  assertEquals(url.host, "mcpemails.com");
  assertEquals(url.pathname, "/api/internal/legacy-tls");
  assertEquals(url.searchParams.get("mode"), "starttls");
  assertEquals(url.searchParams.get("exp"), String(1_000_000_000 + 60));
  assertEquals(url.searchParams.get("sig")?.length, 64);
});

Deno.test("refuses without a secret and refuses unlisted hosts", async () => {
  await assertRejects(() =>
    legacyTlsBridgeUrl(
      { host: "exchange.ionos.com", port: 993, protocol: "imap", mode: "tls" },
      { secret: undefined, appUrl: "https://mcpemails.com" },
    )
  );
  await assertRejects(() =>
    LegacyTlsConn.open(
      { host: "imap.gmail.com", port: 993, protocol: "imap", mode: "tls" },
      { secret: "s", appUrl: "https://mcpemails.com" },
    )
  );
});

/**
 * A stand-in for the web route's socket: answers "open", sends a greeting,
 * echoes binary frames and answers "starttls" with "tls-ok". Proves framing,
 * buffering across partial reads, and the STARTTLS control step, without the
 * network (CI runs these tests without --allow-net).
 */
class FakeBridgeSocket {
  binaryType = "blob";
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: unknown[] = [];
  url = "";
  constructor() {
    queueMicrotask(() => {
      this.onmessage?.({ data: "open" });
      this.onmessage?.({ data: new TextEncoder().encode("220 hello\r\n").buffer });
    });
  }
  send(data: unknown) {
    this.sent.push(data);
    queueMicrotask(() => {
      if (typeof data === "string") {
        if (data === "starttls") this.onmessage?.({ data: "tls-ok" });
        return;
      }
      const bytes = data as Uint8Array;
      this.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    });
  }
  close() {
    queueMicrotask(() => this.onclose?.());
  }
}

Deno.test("conn reads, writes and upgrades through a bridge", async () => {
  let fake: FakeBridgeSocket | null = null;
  const conn = await LegacyTlsConn.open(
    { host: "smtp.exchange.ionos.com", port: 587, protocol: "smtp", mode: "starttls" },
    { secret: "s", appUrl: "https://mcpemails.com" },
    1_000,
    (url) => {
      fake = new FakeBridgeSocket();
      fake.url = url;
      return fake as unknown as WebSocket;
    },
  );
  assert(fake!.url.startsWith("wss://mcpemails.com/api/internal/legacy-tls?"));
  const buf = new Uint8Array(4);
  const first = await conn.read(buf);
  assertEquals(new TextDecoder().decode(buf.subarray(0, first!)), "220 ");
  const rest = new Uint8Array(64);
  const n = await conn.read(rest);
  assertEquals(new TextDecoder().decode(rest.subarray(0, n!)), "hello\r\n");

  await upgradeAfterStartTls(conn as unknown as Deno.Conn, "smtp.exchange.ionos.com");
  await assertRejects(() => conn.startTls());

  await conn.write(new TextEncoder().encode("EHLO x\r\n"));
  const echo = new Uint8Array(64);
  const m = await conn.read(echo);
  assertEquals(new TextDecoder().decode(echo.subarray(0, m!)), "EHLO x\r\n");
  conn.close();
  assertEquals(await conn.read(echo), null);
  await assertRejects(() => conn.write(new Uint8Array([1])));
});

Deno.test("open fails cleanly when the bridge reports an upstream error", async () => {
  await assertRejects(
    () =>
      LegacyTlsConn.open(
        { host: "exchange.ionos.com", port: 993, protocol: "imap", mode: "tls" },
        { secret: "s", appUrl: "https://mcpemails.com" },
        1_000,
        () => {
          const ws = {
            binaryType: "",
            onmessage: null as ((ev: { data: unknown }) => void) | null,
            onclose: null as (() => void) | null,
            onerror: null,
            send() {},
            close() {},
          };
          queueMicrotask(() => {
            ws.onmessage?.({ data: "error:ECONNREFUSED" });
            ws.onclose?.();
          });
          return ws as unknown as WebSocket;
        },
      ),
    Error,
    "ECONNREFUSED",
  );
});

for (const host of ["mobile.charter.net", "mail.twc.com"]) {
  Deno.test(`${host} IMAP handshake fallback is limited to the verified target and errors`, () => {
    const reset = new Error("connection reset");
    assert(charterHandshakeFailed(host, 993, reset));
    assert(charterHandshakeFailed(host, 993, new Error("unexpected end of file")));
    assert(!charterHandshakeFailed(host, 993, new Error("invalid certificate")));
    assert(!charterHandshakeFailed(host, 143, reset));
    assert(!charterHandshakeFailed("other." + host, 993, reset));
    assert(!charterImapTarget({ host, port: 993, protocol: "smtp", mode: "tls" }));
    assert(!charterImapTarget({ host, port: 993, protocol: "imap", mode: "starttls" }));
  });
}
