import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { eventTransport, validSecret } from "./mcp-events-transport.ts";

const key = "whsec_" + btoa("x".repeat(32));
const old = "whsec_" + btoa("y".repeat(24));
const url = "https://callback.example.com/event?a=1";
const event = { eventId: "evt_123", name: "email.received", data: { message_id: "ø" } };
const encode = (s: string) => new TextEncoder().encode(s);

function fixture(reply: (challenge: string) => string, addresses = ["8.8.8.8"]) {
  const requests: string[] = [];
  const connects: string[] = [];
  const transport = eventTransport({
    lookup: () => Promise.resolve(addresses.map(address => ({ address, family: 4 }))),
    connect({ hostname }) {
      connects.push(hostname);
      let request = "", response: Uint8Array | undefined;
      return Promise.resolve({
        peer: hostname,
        conn: {
          write(bytes: Uint8Array) {
            request += new TextDecoder().decode(bytes);
            return Promise.resolve(bytes.length);
          },
          read(buf: Uint8Array) {
            if (!response) {
              requests.push(request);
              response = encode(reply(JSON.parse(request.split("\r\n\r\n")[1]).challenge));
            }
            if (!response.length) return Promise.resolve(null);
            const part = response.subarray(0, Math.min(buf.length, 7));
            buf.set(part);
            response = response.subarray(part.length);
            return Promise.resolve(part.length);
          },
          close() {},
        },
      });
    },
    startTls(conn, hostname) {
      assertEquals(hostname, "callback.example.com");
      return Promise.resolve(conn);
    },
  });
  return { ...transport, connects, requests };
}

async function checkRequest(request: string, expected: string[]) {
  const [head, body] = request.split("\r\n\r\n");
  const [path, ...lines] = head.split("\r\n");
  assertEquals(path, "POST /event?a=1 HTTP/1.1");
  const headers = Object.fromEntries(lines.map(h => h.split(": ")));
  assertEquals(headers.Host, "callback.example.com");
  assertEquals(headers["Content-Type"], "application/json");
  assertEquals(headers["Content-Length"], String(encode(body).length));
  assertEquals(headers["X-MCP-Subscription-Id"], "sub_1");
  const id = headers["webhook-id"], timestamp = headers["webhook-timestamp"];
  assert(Math.abs(Date.now() / 1000 - Number(timestamp)) < 10);
  const signatures = headers["webhook-signature"].split(" ");
  assertEquals(signatures.length, expected.length);
  for (const [i, secret] of expected.entries()) {
    const k = await crypto.subtle.importKey("raw", encode(atob(secret.slice(6))),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    assert(signatures[i].startsWith("v1,"));
    const sig = Uint8Array.from(atob(signatures[i].slice(3)), c => c.charCodeAt(0));
    assert(await crypto.subtle.verify("HMAC", k, sig, encode([id, timestamp, body].join("."))));
  }
  return { id, data: JSON.parse(body) };
}

Deno.test("MCP Events validates the decoded Standard Webhooks key length and encoding", () => {
  for (const n of [23, 24, 25, 32, 63, 64, 65]) {
    assertEquals(validSecret("whsec_" + btoa("x".repeat(n))), n >= 24 && n <= 64);
  }
  for (const invalid of [null, 5, "", key.slice(6), key + "=", old + " ", old + "!!", old + "A"]) {
    assert(!validSecret(invalid));
  }
});

Deno.test("MCP Events signs fresh verification challenges and verifies fragmented echoes", async () => {
  for (const mode of ["length", "chunked", "close"]) {
    const t = fixture(challenge => {
      const body = JSON.stringify({ challenge });
      const prefix = "HTTP/1.1 200 OK\r\n";
      if (mode === "length") return prefix + "Content-Length: " + body.length + "\r\n\r\n" + body;
      if (mode === "close") return prefix + "\r\n" + body;
      return prefix + "Transfer-Encoding: chunked\r\n\r\n1\r\n{\r\n" +
        (body.length - 1).toString(16) + "\r\n" + body.slice(1) + "\r\n0\r\n\r\n";
    });
    assert(await t.verifyCallback(url, key, "sub_1"));
    assert(await t.verifyCallback(url, key, "sub_1"));
    const a = await checkRequest(t.requests[0], [key]), b = await checkRequest(t.requests[1], [key]);
    assertEquals(a.data.type, "verification");
    assertNotEquals(a.id, b.id);
    assertNotEquals(a.data.challenge, b.data.challenge);
    assertEquals(t.connects, ["8.8.8.8", "8.8.8.8"]);
  }
});

Deno.test("MCP Events fails closed on redirect, wrong echo, oversized, ambiguous and truncated responses", async () => {
  for (const response of [
    "HTTP/1.1 302 Found\r\nLocation: https://example.org\r\n\r\n",
    "HTTP/1.1 200 OK\r\n\r\n{}",
    "HTTP/1.1 200 OK\r\n\r\n" + " ".repeat(17000),
    "HTTP/1.1 200 OK\r\nContent-Length: 32\r\nTransfer-Encoding: chunked\r\n\r\n",
    "HTTP/1.1 200 OK\r\nContent-Length: 999\r\n\r\n",
    "HTTP/1.1 200 OK\r\n\r\ninvalid",
  ]) {
    const t = fixture(challenge => response + JSON.stringify({ challenge }));
    assert(!await t.verifyCallback(url, key, "sub_1"));
    assertEquals(t.connects.length, 1);
  }
});

Deno.test("MCP Events dual-signs exact event bytes across rotation and preserves HTTP status", async () => {
  const t = fixture(() => "HTTP/1.1 410 Gone\r\n\r\n");
  assertEquals(await t.sendEvent(url, key, "sub_1", event, old), 410);
  const sent = await checkRequest(t.requests[0], [key, old]);
  assertEquals(sent.id, event.eventId);
  assertEquals(sent.data, event);
});

Deno.test("MCP Events guards both requests before connecting and bounds UTF-8 payloads", async () => {
  const t = fixture(() => "", ["8.8.8.8", "10.2.3.4"]);
  for (const dest of [url, "https://127.0.0.1/", "http://example.com", url + "#"]) {
    assert(!await t.verifyCallback(dest, key, "sub_1"));
    assert((await t.sendEvent(dest, key, "sub_1", event)) < 200 || dest.endsWith("#"));
  }
  assertEquals(await t.sendEvent(url, key, "sub_1", { ...event, data: "ø".repeat(131072) }), 413);
  assertEquals(t.connects.length, 0);
});
