/**
 * GET /.well-known/ai-catalog.json: the AI Catalog, which tells a client where
 * our MCP Server Card is. See lib/discovery/server-card. No authentication.
 */
import {
  AI_CATALOG_MEDIA_TYPE,
  aiCatalog,
  discoveryDocumentResponse,
  discoveryPreflightResponse,
} from '@/lib/discovery/server-card';

export function GET(request: Request) {
  return discoveryDocumentResponse(request, aiCatalog(), AI_CATALOG_MEDIA_TYPE);
}

export function OPTIONS() {
  return discoveryPreflightResponse();
}
