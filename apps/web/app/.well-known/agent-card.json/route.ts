import { a2aEnabled } from '@/lib/a2a/gate';
import { discoveryDocumentResponse, discoveryPreflightResponse } from '@/lib/discovery/server-card';
import { issuerBase } from '@/lib/oauth/metadata';

export const runtime = 'nodejs';
export const preferredRegion = 'arn1';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export function GET(request: Request) {
  if (!a2aEnabled()) return new Response(null, { status: 404 });
  // Never derive the bearer token's destination from the Host header. The
  // public card describes the skill only, never an authorized mailbox or job.
  return discoveryDocumentResponse(request, {
    name: 'MCPEmails draft handoff',
    description: 'Save one pre-authorized reply draft for human review. No mailbox browsing or sending.',
    version: '1.0.0',
    supportedInterfaces: [
      { url: `${issuerBase()}/api/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' },
    ],
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
    securitySchemes: {
      handoff: {
        httpAuthSecurityScheme: {
          scheme: 'Bearer',
          description: 'Short-lived draft permission issued in the MCPEmails staging dashboard.',
        },
      },
    },
    securityRequirements: [{ schemes: { handoff: { list: [] } } }],
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: [{
      id: 'reply-draft',
      name: 'Save an authorized reply draft',
      description: 'Provide one plain text part with the proposed reply, up to 8000 characters. The permission fixes the original message and recipient. The result is a status receipt.',
      tags: ['email', 'draft', 'reply'],
    }],
  }, 'application/json');
}

export function OPTIONS() {
  return a2aEnabled() ? discoveryPreflightResponse() : new Response(null, { status: 404 });
}
