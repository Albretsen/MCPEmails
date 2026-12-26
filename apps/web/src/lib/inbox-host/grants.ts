import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { credentialHash, resource } from '@/lib/inbox-host/config';
import { looksLikeUrlClientId, parseCimdClientId } from '@/lib/oauth/cimd';
import { createServiceRoleClient } from '@/lib/supabase/service';
import type { Json } from '@/types/database.types';
import { INBOX_REFRESH_PREFIX, INBOX_TOKEN_PREFIX } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';

/**
 * What the inbox host's token, revoke, register and authorize endpoints share.
 *
 * A grant is one api_keys row (the access token, rotated in place) and the
 * oauth_refresh_tokens rows that point at it, as on the main server. The rows
 * live in the same tables; what separates them is credentialHash(), so neither
 * server can find the other's codes or tokens, and `directory_grant`, which is
 * always set here.
 *
 * oauth_consents is not written: it has one row per user and client_id, and
 * Claude uses the same client_id on both servers, so a write here would
 * replace what the main consent page remembers.
 */

type Service = ReturnType<typeof createServiceRoleClient>;

export const ACCESS_TOKEN_SECONDS = 3600;
/** Sliding: every refresh starts it again. */
const REFRESH_TOKEN_SECONDS = 180 * 24 * 3600;

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
};

const secondsFromNow = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

/**
 * The oauth_clients row a request names. For a URL client_id (CIMD) there is
 * no such row, so `row` is null and the document speaks for the client; a row
 * for that URL exists only to switch it off.
 *
 * Null for an unknown or deactivated client, and for a confidential one: this
 * server is for public clients, whatever the same client may do on the main one.
 */
export async function findClient(service: Service, rawClientId: string) {
  let clientId = rawClientId;
  const cimd = looksLikeUrlClientId(rawClientId);
  if (cimd) {
    const parsed = parseCimdClientId(rawClientId);
    if (!parsed.ok) return null;
    clientId = parsed.value.normalized;
  }
  const { data: row, error } = await service
    .from('oauth_clients')
    .select('client_name, client_byline, redirect_uris, scopes_allowed, deactivated_at, client_type')
    .eq('client_id', clientId)
    .maybeSingle();
  // A failed read must not look like an unknown client: apps answer that by
  // forgetting their registration.
  if (error) throw new Error(`oauth_clients lookup failed: ${error.message}`);
  if (row?.deactivated_at) return null;
  if (cimd) return { clientId, row: null };
  return row && row.client_type !== 'confidential' ? { clientId, row } : null;
}

/** A new access token, and the api_keys columns that store it. */
export function mintAccessToken() {
  const hex = crypto.randomBytes(32).toString('hex');
  const token = INBOX_TOKEN_PREFIX + hex;
  return {
    token,
    columns: {
      key_hash: credentialHash(token),
      key_prefix: hex.slice(0, 8),
      expires_at: secondsFromNow(ACCESS_TOKEN_SECONDS),
    },
  };
}

/** A new refresh token, and the oauth_refresh_tokens columns that store it. */
export function mintRefreshToken() {
  const token = INBOX_REFRESH_PREFIX + crypto.randomBytes(32).toString('base64url');
  return {
    token,
    columns: { refresh_hash: credentialHash(token), expires_at: secondsFromNow(REFRESH_TOKEN_SECONDS) },
  };
}

/**
 * The api_keys id a code issues. A used code's row is deleted, so the id is
 * derived from what a valid token request carries: a second one arrives at the
 * same id and can end what the first one got. The PKCE challenge is part of
 * it, so somebody who only saw the code cannot end the connection.
 */
export function keyIdForCode(code: string, clientId: string, challenge: string): string {
  const h = credentialHash(['key-id', code, clientId, challenge].join('\n'));
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * End a grant: its access token and every live refresh token. False when
 * there was nothing left to end, or the access token could not be ended.
 */
export async function endGrant(service: Service, keyId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const [key, chain] = await Promise.all([
    service.from('api_keys').update({ deleted_at: now }).eq('id', keyId).is('deleted_at', null).select('id'),
    service.from('oauth_refresh_tokens').update({ revoked_at: now }).eq('api_key_id', keyId).is('revoked_at', null).select('id'),
  ]);
  for (const { error } of [key, chain]) if (error) console.error('inbox_end_grant_error', error.message);
  // With only the chain ended, the access token still works until it expires.
  if (key.error) return false;
  return key.data.length > 0 || !!chain.data?.length;
}

export interface Grant { id: string; workspaceId: string; app: string; inboxIds: string[]; lastUsed: string | null }

/**
 * The person's live connections made on this host. A chain issued here names
 * this host's resource, so nothing from the main server is ever among them.
 */
export async function listGrants(service: Service, userId: string): Promise<Grant[]> {
  const chains = await service.from('oauth_refresh_tokens').select('api_key_id, client_name')
    .eq('user_id', userId).eq('resource', resource()).is('revoked_at', null).gt('expires_at', new Date().toISOString());
  if (chains.error) throw new Error(`grants lookup failed: ${chains.error.message}`);
  const names = new Map(chains.data.flatMap(({ api_key_id, client_name }) => (api_key_id ? [[api_key_id, client_name] as const] : [])));
  if (!names.size) return [];
  const keys = await service.from('api_keys').select('id, workspace_id, inbox_ids, last_used_at')
    .in('id', [...names.keys()]).eq('created_by', userId).not('directory_grant', 'is', null).is('deleted_at', null).order('created_at');
  if (keys.error) throw new Error(`grants lookup failed: ${keys.error.message}`);
  return keys.data.map(({ id, workspace_id, inbox_ids, last_used_at }) => (
    { id, workspaceId: workspace_id, app: names.get(id)!, inboxIds: inbox_ids ?? [], lastUsed: last_used_at }));
}

export function clientIp(request: NextRequest): string | null {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim() || null;
}

/** One auth_logs row, with the main server's event names. Never fails the request. */
export async function logEvent(
  request: NextRequest,
  eventType: string,
  metadata: { [key: string]: Json | undefined },
  owner: { user_id?: string; workspace_id?: string } = {},
): Promise<void> {
  try {
    const { error } = await createServiceRoleClient().from('auth_logs').insert({
      ...owner,
      event_type: eventType,
      metadata: { surface: 'inbox', ...metadata },
      ip_address: clientIp(request),
      user_agent: request.headers.get('user-agent'),
    });
    if (error) console.error('inbox_auth_log_error', eventType, error.message);
  } catch (error) {
    console.error('inbox_auth_log_error', eventType, error);
  }
}

/** The string members of a form or JSON body, or null when it is neither. */
export async function readBody(request: NextRequest): Promise<Record<string, string> | null> {
  try {
    if (request.headers.get('content-type')?.includes('application/x-www-form-urlencoded')) {
      return Object.fromEntries(new URLSearchParams(await request.text()));
    }
    const json: unknown = await request.json();
    if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
    return Object.fromEntries(Object.entries(json).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return null;
  }
}
