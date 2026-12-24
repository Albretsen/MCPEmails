import { checkHeld } from '@/lib/mobile/approvals';
import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { managedMobileReady } from '@/lib/mobile/deployment';
import { notifyMobile } from '@/lib/mobile/events';
import { checkRateLimit } from '@/lib/rate-limit';
import { readBody } from '../settings/handler';

const headers = { 'Cache-Control': 'private, no-store', 'x-mcpemails-mobile': 'settings-v1', Vary: 'Authorization' };
const fields = ['createdAt', 'id', 'mailboxId', 'revision', 'workspaceId'].join();

/** Compare a held saved draft with the mailbox before a person decides on it. */
export async function POST(request: Request) {
  try {
    if (!managedMobileReady()) throw new MobileError(404);
    const ctx = await mobileContext(request);
    if (ctx.fixture) throw new MobileError(403);
    const body = await readBody(request, 2048) as Record<string, unknown> | null;
    if (!body || Object.keys(body).sort().join() !== fields) throw new MobileError(400);
    if (body.workspaceId !== ctx.workspaceId) throw new MobileError(409);
    if (await checkRateLimit('mobile-held:' + ctx.userId, 60, 60000)) throw new MobileError(429);
    // Refuses a viewer, a private mailbox and a request that changed or was handled.
    const status = await checkHeld(ctx, body);
    if (status === 'changed') notifyMobile(ctx.workspaceId, body.mailboxId as string);
    return Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, status }, { headers });
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
