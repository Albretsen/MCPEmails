// ChatGPT supplies a Standard Webhooks key. This is a different wire format
// from MCPEmails-Signature, but both use the same DNS-pinned HTTPS transport.
import {
  createPinnedTransport,
  parseStatusLine,
  type PinnedTransportOptions,
  type StreamConn,
} from "../client-api/webhooks/transport.ts";

const bytes = new TextEncoder();
const base64 = (value: Uint8Array) => btoa(String.fromCharCode(...value));

export function validSecret(value: unknown): value is string {
  if (typeof value !== "string" || !/^whsec_[A-Za-z0-9+/]{32,86}={0,2}$/.test(value)) return false;
  try {
    const raw = atob(value.slice(6));
    return raw.length >= 24 && raw.length <= 64 &&
      btoa(raw).replace(/=+$/, "") === value.slice(6).replace(/=+$/, "");
  } catch {
    return false;
  }
}

async function sign(secret: string, input: Uint8Array<ArrayBuffer>): Promise<string> {
  const raw = Uint8Array.from(atob(secret.slice(6)), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return "v1," + base64(new Uint8Array(await crypto.subtle.sign("HMAC", key, input)));
}

// The challenge is random ASCII. Compare every character even on a mismatch.
function matches(expected: string, actual: unknown) {
  if (typeof actual !== "string" || expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  return diff === 0;
}

// HTTP/1.x, Connection: close. Bound the entire response including framing.
// Content-Length and chunked replies need not wait for the peer to close.
async function verifyEcho(conn: StreamConn, challenge: string): Promise<number | null> {
  const buf = new Uint8Array(16 * 1024);
  let end = 0, pos = 0;
  async function more() {
    if (end === buf.length) throw new Error("Verification response too large");
    const n = await conn.read(buf.subarray(end));
    if (!n) return false;
    end += n;
    return true;
  }
  async function line() {
    const start = pos;
    while (true) {
      while (pos + 1 < end) {
        if (buf[pos++] === 13 && buf[pos] === 10) {
          const value = new TextDecoder().decode(buf.subarray(start, pos - 1));
          pos++;
          return value;
        }
      }
      if (!await more()) throw new Error("Incomplete verification response");
    }
  }
  async function take(n: number) {
    if (!Number.isSafeInteger(n) || n < 0 || n > buf.length - pos) throw new Error("Invalid size");
    while (end < pos + n) if (!await more()) throw new Error("Truncated verification response");
    pos += n;
    return buf.subarray(pos - n, pos);
  }
  const status = parseStatusLine(await line());
  if (status === null || status < 200 || status >= 300) return null;
  let length: number | undefined, chunked = false;
  for (let h = await line(); h; h = await line()) {
    const i = h.indexOf(":");
    if (i < 1) return null;
    const name = h.slice(0, i).toLowerCase(), value = h.slice(i + 1).trim();
    if (name === "content-length") {
      if (length !== undefined || !/^\d+$/.test(value)) return null;
      length = Number(value);
    }
    if (name === "transfer-encoding") {
      if (chunked || value.toLowerCase() !== "chunked") return null;
      chunked = true;
    }
  }
  let body: Uint8Array;
  if (chunked) {
    if (length !== undefined) return null;
    const decoded = new Uint8Array(buf.length);
    let used = 0;
    while (true) {
      const size = (await line()).split(";", 1)[0];
      if (!/^[0-9a-f]+$/i.test(size)) return null;
      const n = parseInt(size, 16);
      if (!n) {
        while ((await line()) !== "") { /* skip trailers */ }
        break;
      }
      decoded.set(await take(n), used);
      used += n;
      if (await line() !== "") return null;
    }
    body = decoded.subarray(0, used);
  } else if (length !== undefined) {
    body = await take(length);
  } else {
    while (await more()) { /* close-delimited */ }
    body = buf.subarray(pos, end);
  }
  const result = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  return matches(challenge, result?.challenge) ? status : null;
}

export function eventTransport(options: PinnedTransportOptions = {}) {
  const transport = createPinnedTransport(options);
  async function post(url: string, secret: string, subscriptionId: string, id: unknown,
    payload: Record<string, unknown>, previousSecret?: string, challenge?: string): Promise<number> {
    if (!validSecret(secret) || (previousSecret !== undefined && !validSecret(previousSecret)) ||
      typeof id !== "string" || !/^[\x21-\x7e]{1,256}$/.test(id) ||
      !/^[\x21-\x7e]{1,256}$/.test(subscriptionId) || url.includes("#")) return 400;
    const body = JSON.stringify(payload);
    if (bytes.encode(body).length > 256 * 1024) return 413;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const input = bytes.encode(id + "." + timestamp + "." + body);
    const signatures = [await sign(secret, input)];
    if (previousSecret && previousSecret !== secret) signatures.push(await sign(previousSecret, input));
    const result = await transport.post({
      url, body,
      headers: {
        "webhook-id": id,
        "webhook-timestamp": timestamp,
        "webhook-signature": signatures.join(" "),
        "X-MCP-Subscription-Id": subscriptionId,
      },
      readResponse: challenge ? conn => verifyEcho(conn, challenge) : undefined,
    });
    return result.kind === "response" ? result.status : 0;
  }

  return {
    async verifyCallback(url: string, secret: string, subscriptionId: string): Promise<boolean> {
      const challenge = base64(crypto.getRandomValues(new Uint8Array(32)));
      const status = await post(url, secret, subscriptionId, "msg_" + crypto.randomUUID(),
        { type: "verification", challenge }, undefined, challenge);
      return status >= 200 && status < 300;
    },
    sendEvent(url: string, secret: string, subscriptionId: string, event: Record<string, unknown>, previousSecret?: string) {
      return post(url, secret, subscriptionId, event.eventId, event, previousSecret);
    },
  };
}

export const { verifyCallback, sendEvent } = eventTransport();
