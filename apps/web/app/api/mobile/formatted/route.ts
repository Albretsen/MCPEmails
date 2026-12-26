import { loadRevision } from '@/lib/mobile/approvals';
import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { managedMobileReady } from '@/lib/mobile/deployment';
import { formattedReview } from '@/lib/mobile/formatted';
import { checkRateLimit } from '@/lib/rate-limit';
import { readBody } from '../settings/handler';

const headers = { 'Cache-Control': 'private, no-store', 'x-mcpemails-mobile': 'settings-v1', Vary: 'Authorization' };
const fields = ['createdAt', 'id', 'mailboxId', 'revision', 'workspaceId'].join();

/** How a held email will look, for exactly the version on the person's screen. Null when only its text can be shown. */
export async function POST(request: Request) {
  try {
    if (!managedMobileReady()) throw new MobileError(404);
    const ctx = await mobileContext(request);
    if (ctx.fixture) throw new MobileError(403);
    const body = await readBody(request, 2048) as Record<string, unknown> | null;
    if (!body || Object.keys(body).sort().join() !== fields) throw new MobileError(400);
    if (body.workspaceId !== ctx.workspaceId) throw new MobileError(409);
    if (await checkRateLimit('mobile-formatted:' + ctx.userId, 120, 60000)) throw new MobileError(429);
    // Refuses a viewer, a private mailbox and a request that changed or was handled.
    const { item, rich } = await loadRevision(ctx, body);
    const formatted = rich && item.draft ? formattedReview(rich, item.draft.body, ctx.language) : null;
    return Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, formatted }, { headers });
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
