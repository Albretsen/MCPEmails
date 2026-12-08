import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/require-admin';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { TOOL_SCOPES } from '@/lib/oauth/metadata';
import {
  generateClientSecret,
  generateConfidentialClientId,
  validateConfidentialRedirectUris,
} from '@/lib/oauth/client-secret';

/**
 * /api/admin/oauth-clients: confidential OAuth clients (Slack, the Microsoft
 * 365 Agent Store, Copilot Studio). Operators only (ADMIN_EMAILS).
 *
 *   GET                          list confidential clients, no secrets
 *   POST {client_name, client_byline?, redirect_uris, scopes?}
 *                                create one; the response carries the secret,
 *                                the only time it is ever shown
 *   PATCH {client_id, action: 'rotate_secret'}
 *                                revoke every live secret, return a new one
 *   PATCH {client_id, action: 'set_redirect_uris', redirect_uris}
 *                                replace the redirect URIs (Copilot Studio
 *                                shows its per-connector callback only after
 *                                the connector exists, so it is added later)
 *   PATCH {client_id, action: 'deactivate'}
 *                                stop the client (authorize and token refuse it)
 *
 * The secret is stored as a SHA-256 hash in oauth_client_secrets, a table only
 * the service role can read. Nothing here logs a secret.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return v.length > 0 && v.length <= max ? v : null;
}

function validScopes(input: unknown): string[] | null {
  const all = TOOL_SCOPES as readonly string[];
  if (input === undefined || input === null) return [...all];
  if (!Array.isArray(input)) return null;
  const scopes = [...new Set(input.filter((s): s is string => typeof s === 'string'))];
  if (scopes.length === 0 || scopes.some((s) => !all.includes(s))) return null;
  return scopes;
}

export async function GET(): Promise<NextResponse> {
  await requireAdmin();
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from('oauth_clients')
    .select('client_id, client_name, client_byline, redirect_uris, scopes_allowed, created_at, deactivated_at, oauth_client_secrets(secret_prefix, created_at, revoked_at)')
    .eq('client_type', 'confidential')
    .order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: 'Could not load clients.' }, { status: 500 });
  return NextResponse.json({ clients: data ?? [] }, { headers: NO_STORE });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const admin = await requireAdmin();
  const body = await request.json().catch(() => null);
  const clientName = text(body?.client_name, 80);
  const clientByline = body?.client_byline === undefined || body?.client_byline === '' ? '' : text(body?.client_byline, 80);
  const redirects = validateConfidentialRedirectUris(body?.redirect_uris);
  const scopes = validScopes(body?.scopes);
  if (!clientName) return NextResponse.json({ error: 'client_name is required (80 characters at most).' }, { status: 400 });
  if (clientByline === null) return NextResponse.json({ error: 'client_byline is 80 characters at most.' }, { status: 400 });
  if (!redirects.ok) return NextResponse.json({ error: redirects.error }, { status: 400 });
  if (!scopes) return NextResponse.json({ error: `scopes must be a non-empty list from: ${TOOL_SCOPES.join(', ')}` }, { status: 400 });

  const service = createServiceRoleClient();
  const clientId = generateConfidentialClientId();
  const { error: clientErr } = await service.from('oauth_clients').insert({
    client_id: clientId,
    client_name: clientName,
    client_byline: clientByline,
    redirect_uris: redirects.uris,
    scopes_allowed: scopes,
    is_first_party: false,
    client_type: 'confidential',
  });
  if (clientErr) {
    console.error('admin_oauth_client_insert_error', clientErr.message);
    return NextResponse.json({ error: 'Could not create the client.' }, { status: 500 });
  }

  const { secret, hash, prefix } = generateClientSecret();
  const { error: secretErr } = await service.from('oauth_client_secrets').insert({
    client_id: clientId, secret_hash: hash, secret_prefix: prefix, created_by: admin.id,
  });
  if (secretErr) {
    console.error('admin_oauth_client_secret_insert_error', secretErr.message);
    await service.from('oauth_clients').delete().eq('client_id', clientId);
    return NextResponse.json({ error: 'Could not create the client secret.' }, { status: 500 });
  }

  return NextResponse.json(
    { client_id: clientId, client_secret: secret, client_name: clientName, redirect_uris: redirects.uris, scopes_allowed: scopes },
    { status: 201, headers: NO_STORE },
  );
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const admin = await requireAdmin();
  const body = await request.json().catch(() => null);
  const clientId = text(body?.client_id, 100);
  const action = body?.action;
  if (!clientId || (action !== 'rotate_secret' && action !== 'deactivate' && action !== 'set_redirect_uris')) {
    return NextResponse.json({ error: "client_id and action ('rotate_secret', 'set_redirect_uris' or 'deactivate') are required." }, { status: 400 });
  }

  const service = createServiceRoleClient();
  const { data: client } = await service
    .from('oauth_clients')
    .select('client_id, client_type, deactivated_at')
    .eq('client_id', clientId)
    .maybeSingle();
  if (!client || client.client_type !== 'confidential') {
    return NextResponse.json({ error: 'Confidential client not found.' }, { status: 404 });
  }
  const now = new Date().toISOString();

  if (action === 'deactivate') {
    const { error } = await service.from('oauth_clients').update({ deactivated_at: now, updated_at: now }).eq('client_id', clientId);
    if (error) return NextResponse.json({ error: 'Could not deactivate the client.' }, { status: 500 });
    return NextResponse.json({ client_id: clientId, deactivated_at: now });
  }

  if (client.deactivated_at) {
    return NextResponse.json({ error: 'The client is deactivated.' }, { status: 409 });
  }

  if (action === 'set_redirect_uris') {
    const redirects = validateConfidentialRedirectUris(body?.redirect_uris);
    if (!redirects.ok) return NextResponse.json({ error: redirects.error }, { status: 400 });
    const { error } = await service
      .from('oauth_clients')
      .update({ redirect_uris: redirects.uris, updated_at: now })
      .eq('client_id', clientId);
    if (error) return NextResponse.json({ error: 'Could not update the redirect URIs.' }, { status: 500 });
    return NextResponse.json({ client_id: clientId, redirect_uris: redirects.uris });
  }

  const { secret, hash, prefix } = generateClientSecret();
  const { error: insertErr } = await service.from('oauth_client_secrets').insert({
    client_id: clientId, secret_hash: hash, secret_prefix: prefix, created_by: admin.id,
  });
  if (insertErr) return NextResponse.json({ error: 'Could not create the new secret.' }, { status: 500 });
  const { error: revokeErr } = await service
    .from('oauth_client_secrets')
    .update({ revoked_at: now })
    .eq('client_id', clientId)
    .is('revoked_at', null)
    .neq('secret_hash', hash);
  if (revokeErr) console.error('admin_oauth_client_secret_revoke_error', revokeErr.message);
  return NextResponse.json({ client_id: clientId, client_secret: secret }, { headers: NO_STORE });
}
