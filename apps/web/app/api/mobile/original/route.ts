import { fetchOriginal, fetchOriginalFile } from '@/lib/approvals/fetch-original';
import { loadRevision } from '@/lib/mobile/approvals';
import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { managedMobileReady } from '@/lib/mobile/deployment';
import { fileAnswer, fileRef } from '@/lib/mobile/files';
import { checkRateLimit } from '@/lib/rate-limit';
import { readBody } from '../settings/handler';

export const maxDuration = 300;

const headers = { 'Cache-Control': 'private, no-store', 'x-mcpemails-mobile': 'settings-v1', Vary: 'Authorization' };
const fields = ['createdAt', 'id', 'mailboxId', 'revision', 'workspaceId'].join();

/**
 * The email a held forward would send, for the person reviewing it. Read live, kept nowhere.
 * With `file`, one of its files, or one of a saved draft that waits for approval.
 */
export async function POST(request: Request) {
  try {
    if (!managedMobileReady()) throw new MobileError(404);
    const ctx = await mobileContext(request);
    if (ctx.fixture) throw new MobileError(403);
    const { file, ...body } = (await readBody(request, 8192) ?? {}) as Record<string, unknown>;
    if (Object.keys(body).sort().join() !== fields) throw new MobileError(400);
    const wanted = file === undefined ? undefined : fileRef(file);
    if (body.workspaceId !== ctx.workspaceId) throw new MobileError(409);
    if (await checkRateLimit('mobile-original:' + ctx.userId, 60, 60000)) throw new MobileError(429);
    // Refuses a viewer, a private mailbox and a request that changed or was handled.
    const { row } = await loadRevision(ctx, body);
    if (row.operation !== 'email_forward' && !(wanted && row.operation === 'draft_send')) throw new MobileError(400);
    if (wanted) {
      const answer = await fetchOriginalFile(row.id, ctx.workspaceId, wanted);
      return answer instanceof Response ? fileAnswer(answer)
        : Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, status: answer }, { headers });
    }
    const original = await fetchOriginal(row.id, ctx.workspaceId);
    return Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, original }, { headers });
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
