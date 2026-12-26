import { mobileContext, MobileError } from '@/lib/mobile/auth';
import { managedMobileReady } from '@/lib/mobile/deployment';
import { drafts } from '@/lib/mobile/drafts';
import { checkRateLimit } from '@/lib/rate-limit';
import { readBody } from '../settings/handler';

export const runtime = 'nodejs';
export const maxDuration = 300;

const headers = { 'x-mcpemails-mobile': 'settings-v1', 'Cache-Control': 'private, no-store', Vary: 'Authorization',
  'X-Content-Type-Options': 'nosniff' };

/** List, read, open a file, change, send and discard. A POST throughout: draft ids and searches stay out of URLs. */
export async function POST(request: Request) {
  try {
    if (!managedMobileReady()) throw new MobileError(404);
    const ctx = await mobileContext(request);
    // The fixture account has no mailbox behind it.
    if (ctx.fixture) throw new MobileError(404);
    const body = await readBody(request, 256 * 1024);
    if (request.signal.aborted) throw new MobileError(408);
    const answer = await drafts(ctx, body, (key, limit) => checkRateLimit(key, limit, 60000));
    if (answer instanceof Response) return answer;
    return Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, ...answer }, { headers });
  } catch (error) {
    return Response.json({ error: 'Mobile request unavailable' }, { headers, status: error instanceof MobileError ? error.status : 503 });
  }
}
