import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { isValidRedirectUri } from '@/lib/oauth/redirect-uri';
import { describeClientIdentity, vendorForWebRedirect } from '@/lib/oauth/client-identity';
import { verifiedCallback } from '@/lib/oauth/verified-callbacks';
import { checkRateLimit } from '@/lib/rate-limit';
import type { Json } from '@/types/database.types';

/**
 * POST /api/oauth/register
 *
 * RFC 7591 Dynamic Client Registration. Allows OAuth clients to register
 * themselves without a pre-issued client_id. Dynamically registered clients
 * are allowed the full grantable scope set; the user remains in control —
 * nothing is granted until they explicitly select scopes and approve on the
 * /authorize consent screen, and they can revoke at any time.
 *
 * Security controls:
 * - IP rate limiting: see registrationLimit below
 * - SSRF: all redirect_uris validated via isValidRedirectUri, which also
 *   refuses javascript:, data:, vbscript:, file:, blob:, about: and similar
 * - Self-asserted identity: client_name and client_uri are stored as given but
 *   are NOT trusted. The consent screen shows the redirect_uri host as the
 *   party receiving access and labels the name as self-reported unless the
 *   host belongs to a known vendor (lib/oauth/client-identity.ts). A name
 *   that imitates a known vendor (Claude, ChatGPT, Cursor, MCPEmails, ...)
 *   while redirecting elsewhere is warned about on that screen and flagged in
 *   the audit log below. It is deliberately not refused here: a vendor host
 *   missing from the list must degrade to a warning, not a broken connector.
 * - User consent gate: every scope is opt-in/confirmable on the consent screen
 * - Audit log: every registration recorded with IP + submitted metadata
 * - deactivated_at: malicious clients can be deactivated without losing audit trail
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// The scope set a dynamically-registered client is permitted to request. This
// is the full grantable set (kept in sync with VALID_SCOPES in the api-keys and
// oauth/authorize routes). It is the CEILING of what the client may ask for —
// the user still chooses which of these to actually grant on the consent screen.
// search:email is vestigial (read:email covers search) but kept for parity.
// `openid` and `email` are included so a dynamically-registered client may ASK
// for the identity claims (/api/oauth/userinfo). They authorize no tool, are
// never offered as a consent checkbox, and are granted only when the client
// requests them — see IDENTITY_SCOPES in lib/oauth/metadata.ts.
const DYNAMIC_SCOPES = [
  'read:email',
  'search:email',
  'send:email',
  'manage:folders',
  'delete:email',
  'manage:drafts',
  'manage:contacts',
  'schedule:email',
  'manage:automations',
  'openid',
  'email',
];

/**
 * How many registrations one address may make in an hour.
 *
 * An assistant that runs on its own servers (Muse, Grok, Kimi, Composio, ...)
 * registers a client for each of its users from the same few addresses, so the
 * ordinary limit is shared by everyone who connects through it. At 10 an hour
 * one such platform sat exactly on the limit for most of a day (2026-12-14) and
 * two assistants had come to 8. Registrations whose every redirect goes to a
 * callback we know belongs to a vendor get their own, higher count. What makes
 * that safe is where the code goes, never the name the client gives itself:
 * registering a vendor's callback only ever sends codes to that vendor.
 *
 * Apps on people's own computers register from the reader's address, which an
 * office or a mobile network shares. Hence 30 there, not 10.
 */
const HOUR_MS = 3_600_000;
const PER_ADDRESS = 30;
const PER_VENDOR_ADDRESS = 300;

function registrationLimit(ip: string, redirectUris: readonly string[]): { key: string; max: number } {
  const known =
    redirectUris.length > 0 &&
    redirectUris.every(
      (uri) => uri.startsWith('https://') && (vendorForWebRedirect(uri) !== null || verifiedCallback(uri) !== null),
    );
  return known
    ? { key: `oauth:register:vendor:${ip}`, max: PER_VENDOR_ADDRESS }
    : { key: `oauth:register:${ip}`, max: PER_ADDRESS };
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest): Promise<Response> {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { error: 'invalid_client_metadata', error_description: 'Request body must be valid JSON.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return Response.json(
      { error: 'invalid_client_metadata', error_description: 'Request body must be a JSON object.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const raw = body as Record<string, unknown>;

  // client_name: optional, truncated to 80 chars
  const clientName =
    typeof raw['client_name'] === 'string' && raw['client_name'].trim()
      ? raw['client_name'].trim().slice(0, 80)
      : 'Dynamic Client';

  // redirect_uris: required non-empty array of strings
  const redirectUris = Array.isArray(raw['redirect_uris'])
    ? (raw['redirect_uris'] as unknown[]).filter((u): u is string => typeof u === 'string')
    : [];

  if (redirectUris.length === 0) {
    return Response.json(
      {
        error: 'invalid_client_metadata',
        error_description: 'redirect_uris is required and must be a non-empty array of strings.',
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  // Before the DNS lookups and the write below, after the free checks above.
  const limit = registrationLimit(ip, redirectUris);
  if (await checkRateLimit(limit.key, limit.max, HOUR_MS)) {
    console.warn('oauth_register_rate_limited', { limit: limit.max, client_name: clientName });
    return Response.json(
      {
        error: 'rate_limit_exceeded',
        error_description: 'Too many registration requests from this IP. Try again in 1 hour.',
      },
      { status: 429, headers: { ...CORS_HEADERS, 'Retry-After': '3600' } }
    );
  }

  // SSRF: validate every redirect URI before storing
  for (const uri of redirectUris) {
    const safe = await isValidRedirectUri(uri);
    if (!safe) {
      return Response.json(
        {
          error: 'invalid_redirect_uri',
          error_description: `Redirect URI is not allowed. Use HTTPS, a loopback http URI or a native-app scheme; private IP ranges and javascript:, data:, file: and similar schemes are blocked.`,
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }
  }

  const clientUri =
    typeof raw['client_uri'] === 'string' ? raw['client_uri'].trim().slice(0, 255) : null;

  // Generate a unique dynamic client_id: dyn_ + 24 hex chars (96 bits of entropy)
  const clientId = `dyn_${crypto.randomBytes(12).toString('hex')}`;

  const service = createServiceRoleClient();

  const { error: insertErr } = await service.from('oauth_clients').insert({
    client_id:      clientId,
    client_name:    clientName,
    client_byline:  clientUri ?? '',
    redirect_uris:  redirectUris,
    scopes_allowed: DYNAMIC_SCOPES,
    is_first_party: false,
  });

  if (insertErr) {
    console.error('oauth_register_insert_error', insertErr.message);
    return Response.json(
      { error: 'server_error', error_description: 'Failed to register client. Try again.' },
      { status: 500, headers: CORS_HEADERS }
    );
  }

  // Which known vendor the name imitates while a redirect goes to a web host
  // that vendor does not own, if any. Recorded so impersonation attempts can
  // be found and deactivated; the consent screen warns about it on its own.
  const impersonates =
    redirectUris
      .map((uri) =>
        describeClientIdentity({ clientId, clientName, isCimd: false, redirectUri: uri }).impersonates,
      )
      .find((v): v is string => v !== null) ?? null;

  const logMeta: Json = {
    client_id:     clientId,
    client_name:   clientName,
    redirect_uris: redirectUris,
    ...(impersonates ? { name_imitates_vendor: impersonates } : {}),
  };
  // Awaited on purpose: a Supabase query is only sent once something awaits it.
  // This was `void service.from(...)` until 2026-12-26, so no registration was
  // ever recorded. A failed write must not fail the registration.
  const { error: logErr } = await service.from('auth_logs').insert({
    event_type: 'oauth_client_registered',
    metadata:   logMeta,
    ip_address: ip === 'unknown' ? null : ip,
    user_agent: req.headers.get('user-agent') ?? null,
  });
  if (logErr) console.error('oauth_register_log_error', logErr.message);

  return Response.json(
    {
      client_id:                  clientId,
      client_name:                clientName,
      redirect_uris:              redirectUris,
      grant_types:                ['authorization_code', 'refresh_token'],
      response_types:             ['code'],
      token_endpoint_auth_method: 'none',
      scope:                      DYNAMIC_SCOPES.join(' '),
      ...(clientUri ? { client_uri: clientUri } : {}),
    },
    { status: 201, headers: CORS_HEADERS }
  );
}
