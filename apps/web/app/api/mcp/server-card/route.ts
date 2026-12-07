/**
 * GET /api/mcp/server-card: the MCP Server Card. See lib/discovery/server-card.
 *
 * /api/mcp itself is an external rewrite (next.config.js) that matches that
 * exact path only, so this route is not proxied to the MCP server. proxy.ts
 * excludes it, so it sets no cookie. No authentication.
 */
import {
  discoveryDocumentResponse,
  discoveryPreflightResponse,
  SERVER_CARD_MEDIA_TYPE,
  serverCard,
} from '@/lib/discovery/server-card';

export function GET(request: Request) {
  return discoveryDocumentResponse(request, serverCard(), SERVER_CARD_MEDIA_TYPE);
}

export function OPTIONS() {
  return discoveryPreflightResponse();
}
