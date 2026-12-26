import { activityTarget, changeActivity } from '@/lib/mobile/activity';
import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { reviewSnapshot, snapshot } from '@/lib/mobile/snapshot';
import { changeApproval, decideBatch } from '@/lib/mobile/approvals';
import { readAttachment } from '@/lib/mobile/attachments';
import { editLimit, editType, unpackEdit } from '@/lib/mobile/edit-body';
import { fileAnswer } from '@/lib/mobile/files';
import { changeSetting } from '@/lib/mobile/settings';
import { notifyMobile } from '@/lib/mobile/events';
import { answerFor, notificationView, refuseUnseen } from '@/lib/mobile/notification-view';

const headers = {
  'x-mcpemails-mobile': 'settings-v1',
  'Cache-Control': 'private, no-store',
  'Vary': 'Authorization',
  'X-Content-Type-Options': 'nosniff',
};

/** Stops at `limit`, whatever the request says about its length. */
async function readBytes(request: Request, limit: number): Promise<Buffer> {
  if (!request.body) throw new MobileError(400);
  if (Number(request.headers.get('content-length')) > limit) throw new MobileError(413);
  const stream = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await stream.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      void stream.cancel().catch(() => {});
      throw new MobileError(413);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function readBody(request: Request, limit: number): Promise<unknown> {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') ?? '')) throw new MobileError(400);
  const bytes = await readBytes(request, limit);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { throw new MobileError(400); }
}

// Builds 11 and 14 have new files in the JSON, and so has every edit without any.
async function readApproval(request: Request): Promise<unknown> {
  if (request.headers.get('content-type') !== editType) return readBody(request, 8 * 1024 * 1024);
  const body = unpackEdit(await readBytes(request, editLimit));
  if (!body) throw new MobileError(400);
  return body;
}

type Operation = 'status' | 'activity' | 'review' | 'snapshot' | 'policy' | 'notifications' | 'approval' | 'approvals' | 'attachment';

export async function handle(request: Request, operation: Operation) {
  try {
    const ctx = await mobileContext(request);
    const view = notificationView(request);
    if (operation !== 'snapshot') {
      const body = operation === 'approval' ? await readApproval(request) : await readBody(request, 16384);
      if (request.signal.aborted) throw new MobileError(408);
      if (operation === 'status') return Response.json(await snapshot(ctx, activityTarget(body)), { headers });
      if (operation === 'review') return Response.json(await reviewSnapshot(ctx, body), { headers });
      if (operation === 'attachment') {
        const file = await readAttachment(ctx, body);
        // Builds 11 and 14 take it out of JSON.
        return request.headers.get('accept') === 'application/octet-stream'
          ? fileAnswer(Buffer.from(file.base64, 'base64')) : Response.json(file, { headers });
      }
      if (operation === 'approvals') {
        const { results, mailboxes } = await decideBatch(ctx, body);
        for (const id of mailboxes) notifyMobile(ctx.workspaceId, id);
        return Response.json({ ...await snapshot(ctx), results }, { headers });
      }
      if (operation === 'activity') await changeActivity(ctx, body);
      else if (operation === 'approval') {
        if (view) await refuseUnseen(ctx, body);
        await changeApproval(ctx, body);
      } else await changeSetting(ctx, operation, body);
      notifyMobile(ctx.workspaceId, (body as { mailboxId: string }).mailboxId);
    }
    return Response.json(answerFor(view, await snapshot(ctx)), { headers });
  } catch (error) {
    const status = error instanceof MobileError ? error.status : 503;
    // An editor that stays open says why its text was not saved, or why its expired
    // request could not go back up. Older apps ignore this.
    const reason = (operation === 'approval' || operation === 'activity') && error instanceof MobileError ? error.reason : undefined;
    return Response.json({ error: 'Mobile request unavailable', ...(reason && { reason }) }, { status, headers });
  }
}
