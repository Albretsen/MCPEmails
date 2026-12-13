/**
 * The MCP Server Card (SEP-2127, experimental-ext-server-card) and the AI
 * Catalog that points at it.
 *
 *   GET /api/mcp/server-card          the card (<streamable-http-url>/server-card)
 *   GET /.well-known/ai-catalog.json  one entry naming the card
 *
 * The card's values come from the repo's server.json (the MCP registry
 * manifest), so the two cannot drift. Only the URLs on our own site are
 * rewritten to this deployment's app URL, so staging names staging.
 *
 * Both documents are public: no tool list, nothing per user, no secrets.
 */
import { createHash } from 'node:crypto';

import serverJson from '../../../../../server.json' with { type: 'json' };
import { issuerBase } from '../oauth/metadata.ts';
import { MCP_RESOURCE_PATH } from '../oauth/resource.ts';

export const SERVER_CARD_MEDIA_TYPE = 'application/mcp-server-card+json';
export const AI_CATALOG_MEDIA_TYPE = 'application/ai-catalog+json';
export const SERVER_CARD_PATH = `${MCP_RESOURCE_PATH}/server-card`;
const SERVER_CARD_SCHEMA = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json';

const LEGACY_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/**
 * 2026-07-28 is listed only with MCP_CARD_MODERN=1: the MCP server answers it
 * behind its own flag, and the card must not promise what it does not serve.
 */
function supportedProtocolVersions(): string[] {
  return process.env.MCP_CARD_MODERN === '1'
    ? ['2026-07-28', ...LEGACY_PROTOCOL_VERSIONS]
    : [...LEGACY_PROTOCOL_VERSIONS];
}

export function serverCard(base = issuerBase()) {
  const onThisSite = (url: string) =>
    url === serverJson.websiteUrl || url.startsWith(`${serverJson.websiteUrl}/`)
      ? `${base}${url.slice(serverJson.websiteUrl.length)}`
      : url;

  return {
    $schema: SERVER_CARD_SCHEMA,
    name: serverJson.name,
    title: serverJson.title,
    version: serverJson.version,
    description: serverJson.description,
    websiteUrl: onThisSite(serverJson.websiteUrl),
    repository: serverJson.repository,
    icons: serverJson.icons.map((icon) => ({ ...icon, src: onThisSite(icon.src) })),
    remotes: serverJson.remotes.map((remote) => ({
      type: remote.type,
      url: onThisSite(remote.url),
      supportedProtocolVersions: supportedProtocolVersions(),
    })),
  };
}

export function aiCatalog(base = issuerBase()) {
  return {
    specVersion: '1.0',
    entries: [
      {
        // A logical name for the server, the same on every deployment.
        identifier: 'urn:air:mcpemails.com:mcp:emails',
        type: SERVER_CARD_MEDIA_TYPE,
        url: `${base}${SERVER_CARD_PATH}`,
      },
    ],
  };
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
} as const;

/** If-None-Match uses weak comparison (RFC 9110 13.1.2); a CDN may add `W/`. */
function matchesEtag(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(',')
    .map((candidate) => candidate.trim().replace(/^W\//, ''))
    .some((candidate) => candidate === '*' || candidate === etag);
}

export function discoveryDocumentResponse(request: Request, document: unknown, mediaType: string): Response {
  const body = JSON.stringify(document);
  const etag = `"${createHash('sha256').update(body).digest('base64url')}"`;
  const headers = { ...CORS_HEADERS, 'Cache-Control': 'public, max-age=3600', ETag: etag };

  if (matchesEtag(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { headers: { ...headers, 'Content-Type': mediaType } });
}

export function discoveryPreflightResponse(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
