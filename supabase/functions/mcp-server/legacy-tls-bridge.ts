/**
 * Legacy TLS bridge: IMAP and SMTP for the few mail hosts whose TLS this
 * runtime cannot speak.
 *
 * Deno's TLS stack (rustls) only implements AEAD cipher suites (AES-GCM and
 * ChaCha20-Poly1305). IONOS's US Hosted Exchange 2019 cluster offers TLS 1.2
 * with CBC suites only (ECDHE-RSA-AES256-SHA384 and friends), on IMAP 993 and
 * on SMTP 587 after STARTTLS. The handshake
 * fails before a byte of IMAP is read, and Deno reports it as
 * `UnexpectedEof: unexpected end of file`. Deno's `node:tls` is rustls too.
 * Node on Vercel uses OpenSSL and connects fine, which is why the web app's
 * connect check passed for a mailbox whose every read then failed
 * (2026-11-30). The EU and UK clusters mix both kinds of backend behind each
 * address, so there the direct handshake fails about half the time.
 *
 * The fix runs the TLS session in the web app instead: the edge function opens
 * a WebSocket to `/api/internal/legacy-tls` (apps/web), which dials the mail
 * host with Node's TLS and pipes the plaintext protocol over the socket. The
 * WebSocket itself is wss to our own origin, so nothing leaves our two
 * runtimes unencrypted. STARTTLS is a text control frame: the bridge upgrades
 * its upstream socket and answers `tls-ok`.
 *
 * Scope, on purpose:
 *   - Only the hosts in {@link LEGACY_TLS_HOSTS}, each verified by hand. The bridge route refuses every other host as well (its own copy of
 *     the list, pinned to this one by a parity test in apps/web).
 *   - The normal direct connection is always tried first. The bridge is used
 *     only after that handshake failed in the way rustls fails on these hosts
 *     ({@link isLegacyTlsHandshakeFailure}), before any credential was sent.
 *
 * Auth: a short-lived HMAC over the exact target, keyed with DISPATCH_SECRET
 * (already shared by the edge functions and the web app). The token names the
 * host, port and mode, so a leaked URL opens nothing else and expires in a
 * minute.
 */

import { resolveAppUrl } from "./app-env.ts";

/**
 * Hosts verified to offer only suites rustls lacks on some or all of their
 * backends (CBC suites, 2026-11-30, unless noted). Lowercase, exact names, no suffix matching.
 */
export const LEGACY_TLS_HOSTS: readonly string[] = [
  "exchange.ionos.com",
  "exchange.ionos.us",
  "exchange2019.ionos.com",
  "exchange.1and1.com",
  "exchange.1and1.us",
  "smtp.exchange.ionos.com",
  "smtp.exchange.ionos.us",
  "smtp.exchange2019.ionos.com",
  "smtp.exchange.1and1.com",
  // EU and UK clusters: some backends behind each address offer only CBC, so
  // the direct handshake fails roughly half the time (measured 2026-11-30).
  "exchange.ionos.eu",
  "exchange.ionos.de",
  "exchange.ionos.co.uk",
  "exchange.ionos.fr",
  "smtp.exchange.ionos.eu",
  // China Mobile. IMAP 993 takes RSA key exchange only (TLS 1.2
  // AES256-GCM-SHA384), which rustls does not implement; it answers our hello
  // with a handshake_failure alert (probed 2026-12-26). smtp.139.com is fine.
  "imap.139.com",
];

export type LegacyTlsProtocol = "imap" | "smtp";
export type LegacyTlsMode = "tls" | "starttls";

export interface LegacyTlsTarget {
  host: string;
  port: number;
  protocol: LegacyTlsProtocol;
  mode: LegacyTlsMode;
}

const OPEN_TIMEOUT_MS = 20_000;
const STARTTLS_TIMEOUT_MS = 20_000;
/** Below the bridge's 1 MiB maxPayload with room to spare. */
const MAX_FRAME_BYTES = 256 * 1024;
const TOKEN_TTL_SECONDS = 60;

function normaliseHost(host: string): string {
  let h = host.trim().toLowerCase();
  while (h.endsWith(".") && h.length > 1) h = h.slice(0, -1);
  return h;
}

// Spectrum negotiated TLS_RSA_WITH_AES_256_CBC_SHA256 on IMAP 993.
// Keep this exception separate from hosts verified for both protocols.
export function charterImapTarget(target: LegacyTlsTarget): boolean {
  const host = normaliseHost(target.host);
  return (host === "mobile.charter.net" || host === "mail.twc.com") &&
    target.protocol === "imap" && target.port === 993 && target.mode === "tls";
}

export function charterHandshakeFailed(host: string, port: number, err: unknown): boolean {
  return charterImapTarget({ host, port, protocol: "imap", mode: "tls" }) &&
    err instanceof Error && (isLegacyTlsHandshakeFailure(err) || /connection reset|ECONNRESET/i.test(err.message));
}

/** Is this host listed for both protocols? */
export function legacyTlsHost(host: string): boolean {
  return LEGACY_TLS_HOSTS.includes(normaliseHost(host));
}

/**
 * Did the direct attempt fail the way rustls fails against a CBC-only server?
 * Only a TLS-level failure qualifies: a refused login, a timeout or a
 * connection-limit answer is never retried through the bridge.
 */
export function isLegacyTlsHandshakeFailure(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "UnexpectedEof") return true;
  return /unexpected end of file|peer closed connection without sending TLS close_notify|HandshakeFailure|handshake failure|NoCipherSuitesInCommon|PeerIncompatible/i
    .test(err.message);
}

/** Thrown when the bridge itself cannot carry the session. */
export class LegacyTlsBridgeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacyTlsBridgeError";
  }
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The string both sides sign. Mirrored in apps/web/src/lib/email/legacy-tls-bridge.ts. */
export function legacyTlsSigningInput(t: LegacyTlsTarget, exp: number): string {
  return ["legacy-tls-v1", normaliseHost(t.host), String(t.port), t.protocol, t.mode, String(exp)].join("\n");
}

export async function signLegacyTlsTarget(t: LegacyTlsTarget, exp: number, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(legacyTlsSigningInput(t, exp))));
}

export async function legacyTlsBridgeUrl(
  t: LegacyTlsTarget,
  env: { secret: string | undefined; appUrl: string },
  nowMs = Date.now(),
): Promise<string> {
  if (!env.secret) throw new LegacyTlsBridgeError("legacy TLS bridge is not configured (DISPATCH_SECRET unset)");
  const exp = Math.floor(nowMs / 1000) + TOKEN_TTL_SECONDS;
  const sig = await signLegacyTlsTarget(t, exp, env.secret);
  const url = new URL("/api/internal/legacy-tls", env.appUrl);
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  url.searchParams.set("host", normaliseHost(t.host));
  url.searchParams.set("port", String(t.port));
  url.searchParams.set("protocol", t.protocol);
  url.searchParams.set("mode", t.mode);
  url.searchParams.set("exp", String(exp));
  url.searchParams.set("sig", sig);
  return url.toString();
}

function defaultEnv(): { secret: string | undefined; appUrl: string } {
  return {
    secret: Deno.env.get("DISPATCH_SECRET"),
    appUrl: resolveAppUrl({ APP_ENV: Deno.env.get("APP_ENV"), APP_URL: Deno.env.get("APP_URL") }),
  };
}

/**
 * A plaintext byte stream to the mail host, carried by the bridge. Implements
 * the read/write/close part of Deno.Conn that the IMAP and SMTP clients use,
 * plus {@link startTls} for the STARTTLS step.
 */
export class LegacyTlsConn {
  private chunks: Uint8Array[] = [];
  private wake: (() => void) | null = null;
  private controlWaiter: ((msg: string | null) => void) | null = null;
  private closed = false;
  private upgraded = false;

  private constructor(private readonly ws: WebSocket, readonly target: LegacyTlsTarget) {
    ws.binaryType = "arraybuffer";
    ws.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data === "string") {
        const waiter = this.controlWaiter;
        this.controlWaiter = null;
        waiter?.(ev.data);
        return;
      }
      this.chunks.push(new Uint8Array(ev.data as ArrayBuffer));
      this.notify();
    };
    const end = () => {
      this.closed = true;
      const waiter = this.controlWaiter;
      this.controlWaiter = null;
      waiter?.(null);
      this.notify();
    };
    ws.onclose = end;
    ws.onerror = end;
  }

  private notify(): void {
    const w = this.wake;
    this.wake = null;
    w?.();
  }

  /** Open the bridge and wait for it to reach the mail host. */
  static async open(
    target: LegacyTlsTarget,
    env: { secret: string | undefined; appUrl: string } = defaultEnv(),
    timeoutMs = OPEN_TIMEOUT_MS,
    makeSocket: (url: string) => WebSocket = (url) => new WebSocket(url),
  ): Promise<LegacyTlsConn> {
    if (!legacyTlsHost(target.host) && !charterImapTarget(target)) {
      throw new LegacyTlsBridgeError(`legacy TLS bridge refused: ${target.host} is not on the list`);
    }
    const url = await legacyTlsBridgeUrl(target, env);
    const ws = makeSocket(url);
    const conn = new LegacyTlsConn(ws, target);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const first = await Promise.race([
        new Promise<string | null>((resolve) => {
          conn.controlWaiter = resolve;
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new LegacyTlsBridgeError(`legacy TLS bridge to ${target.host}:${target.port} timed out`)),
            timeoutMs,
          );
        }),
      ]);
      if (first !== "open") {
        throw new LegacyTlsBridgeError(
          `legacy TLS bridge to ${target.host}:${target.port} failed: ${first ?? "closed before opening"}`,
        );
      }
      return conn;
    } catch (err) {
      conn.close();
      throw err;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async read(p: Uint8Array): Promise<number | null> {
    while (this.chunks.length === 0) {
      if (this.closed) return null;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
    const head = this.chunks[0];
    const n = Math.min(p.length, head.length);
    p.set(head.subarray(0, n));
    if (n === head.length) this.chunks.shift();
    else this.chunks[0] = head.subarray(n);
    return n;
  }

  write(p: Uint8Array): Promise<number> {
    if (this.closed) return Promise.reject(new LegacyTlsBridgeError("legacy TLS bridge closed"));
    for (let off = 0; off < p.length; off += MAX_FRAME_BYTES) {
      this.ws.send(p.slice(off, Math.min(p.length, off + MAX_FRAME_BYTES)));
    }
    return Promise.resolve(p.length);
  }

  /** STARTTLS on the bridge's upstream socket; the stream stays plaintext here. */
  async startTls(): Promise<void> {
    if (this.target.mode !== "starttls" || this.upgraded) {
      throw new LegacyTlsBridgeError("legacy TLS bridge: STARTTLS not expected here");
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const answer = await Promise.race([
        new Promise<string | null>((resolve) => {
          this.controlWaiter = resolve;
          this.ws.send("starttls");
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new LegacyTlsBridgeError("legacy TLS bridge: STARTTLS timed out")), STARTTLS_TIMEOUT_MS);
        }),
      ]);
      if (answer !== "tls-ok") {
        throw new LegacyTlsBridgeError(`legacy TLS bridge: STARTTLS failed: ${answer ?? "closed"}`);
      }
      this.upgraded = true;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws.close(1000);
    } catch { /* already closing */ }
    this.notify();
  }
}

/**
 * Upgrade a connection after the protocol's STARTTLS command: the bridge does
 * it on its side, everything else goes through Deno.startTls as before.
 */
export async function upgradeAfterStartTls(conn: Deno.Conn, hostname: string): Promise<Deno.Conn> {
  if ((conn as unknown) instanceof LegacyTlsConn) {
    await (conn as unknown as LegacyTlsConn).startTls();
    return conn;
  }
  return await Deno.startTls(conn as Deno.TcpConn, { hostname });
}

/** The bridge connection, typed as the Deno.Conn the clients hold. */
export async function openLegacyTlsConn(target: LegacyTlsTarget): Promise<Deno.Conn> {
  const conn = await LegacyTlsConn.open(target);
  console.log("[mcp-server] legacy_tls: bridge open", {
    host: target.host,
    port: target.port,
    protocol: target.protocol,
    mode: target.mode,
  });
  return conn as unknown as Deno.Conn;
}
