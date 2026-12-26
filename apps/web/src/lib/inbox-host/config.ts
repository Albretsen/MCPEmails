import {
  INBOX_HASH_DOMAIN, inboxConnectUrl, inboxOrigin, inboxResource, inboxResourceMetadataUrl,
} from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';
import crypto from 'node:crypto';

/**
 * inbox.mcpemails.com: the OAuth-only MCP endpoint's own site.
 *
 * Every page and endpoint on that host is served by app/inbox-host/[[...path]]
 * through src/lib/inbox-host/router.ts. next.config.js rewrites the host's
 * requests there, and proxy.ts leaves them alone. Nothing here renders the
 * main site's layout, navigation or scripts, and no page has a password field.
 *
 * The main app's own values never change: NEXT_PUBLIC_APP_URL stays the
 * mcpemails.com origin, and the inbox origin is derived from it.
 */

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? 'https://mcpemails.com').replace(/\/+$/, '');
}

export const origin = () => inboxOrigin(appUrl());
export const resource = () => inboxResource(appUrl());
export const resourceMetadataUrl = () => inboxResourceMetadataUrl(appUrl());
export const connectUrl = () => inboxConnectUrl(appUrl());

/** Is this request for the inbox host? The only gate; paths never decide it. */
export function isInboxHost(host: string | null | undefined): boolean {
  return !!host && host.toLowerCase() === new URL(origin()).host;
}

/**
 * The stored hash of a code, access token or refresh token from this issuer.
 * The domain prefix means no other endpoint's plain SHA-256 can ever match it.
 */
export function credentialHash(value: string): string {
  return crypto.createHash('sha256').update(INBOX_HASH_DOMAIN + value, 'utf8').digest('hex');
}
