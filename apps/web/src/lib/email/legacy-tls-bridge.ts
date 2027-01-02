/**
 * The web half of the legacy TLS bridge. The edge half, and the reason it
 * exists, is `supabase/functions/mcp-server/legacy-tls-bridge.ts`: Deno's TLS stack
 * has no CBC cipher suites, and IONOS's US Hosted Exchange offers nothing
 * else, so the edge function asks `/api/internal/legacy-tls` to hold the TLS
 * session with Node's OpenSSL and pipe the plaintext protocol over a WebSocket.
 *
 * This file holds the policy the route enforces before it dials anything:
 *   - the host must be on {@link LEGACY_TLS_HOSTS} (pinned to the edge copy by
 *     legacy-tls-bridge.test.ts), so the route is never a general TCP proxy;
 *   - the request must carry a fresh HMAC over the exact target, keyed with
 *     DISPATCH_SECRET, which only our edge functions hold.
 * The route then runs the normal mail host guard (SSRF policy, port allowlist)
 * and dials the address that guard approved.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Hosts verified to offer only suites rustls lacks on some or all of their
 * backends (CBC suites, 2026-11-30, unless noted). Lowercase, exact names, no suffix matching.
 */
export const LEGACY_TLS_HOSTS: readonly string[] = [
  'exchange.ionos.com',
  'exchange.ionos.us',
  'exchange2019.ionos.com',
  'exchange.1and1.com',
  'exchange.1and1.us',
  'smtp.exchange.ionos.com',
  'smtp.exchange.ionos.us',
  'smtp.exchange2019.ionos.com',
  'smtp.exchange.1and1.com',
  // EU and UK clusters: some backends behind each address offer only CBC, so
  // the direct handshake fails roughly half the time (measured 2026-11-30).
  'exchange.ionos.eu',
  'exchange.ionos.de',
  'exchange.ionos.co.uk',
  'exchange.ionos.fr',
  'smtp.exchange.ionos.eu',
  // China Mobile. IMAP 993 takes RSA key exchange only (TLS 1.2
  // AES256-GCM-SHA384), which rustls does not implement; it answers our hello
  // with a handshake_failure alert (probed 2026-12-26). smtp.139.com is fine.
  'imap.139.com',
];

export type LegacyTlsProtocol = 'imap' | 'smtp';
export type LegacyTlsMode = 'tls' | 'starttls';

export interface LegacyTlsTarget {
  host: string;
  port: number;
  protocol: LegacyTlsProtocol;
  mode: LegacyTlsMode;
}

/** Tokens live 60 seconds; allow a little clock skew past that. */
const MAX_TOKEN_AGE_SECONDS = 120;

/** The string both sides sign. Mirrors legacyTlsSigningInput in the edge file. */
export function legacyTlsSigningInput(t: LegacyTlsTarget, exp: number): string {
  return ['legacy-tls-v1', t.host, String(t.port), t.protocol, t.mode, String(exp)].join('\n');
}

export function signLegacyTlsTarget(t: LegacyTlsTarget, exp: number, secret: string): string {
  return createHmac('sha256', secret).update(legacyTlsSigningInput(t, exp)).digest('hex');
}

export type LegacyTlsVerdict =
  | { ok: true; target: LegacyTlsTarget }
  | { ok: false; status: 400 | 401 | 403 | 503; reason: string };

/** Check a bridge request's query string. Pure: the clock and secret are passed in. */
export function verifyLegacyTlsRequest(
  params: URLSearchParams,
  secret: string | undefined,
  nowMs: number
): LegacyTlsVerdict {
  if (!secret) return { ok: false, status: 503, reason: 'not_configured' };

  const host = (params.get('host') ?? '').trim().toLowerCase();
  const port = Number(params.get('port'));
  const protocol = params.get('protocol');
  const mode = params.get('mode');
  const exp = Number(params.get('exp'));
  const sig = params.get('sig') ?? '';

  if (protocol !== 'imap' && protocol !== 'smtp') return { ok: false, status: 400, reason: 'bad_protocol' };
  if (mode !== 'tls' && mode !== 'starttls') return { ok: false, status: 400, reason: 'bad_mode' };
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return { ok: false, status: 400, reason: 'bad_port' };
  if (!Number.isInteger(exp)) return { ok: false, status: 400, reason: 'bad_exp' };

  const target: LegacyTlsTarget = { host, port, protocol, mode };
  const expected = Buffer.from(signLegacyTlsTarget(target, exp, secret), 'utf8');
  const provided = Buffer.from(sig, 'utf8');
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return { ok: false, status: 401, reason: 'bad_signature' };
  }
  const nowSeconds = Math.floor(nowMs / 1000);
  if (exp < nowSeconds || exp > nowSeconds + MAX_TOKEN_AGE_SECONDS) {
    return { ok: false, status: 401, reason: 'expired' };
  }
  // Spectrum is verified only for implicit TLS on IMAP 993.
  const charterImap = (host === 'mobile.charter.net' || host === 'mail.twc.com') && protocol === 'imap' && port === 993 && mode === 'tls';
  if (!LEGACY_TLS_HOSTS.includes(host) && !charterImap) return { ok: false, status: 403, reason: 'host_not_listed' };
  return { ok: true, target };
}
