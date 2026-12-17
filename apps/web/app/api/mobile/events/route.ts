import { mobileContext, MobileError } from '@/lib/mobile/auth';
import { watchMobile } from '@/lib/mobile/events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store, no-transform', 'X-MCPEmails-Mobile': 'settings-v1' };
  try {
    const context = await mobileContext(request);
    return new Response(watchMobile(context, request.signal), {
      headers: { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' },
    });
  } catch (error) {
    return Response.json({}, { headers, status: error instanceof MobileError ? error.status : 503 });
  }
}
