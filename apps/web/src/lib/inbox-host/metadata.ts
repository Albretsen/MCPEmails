import { origin, resource } from '@/lib/inbox-host/config';
import { CORS } from '@/lib/inbox-host/grants';
import { INBOX_SCOPES } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';

/** Answer to a CORS preflight on /oauth/* and /.well-known/*. */
export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

function document(body: Record<string, unknown>): Response {
  return Response.json(body, { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
}

/** RFC 9728. `resource` is the exact URL a client connects to. */
export function protectedResource(): Response {
  return document({
    resource: resource(),
    authorization_servers: [origin()],
    scopes_supported: INBOX_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'MCPEmails Mailboxes',
    resource_documentation: `${origin()}/docs`,
    resource_policy_uri: `${origin()}/privacy`,
    resource_tos_uri: `${origin()}/terms`,
  });
}

/** RFC 8414. Also served as openid-configuration for clients that ask there. */
export function authorizationServer(): Response {
  const issuer = origin();
  return document({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    scopes_supported: INBOX_SCOPES,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${issuer}/docs`,
    op_policy_uri: `${issuer}/privacy`,
    op_tos_uri: `${issuer}/terms`,
  });
}
