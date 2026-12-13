/**
 * smtp-relay.ts — optional non-AWS egress for SMTP submission.
 *
 * ── Why this exists ────────────────────────────────────────────────────────
 *
 * This function runs on Supabase Edge Functions, whose outbound traffic leaves
 * from EC2 us-east-1 addresses with `*.compute-1.amazonaws.com` reverse names.
 * Some mail hosts refuse submission from cloud ranges as a matter of policy,
 * not reputation: `smtp.domeneshop.no` answers RCPT TO with
 * `550 [ACR04] Amazon AWS IP <addr> may not use this server`, and Domeneshop's
 * own FAQ says the host is for personal mail clients and not for sending from
 * cloud services. No retry schedule fixes a policy. Only a different egress
 * address does.
 *
 * So for a NAMED, SHORT list of hosts we tunnel the submission through a relay
 * that lives outside AWS. Everything else keeps dialling directly, because the
 * relay is a single point of failure we do not want in the path of the ~200
 * inboxes that have never had a problem.
 *
 * ── What the relay is ──────────────────────────────────────────────────────
 *
 * A plain HTTP CONNECT proxy (stock squid or tinyproxy will do) on a non-AWS
 * host with a clean PTR. We open a tunnel to the real submission host and then
 * run the ordinary SMTP session inside it, so:
 *
 *   - TLS stays END TO END between this function and the mail host. The relay
 *     forwards ciphertext and never sees the mailbox password. That is the
 *     whole reason for CONNECT rather than an SMTP-speaking proxy.
 *   - The certificate is still checked against the real hostname, because the
 *     caller upgrades the tunnel with `Deno.startTls(conn, { hostname })`.
 *
 * The proxy hop itself is plain HTTP, which is a deliberate trade rather than
 * an oversight: `Deno.startTls` upgrades a TCP connection, so a TLS hop to the
 * relay would require TLS inside TLS, which the runtime cannot do, and paying
 * for it would mean giving the relay the cleartext SMTP session (and the
 * password) instead. What an on-path observer can therefore see is the proxy
 * credential and the name of the mail host, not the session. Keep the relay
 * credential rotatable and give the relay a destination allowlist; both are in
 * docs/smtp-relay.md.
 *
 * ── Failure is always allowed to fall back ─────────────────────────────────
 *
 * Every failure up to and including the TLS handshake through the tunnel is
 * reported as {@link RelayUnavailableError}, and the caller answers it by
 * dialling directly instead. That is safe without any further reasoning: all
 * of it happens before SMTP DATA, so nothing can have been transmitted twice.
 * A relay that is down, misconfigured, or removed can therefore only cost a
 * few seconds; it can never cost a message. Once a connect fails, the relay is
 * skipped entirely for {@link RELAY_SUSPEND_MS} so a dead relay is paid for
 * once rather than on every send.
 *
 * A rejection from the MAIL HOST (an ACR04, a bad password) is not a relay
 * failure and must not fall back: the tunnel did its job, and a direct retry
 * would only reach the address that is blocked in the first place.
 */

import {
  guardMailHostCached,
  isAllowedAddress,
  MailHostBlockedError,
  normalizeMailHost,
  parseIpv6,
  parseLooseIpv4,
} from "./host-guard.ts";
import { isLearnedRelayHost, type RelayProtocol, type RelayRoute } from "./relay-registry.ts";

/** The relay could not carry this connection. The caller should dial directly. */
export class RelayUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RelayUnavailableError";
  }
}

/**
 * The relay is up and answered, but its own policy will not carry this target
 * (tinyproxy's filter answers `403` for an IP literal, localhost or a port it
 * does not allow; docs/smtp-relay.md). Says nothing about the relay's health,
 * so it must not trip the breaker or count as `relay_down`: one inbox with an
 * odd host would otherwise switch the relay off for every host in the isolate.
 */
export class RelayTargetRefusedError extends RelayUnavailableError {
  constructor(message: string) {
    super(message);
    this.name = "RelayTargetRefusedError";
  }
}

/**
 * True when the relay answered CONNECT with tinyproxy's "500 Unable to connect":
 * the relay is up, but its own dial to the target failed (the target refused,
 * was unreachable or did not resolve). That is the target's state, not the
 * relay's, so it is a {@link RelayTargetRefusedError}. On 2026-12-06
 * imap.free.fr refused our relay this way, and each refusal suspended the relay
 * for a minute for every host in the isolate.
 */
export function relayCouldNotReachTarget(code: number, reason: string): boolean {
  return code === 500 && /unable to connect/i.test(reason);
}

/** True when a relay failure means the relay itself is unwell. See {@link RelayTargetRefusedError}. */
export function relayFailureIsRelayDown(err: unknown): boolean {
  return err instanceof RelayUnavailableError && !(err instanceof RelayTargetRefusedError);
}

/**
 * True when `host` is an IP address rather than a name. The relay's filter
 * refuses those (docs/smtp-relay.md), so a fallback for one could only fail.
 */
export function isIpLiteralHost(host: string): boolean {
  const target = normalizeMailHost(host).replace(/^\[|\]$/g, "");
  if (!target) return false;
  return parseLooseIpv4(target) !== null || (target.includes(":") && parseIpv6(target) !== null);
}

export interface RelayConfig {
  host: string;
  port: number;
  /** Ready-to-send `Proxy-Authorization` value, or null for an open relay. */
  authorization: string | null;
  /** Lower-case host suffixes whose submission goes through the relay. */
  hostSuffixes: string[];
  /** Host suffixes reached only through the relay, IMAP included. See above. */
  relayOnlyHostSuffixes: string[];
}

export interface RelayTarget {
  host: string;
  port: number;
}

/**
 * Hosts relayed when `SMTP_RELAY_HOSTS` is not set.
 *
 * Deliberately just the one host we have proof about. A relay in front of a
 * provider that does not need it adds a hop, a timeout budget and a second
 * thing to page about, and buys nothing.
 */
export const DEFAULT_RELAY_HOST_SUFFIXES = ["domeneshop.no", "orange.fr"];

/**
 * Hosts that are reached ONLY through the relay, for IMAP as well as SMTP,
 * when `MAIL_RELAY_ONLY_HOSTS` is not set.
 *
 * A different situation from Domeneshop, which refuses our SUBMISSIONS and is
 * happy to be read from anywhere. Orange refuses the sign-in itself from our
 * egress: measured 2026-10-12 with one customer login, the same credential got
 * `NO [ALERT] Authentication failed.` from AWS and was accepted through the
 * relay, on IMAP and on SMTP. Two consequences, and both are the reason this
 * list exists separately from the SMTP one:
 *
 *   - IMAP goes through the relay too. No other host needs that.
 *   - There is NO direct fallback. For every other relayed host a broken relay
 *     degrades to a direct dial, which costs nothing. Here the direct dial is
 *     the one thing known not to work, and what it produces is a refused login
 *     that reads as a bad password: it would tell the user to reconnect a
 *     mailbox that is fine, and count a failed sign-in against their account.
 *     A relay that cannot carry the connection is therefore an ordinary
 *     transient failure for these hosts, and the breaker does not skip them.
 */
export const DEFAULT_RELAY_ONLY_HOST_SUFFIXES = ["orange.fr"];

/** Squid's default. Explicit ports in `SMTP_RELAY_URL` win. */
const DEFAULT_RELAY_PORT = 3128;

/**
 * Budget for the whole relay handshake: TCP connect plus CONNECT round trip.
 *
 * Short on purpose. This is time spent BEFORE the direct attempt that will
 * still be made if it fails, so it is pure added latency on the unhappy path,
 * and it is inside a tool call with roughly 25 seconds end to end. Five
 * seconds is many times a healthy proxy round trip and still leaves the direct
 * connect its full 20-second window.
 */
export const RELAY_HANDSHAKE_TIMEOUT_MS = 5_000;

/**
 * How long a failed relay is skipped for.
 *
 * Without this, an outage of the relay would add its timeout to every single
 * send for as long as the isolate lives. One minute is long enough that a warm
 * isolate stops paying, short enough that a relay coming back is picked up
 * without a deploy. Per-isolate state, so a fleet-wide recovery costs at most
 * one probe per isolate.
 */
export const RELAY_SUSPEND_MS = 60_000;

/** Cap on the CONNECT response head we are willing to buffer. */
const MAX_CONNECT_HEAD_BYTES = 2_048;

/**
 * True when `host` is the relayed host or a subdomain of it.
 *
 * Matched on label boundaries, never as a bare substring: `notdomeneshop.no`
 * is a different registration from `domeneshop.no` and an attacker who could
 * point an inbox at it must not be able to borrow our relay by naming it.
 */
export function shouldRelayHost(host: string, suffixes: readonly string[]): boolean {
  const target = normalizeMailHost(host);
  if (!target) return false;
  return suffixes.some((suffix) => target === suffix || target.endsWith(`.${suffix}`));
}

/**
 * Read the relay settings out of the environment.
 *
 * Returns null (relaying off, everything dials directly) when
 * `SMTP_RELAY_URL` is unset, unparseable, not `http:`, or when the host list is
 * empty. A bad value must never break sending, so every rejection is logged and
 * degrades to the behaviour we had before this file existed.
 */
export function parseRelayConfig(env: {
  SMTP_RELAY_URL?: string | null;
  SMTP_RELAY_HOSTS?: string | null;
  MAIL_RELAY_ONLY_HOSTS?: string | null;
}): RelayConfig | null {
  const raw = (env.SMTP_RELAY_URL ?? "").trim();
  if (!raw) return null;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    console.error("[mcp-server] smtp_relay: SMTP_RELAY_URL is not a URL, relaying disabled");
    return null;
  }

  // See the header: the hop to the relay is plain HTTP because the runtime
  // cannot start TLS inside TLS, and the session inside the tunnel is already
  // encrypted end to end.
  if (url.protocol !== "http:") {
    console.error(
      `[mcp-server] smtp_relay: SMTP_RELAY_URL must be http:// (got ${url.protocol}), relaying disabled`,
    );
    return null;
  }

  const host = normalizeMailHost(url.hostname);
  if (!host) {
    console.error("[mcp-server] smtp_relay: SMTP_RELAY_URL has no host, relaying disabled");
    return null;
  }

  const port = url.port ? Number(url.port) : DEFAULT_RELAY_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("[mcp-server] smtp_relay: SMTP_RELAY_URL has an invalid port, relaying disabled");
    return null;
  }

  const hostSuffixes = parseHostSuffixes(env.SMTP_RELAY_HOSTS);
  if (hostSuffixes.length === 0) {
    console.error("[mcp-server] smtp_relay: SMTP_RELAY_HOSTS is empty, relaying disabled");
    return null;
  }

  const relayOnlyHostSuffixes = parseHostSuffixes(
    env.MAIL_RELAY_ONLY_HOSTS,
    DEFAULT_RELAY_ONLY_HOST_SUFFIXES,
  );
  // A relay-only host is relayed for SMTP by definition, whatever
  // SMTP_RELAY_HOSTS says: leaving it off that list would send its submissions
  // straight from the address the host refuses.
  for (const suffix of relayOnlyHostSuffixes) {
    if (!hostSuffixes.includes(suffix)) hostSuffixes.push(suffix);
  }

  return { host, port, authorization: basicAuthorization(url), hostSuffixes, relayOnlyHostSuffixes };
}

function parseHostSuffixes(
  raw: string | null | undefined,
  defaults: readonly string[] = DEFAULT_RELAY_HOST_SUFFIXES,
): string[] {
  if (raw === undefined || raw === null || raw.trim() === "") return [...defaults];
  return raw
    .split(",")
    .map((entry) => normalizeMailHost(entry.trim().replace(/^\.+/, "")))
    .filter((entry) => entry.length > 0);
}

/**
 * `Proxy-Authorization` for the credentials in the URL, or null when there are
 * none. Percent-decoded first: a generated password containing `@` or `:` can
 * only be written into a URL escaped, and would otherwise authenticate as a
 * different, wrong string.
 */
function basicAuthorization(url: URL): string | null {
  if (!url.username && !url.password) return null;
  const user = safeDecode(url.username);
  const password = safeDecode(url.password);
  return `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${password}`)))}`;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The CONNECT request head, terminated by the blank line that ends it. */
export function buildConnectRequest(target: RelayTarget, authorization: string | null): string {
  const authority = `${target.host}:${target.port}`;
  const lines = [
    `CONNECT ${authority} HTTP/1.1`,
    `Host: ${authority}`,
    "Proxy-Connection: keep-alive",
  ];
  if (authorization) lines.push(`Proxy-Authorization: ${authorization}`);
  return `${lines.join("\r\n")}\r\n\r\n`;
}

export interface ConnectStatus {
  code: number;
  reason: string;
}

/**
 * The status line of a CONNECT response, or null if this is not one.
 *
 * Only the code matters, since any 2xx means the tunnel is open, but the reason is
 * carried so the log says `407 Proxy Authentication Required` rather than
 * "relay failed", which is the difference between a five-minute fix and an
 * afternoon.
 */
export function parseConnectStatus(head: string): ConnectStatus | null {
  const statusLine = head.split(/\r?\n/, 1)[0] ?? "";
  const match = /^HTTP\/\d(?:\.\d)?\s+(\d{3})\s*(.*)$/.exec(statusLine.trim());
  if (!match) return null;
  return { code: Number(match[1]), reason: match[2].trim() };
}

export interface RelaySeams {
  connect?: (options: { hostname: string; port: number }) => Promise<Deno.TcpConn>;
  timeoutMs?: number;
}

/**
 * Open a tunnel to `target` through `relay` and hand back the raw socket.
 *
 * The returned connection is a plain TCP connection whose far end is the mail
 * host, which is exactly what the direct path returns, so the caller upgrades
 * and speaks SMTP over it without knowing which one it got.
 *
 * Every failure here is a {@link RelayUnavailableError}: none of them tells us
 * anything about the mail host, and all of them are answered by dialling it
 * directly.
 */
export async function connectThroughRelay(
  relay: RelayConfig,
  target: RelayTarget,
  seams: RelaySeams = {},
): Promise<Deno.TcpConn> {
  const connect = seams.connect ?? ((options) => Deno.connect(options));
  const budget = seams.timeoutMs ?? RELAY_HANDSHAKE_TIMEOUT_MS;
  const started = Date.now();
  const remaining = () => Math.max(1, budget - (Date.now() - started));

  const dial = connect({ hostname: relay.host, port: relay.port });
  let conn: Deno.TcpConn;
  try {
    conn = await withTimeout(dial, remaining(), "connect");
  } catch (err) {
    // A connect that lands after the timeout rejected still owns a socket.
    dial.then(closeQuietly).catch(() => {});
    throw new RelayUnavailableError(`relay ${relay.host}:${relay.port} unreachable: ${errorText(err)}`);
  }

  // The relay is operator configuration rather than user data, so this is not
  // the SSRF check that guardMailHost performs on the mail host; it is the same
  // cheap backstop connectGuardedTcp keeps, and it means a typo or a hijacked
  // DNS answer cannot turn the relay setting into a probe of the private
  // network the function sits in.
  const peer = (conn.remoteAddr as Deno.NetAddr).hostname;
  if (!isAllowedAddress(peer)) {
    closeQuietly(conn);
    throw new RelayUnavailableError(`relay ${relay.host} resolved to a non-public address`);
  }

  try {
    await withTimeout(writeAll(conn, buildConnectRequest(target, relay.authorization)), remaining(), "request");
    const head = await withTimeout(readConnectHead(conn), remaining(), "response");
    const status = parseConnectStatus(head);
    if (status === null) {
      throw new RelayUnavailableError(`relay ${relay.host} did not answer CONNECT with an HTTP status line`);
    }
    if (status.code === 403) {
      throw new RelayTargetRefusedError(
        `relay ${relay.host} will not carry ${target.host}:${target.port}: ${status.code} ${status.reason}`,
      );
    }
    if (relayCouldNotReachTarget(status.code, status.reason)) {
      throw new RelayTargetRefusedError(
        `relay ${relay.host} could not reach ${target.host}:${target.port}: ${status.code} ${status.reason}`,
      );
    }
    if (status.code < 200 || status.code > 299) {
      throw new RelayUnavailableError(
        `relay ${relay.host} refused CONNECT ${target.host}:${target.port}: ${status.code} ${status.reason}`,
      );
    }
  } catch (err) {
    closeQuietly(conn);
    throw err instanceof RelayUnavailableError
      ? err
      : new RelayUnavailableError(`relay ${relay.host} handshake failed: ${errorText(err)}`);
  }

  return conn;
}

/**
 * Read exactly the response head, one byte at a time, stopping on the blank
 * line that ends it.
 *
 * Byte at a time is not timidity. The mail host's TLS ClientHello response (or
 * its SMTP greeting) can arrive in the same TCP segment as the proxy's
 * `200 Connection established`, and anything we over-read here is consumed
 * from a stream we then hand to `startTls`, which would fail the handshake with
 * an error naming neither the relay nor the cause.
 */
async function readConnectHead(conn: Deno.TcpConn): Promise<string> {
  const byte = new Uint8Array(1);
  let head = "";
  while (head.length < MAX_CONNECT_HEAD_BYTES) {
    const read = await conn.read(byte);
    if (read === null) throw new RelayUnavailableError("relay closed the connection during CONNECT");
    if (read === 0) continue;
    head += String.fromCharCode(byte[0]);
    if (head.endsWith("\r\n\r\n") || head.endsWith("\n\n")) return head;
  }
  throw new RelayUnavailableError("relay sent an oversized CONNECT response");
}

async function writeAll(conn: Deno.TcpConn, text: string): Promise<void> {
  let buffer = new TextEncoder().encode(text);
  while (buffer.length > 0) {
    const written = await conn.write(buffer);
    buffer = buffer.subarray(written);
  }
}

// ---------------------------------------------------------------------------
// Per-isolate state: the parsed config, and the breaker that skips a dead relay.
// ---------------------------------------------------------------------------

let cachedConfig: RelayConfig | null | undefined;
let suspendedUntil = 0;

function currentConfig(): RelayConfig | null {
  if (cachedConfig === undefined) {
    cachedConfig = parseRelayConfig({
      SMTP_RELAY_URL: Deno.env.get("SMTP_RELAY_URL"),
      SMTP_RELAY_HOSTS: Deno.env.get("SMTP_RELAY_HOSTS"),
      MAIL_RELAY_ONLY_HOSTS: Deno.env.get("MAIL_RELAY_ONLY_HOSTS"),
    });
    if (cachedConfig) {
      console.log("[mcp-server] smtp_relay: enabled", {
        relay: `${cachedConfig.host}:${cachedConfig.port}`,
        hosts: cachedConfig.hostSuffixes.join(","),
        relay_only: cachedConfig.relayOnlyHostSuffixes.join(","),
        authenticated: cachedConfig.authorization !== null,
      });
    }
  }
  return cachedConfig;
}

/** True while the relay is being skipped after a failure. */
export function relaySuspended(now: number = Date.now()): boolean {
  return now < suspendedUntil;
}

export function noteRelayFailure(now: number = Date.now()): void {
  suspendedUntil = now + RELAY_SUSPEND_MS;
}

export function noteRelaySuccess(): void {
  suspendedUntil = 0;
}

/** Test-only: forget the parsed config and the breaker. */
export function resetRelayStateForTests(): void {
  cachedConfig = undefined;
  suspendedUntil = 0;
}

/**
 * The relay to use for this SMTP host, or null to dial it directly.
 *
 * Null covers every ordinary case: relaying not configured, this host neither
 * on the list nor learned (relay-registry.ts), or the relay currently
 * suspended after a failure.
 */
export function relayFor(host: string, now: number = Date.now()): RelayConfig | null {
  const config = currentConfig();
  if (!config) return null;
  if (relayRouteFor(host, "smtp") === null) return null;
  // The breaker exists so a dead relay is skipped in favour of the direct dial.
  // A relay-only host has no direct dial to fall back to, so it is never
  // skipped: the relay is tried every time.
  if (relaySuspended(now) && !shouldRelayHost(host, config.relayOnlyHostSuffixes)) return null;
  return config;
}

/**
 * Why `host` is relayed for `protocol`, or null when it is not.
 *
 * "listed" is the hand-kept list (SMTP_RELAY_HOSTS for submission, the
 * relay-only list for both); "learned" is a host the relay registry learned
 * after a direct attempt failed and a relayed one worked. Ignores the breaker:
 * this answers what the host needs, not whether the relay is up right now.
 */
export function relayRouteFor(host: string, protocol: RelayProtocol): Exclude<RelayRoute, "fallback"> | null {
  const config = currentConfig();
  if (!config) return null;
  const listed = protocol === "smtp" ? config.hostSuffixes : config.relayOnlyHostSuffixes;
  if (shouldRelayHost(host, listed)) return "listed";
  if (isLearnedRelayHost(host, protocol)) return "learned";
  return null;
}

/** True when a relay is configured at all. Nothing relay-related runs without one. */
export function relayConfigured(): boolean {
  return currentConfig() !== null;
}

/**
 * The relay for a one-off retry of a host that is on no list, or null when
 * there is nothing to retry through: relaying not configured, or the relay
 * suspended after it failed a moment ago.
 */
export function relayForFallback(now: number = Date.now()): RelayConfig | null {
  const config = currentConfig();
  if (!config || relaySuspended(now)) return null;
  return config;
}

/**
 * Parse `MAIL_RELAY_LOGINS`: comma- or whitespace-separated SASL logins
 * (normally email addresses), lower-cased.
 */
export function parseRelayLogins(raw: string | null | undefined): Set<string> {
  return new Set(
    String(raw ?? "").split(/[\s,]+/).map((login) => login.trim().toLowerCase()).filter((login) => login.length > 0),
  );
}

/**
 * True when this one mailbox login is always carried by the relay, for IMAP
 * and SMTP, whatever its host.
 *
 * For a mailbox whose provider refuses a correct password from our address
 * but not from the relay's, without wording that says so (a GMX mailbox
 * accepted from the web app and refused from the edge, 2026-11-09). Its host
 * cannot be listed: every other mailbox there works directly and would only
 * get slower. The list is the `MAIL_RELAY_LOGINS` secret, never this repo,
 * because it holds customer addresses. Read on every call so a change to the
 * secret needs no deploy; the lookup is a string split.
 *
 * Only a preference: if the relay is down the login is dialled directly.
 */
export function relayLoginListed(login: string | null | undefined): boolean {
  if (!login || !currentConfig()) return false;
  return parseRelayLogins(Deno.env.get("MAIL_RELAY_LOGINS")).has(login.trim().toLowerCase());
}

/**
 * True when this one mailbox login must never touch the relay or a guessed
 * transport: every IMAP and SMTP connection is dialled directly from our own
 * egress, on exactly the host, port and TLS mode stored for the inbox.
 *
 * For a customer who asks that a provider's login throttle stops the attempt
 * rather than being retried from another address (an Online.no prospect,
 * 2026-12-07). Overrides every relay route: host lists, learned hosts,
 * `MAIL_RELAY_LOGINS` and the one-off fallback retry. The list is the
 * `MAIL_DIRECT_ONLY_LOGINS` secret (same format as `MAIL_RELAY_LOGINS`), never
 * this repo, because it holds customer addresses; the web app reads the same
 * secret for the connect form. Read on every call so a change needs no deploy.
 */
export function directOnlyLogin(login: string | null | undefined): boolean {
  if (!login) return false;
  return parseRelayLogins(Deno.env.get("MAIL_DIRECT_ONLY_LOGINS")).has(login.trim().toLowerCase());
}

/**
 * The per-mailbox connection route, `inboxes.relay_mode` (MCPE-19). The
 * customer picks it on the inbox's settings or the connect form; the web app
 * reads the same column (apps/web/src/lib/email/relay-mode.ts).
 *
 *   - "auto": what every mailbox always had. Host lists, learned hosts,
 *     `MAIL_RELAY_LOGINS` and the one-off fallback retry decide.
 *   - "direct": exactly {@link directOnlyLogin} for this one mailbox: never the
 *     relay, never a guessed transport, never the legacy TLS bridge, and a
 *     refusal is final.
 *   - "relay": always through the relay, whatever the host, so the customer's
 *     mail host only ever sees the relay's one fixed address and can allowlist
 *     it. NO direct fallback when the relay is down: the host would refuse a
 *     cloud address anyway, and the customer asked for one address. No legacy
 *     TLS bridge either (it dials from the web app's cloud address).
 */
export type RelayMode = "auto" | "direct" | "relay";

/** Any stored or passed value as a {@link RelayMode}; unknown values are "auto". */
export function normalizeRelayMode(value: unknown): RelayMode {
  return value === "direct" || value === "relay" ? value : "auto";
}

/**
 * True when this connection must stay off the relay: the login is on
 * `MAIL_DIRECT_ONLY_LOGINS`, or the mailbox's own route is "direct". Every
 * place that consulted {@link directOnlyLogin} asks this instead, so the env
 * list and the per-mailbox setting can never disagree.
 */
export function directOnlyRoute(login: string | null | undefined, mode?: RelayMode | null): boolean {
  return mode === "direct" || directOnlyLogin(login);
}

/**
 * The relay this connection is pinned to (route "relay"), or null when it is
 * not pinned. Ignores the breaker on purpose: a pinned mailbox has no direct
 * dial to fall back to, so the relay is tried every time. Null when no relay
 * is configured (a self-hosted stack): there is no fixed address to pin to,
 * and the mailbox is dialled as before. A login on `MAIL_DIRECT_ONLY_LOGINS`
 * is never pinned: the operator's direct-only list wins.
 */
export function pinnedRelayFor(login: string | null | undefined, mode?: RelayMode | null): RelayConfig | null {
  if (mode !== "relay" || directOnlyLogin(login)) return null;
  return currentConfig();
}

/**
 * True when `host` may only be reached through the relay. Decides two things:
 * that IMAP is relayed at all, and that a relay failure is NOT answered with a
 * direct dial. False when no relay is configured, because then there is nothing
 * to be "only" about and the host is dialled as it always was.
 */
export function relayOnlyHost(host: string): boolean {
  const config = currentConfig();
  if (!config) return false;
  return shouldRelayHost(host, config.relayOnlyHostSuffixes);
}

/**
 * The relay for an IMAP host, or null to dial it directly.
 *
 * Relay-only hosts (see {@link DEFAULT_RELAY_ONLY_HOST_SUFFIXES}) and hosts the
 * registry learned need the relay for reading. Never suspended: a relay-only
 * host has nothing to fall back to, and for a learned host the caller does the
 * falling back itself.
 */
export function imapRelayFor(host: string): RelayConfig | null {
  const config = currentConfig();
  if (!config) return null;
  return relayRouteFor(host, "imap") === null ? null : config;
}

/**
 * Validate the mail host exactly as the direct path does, before handing its
 * name to the relay.
 *
 * The relay resolves the name itself, so the address pinning that
 * `connectGuardedTcp` performs cannot apply to this hop. The policy still does:
 * a host that the guard refuses is refused here too, with the same error, and
 * that refusal is NOT a relay failure: falling back to a direct dial would
 * only reach the same verdict.
 */
export async function guardRelayTarget(
  target: RelayTarget,
  protocol: "smtp" | "imap" = "smtp",
): Promise<void> {
  const verdict = await guardMailHostCached(target.host, { protocol, port: target.port });
  if (verdict.ok) return;
  throw new MailHostBlockedError(
    verdict.code,
    normalizeMailHost(target.host) || String(target.host),
    target.port,
    "smtp",
  );
}

function closeQuietly(conn: Deno.Conn): void {
  try {
    conn.close();
  } catch {
    // Nothing was spoken on it that anyone needs to hear about.
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function withTimeout<T>(promise: Promise<T>, ms: number, stage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RelayUnavailableError(`relay ${stage} timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
