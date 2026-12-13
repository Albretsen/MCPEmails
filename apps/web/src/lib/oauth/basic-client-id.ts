// ---------------------------------------------------------------------------
// client_id from an HTTP Basic Authorization header (RFC 6749 §2.3.1).
//
// WHY. Gemini Enterprise's custom MCP connector is configured by an admin
// with a client ID and a client secret, and by default ("Use HTTP Basic
// Authentication", on) it sends them as `Authorization: Basic
// base64(client_id:client_secret)` with no client_id in the token request
// body. Our token endpoint read client_id from the body only, so that request
// failed with "client_id is required."
//
// For a PUBLIC client (token_endpoint_auth_method "none") PKCE S256 proves
// possession and the secret half of the header is ignored. Ignoring it grants
// nothing: a caller could just as well send the same client_id in the body
// with no header at all. For a CONFIDENTIAL client (client-secret.ts) the
// token endpoint checks the secret this parser returns.
//
// RFC 6749 §2.3.1: both halves are form-urlencoded before base64. A header
// naming a different client_id than the body is refused, so the two can never
// disagree about which client the grant is checked against.
// ---------------------------------------------------------------------------

export type BasicClientIdResult =
  | { kind: 'absent' }
  | { kind: 'ok'; clientId: string; clientSecret: string | null }
  | { kind: 'invalid'; description: string };

function formDecode(s: string): string | null {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return null;
  }
}

/** Parse the client_id out of an Authorization header, if it is Basic. */
export function basicClientId(header: string | null | undefined): BasicClientIdResult {
  if (!header) return { kind: 'absent' };
  const m = /^\s*basic\s+([A-Za-z0-9+/=_-]+)\s*$/i.exec(header);
  if (!m) {
    // A Bearer or other scheme on the token endpoint is not client auth; leave
    // it to the body, as before.
    return /^\s*basic\b/i.test(header)
      ? { kind: 'invalid', description: 'Malformed HTTP Basic credentials.' }
      : { kind: 'absent' };
  }
  let decoded: string;
  try {
    decoded = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return { kind: 'invalid', description: 'Malformed HTTP Basic credentials.' };
  }
  const colon = decoded.indexOf(':');
  const rawId = colon === -1 ? decoded : decoded.slice(0, colon);
  const clientId = formDecode(rawId)?.trim() ?? '';
  if (!clientId) return { kind: 'invalid', description: 'HTTP Basic credentials carry no client_id.' };
  const clientSecret = colon === -1 ? null : formDecode(decoded.slice(colon + 1));
  return { kind: 'ok', clientId, clientSecret: clientSecret || null };
}

/**
 * The client_id the token request is made for: the body's, the Basic header's,
 * or an error when both are present and differ.
 */
export function resolveTokenClientId(
  bodyClientId: string | undefined,
  authorization: string | null | undefined,
): { ok: true; clientId: string; basicSecret: string | null } | { ok: false; error: 'invalid_request' | 'invalid_client'; description: string } {
  const fromBody = bodyClientId?.trim() ?? '';
  const basic = basicClientId(authorization);
  if (basic.kind === 'invalid') return { ok: false, error: 'invalid_client', description: basic.description };
  if (basic.kind === 'ok') {
    if (fromBody && fromBody !== basic.clientId) {
      return { ok: false, error: 'invalid_request', description: 'client_id in the body does not match the Authorization header.' };
    }
    return { ok: true, clientId: basic.clientId, basicSecret: basic.clientSecret };
  }
  if (!fromBody) return { ok: false, error: 'invalid_request', description: 'client_id is required.' };
  return { ok: true, clientId: fromBody, basicSecret: null };
}
