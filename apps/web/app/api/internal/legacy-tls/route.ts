/**
 * GET /api/internal/legacy-tls (WebSocket)
 *
 * The legacy TLS bridge for the edge functions. Deno's TLS stack cannot speak
 * to mail servers that offer only CBC cipher suites (IONOS US Hosted
 * Exchange); Node's OpenSSL can. The edge function opens a WebSocket here,
 * this route dials the mail host, holds the TLS session, and pipes the
 * plaintext protocol over the socket. See src/lib/email/legacy-tls-bridge.ts for the
 * policy and supabase/functions/mcp-server/legacy-tls-bridge.ts for the client.
 *
 * Frames:
 *   binary, both ways   protocol bytes
 *   text, to the edge   "open" once the mail host is reached (after the
 *                       handshake on implicit TLS), "tls-ok" after STARTTLS,
 *                       "error:<code>" just before a close on failure
 *   text, from the edge "starttls" after the protocol's own STARTTLS reply
 *
 * The edge only comes here after its own direct handshake failed, and only
 * for a listed host. Certificate validation is Node's default, against the
 * host name, and TLS 1.2 is the floor.
 */

import { upgradeWebSocket } from '@vercel/functions';

import { guardMailHost } from '@/lib/email/host-guard';
import { verifyLegacyTlsRequest } from '@/lib/email/legacy-tls-bridge';
import { LEGACY_TLS_MAX_PAYLOAD_BYTES, pipeLegacyTls } from '@/lib/email/legacy-tls-bridge-socket';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  const verdict = verifyLegacyTlsRequest(new URL(request.url).searchParams, process.env.DISPATCH_SECRET, Date.now());
  if (!verdict.ok) {
    if (verdict.status === 503) console.error('[legacy-tls] DISPATCH_SECRET is not set; refusing every request.');
    return new Response(null, { status: verdict.status });
  }
  if ((request.headers.get('upgrade') ?? '').toLowerCase() !== 'websocket') {
    return new Response(null, { status: 426 });
  }
  const { target } = verdict;
  const guard = await guardMailHost(target.host, { protocol: target.protocol, port: target.port });
  if (!guard.ok) return new Response(null, { status: 403 });

  return upgradeWebSocket((ws) => pipeLegacyTls(ws, target, guard.address), {
    maxPayload: LEGACY_TLS_MAX_PAYLOAD_BYTES,
  });
}
