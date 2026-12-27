import { a2aEnabled } from '@/lib/a2a/gate';
import { handleAgentRequest } from '@/lib/a2a/protocol';
import { runAgentOperation } from '@/lib/a2a/service';

export const runtime = 'nodejs';
export const preferredRegion = 'arn1';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: Request) {
  if (!a2aEnabled()) return new Response(null, { status: 404 });
  return handleAgentRequest(request, runAgentOperation);
}
