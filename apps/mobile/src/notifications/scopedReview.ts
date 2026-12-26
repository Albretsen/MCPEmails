import { noEdit } from '../approval/noEdit.ts';
import type { Access } from '../auth/Account';
import { type FileItem, listed } from '../files/loader.ts';
import { namedOnce } from '../files/server.ts';
import { reviewDraft } from '../settings/approval.ts';
import { isAppData, isId, isRecord } from '../settings/contract.ts';
import { notificationDestination } from './review.ts';

export type ReviewPreview = {
  draft: ReturnType<typeof reviewDraft>;
  // With their sizes, as the review shows them.
  files?: FileItem[];
  mailboxId: string;
  createdAt: string;
  assistant?: string;
  expiresAt?: string;
  editable?: boolean;
  noDelivery?: boolean;
  senderWarning?: string;
  // A forward: the review reads the original email once it opens.
  forward?: boolean;
  // Both only keep a place that the review fills: why there is no Edit, and how the email looks.
  noEdit?: boolean;
  formatted?: boolean;
};

// No local button choice, draft text or credentials go in this body. The
// hosted transport checks the signed-in user independently on the response.
export async function scopedReview(request: Access['request'], userId: string | null, workspaceId: string | undefined,
  reference: unknown, signal: AbortSignal): Promise<ReviewPreview | undefined> {
  if (!userId || !isRecord(reference) || signal.aborted) return;
  const { localChoice, ...body } = reference;
  if (Object.keys(body).length !== 5 || body.userId !== userId || !isId(body.userId) ||
      !isId(body.id) || !isId(body.workspaceId) || (workspaceId && workspaceId !== body.workspaceId) ||
      typeof body.createdAt !== 'string' || body.createdAt.length > 64 || !Number.isFinite(Date.parse(body.createdAt)) ||
      typeof body.revision !== 'string' || !/^(0|[1-9]\d*)$/.test(body.revision) || !Number.isSafeInteger(Number(body.revision)) ||
      (localChoice !== undefined && localChoice !== 'APPROVE' && localChoice !== 'REJECT')) return;
  const result = await request<unknown>('/settings/review', { method: 'POST', body, signal });
  if (signal.aborted || !isAppData(result) || result.mailboxes.length !== 1 || result.attention.length !== 1 ||
      result.activity?.length !== 0 || !notificationDestination(reference, result)) return;
  const { draft, edit, files, mailboxId, createdAt, assistant, expiresAt } = namedOnce(result.attention[0]);
  if (!draft || result.canWrite !== true || result.attention[0].canDecide !== true) return;
  // Project into presentation fields only. This can never serve as the
  // dashboard snapshot, a permission check, or a source of write commands.
  return { draft: reviewDraft(draft, result.mailboxes[0].email), files: files && listed(files), mailboxId, createdAt, assistant, expiresAt,
    editable: !!edit || (draft.editable ?? result.noDelivery), noDelivery: result.noDelivery,
    senderWarning: result.attention[0].senderWarning, forward: result.attention[0].forward,
    noEdit: !!noEdit(result.attention[0].noEdit), formatted: !!result.attention[0].formatted && !result.noDelivery };
}
