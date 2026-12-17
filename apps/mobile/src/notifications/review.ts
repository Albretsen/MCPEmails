import type { AppData } from '../settings/contract.ts';
import { isRecord } from '../settings/contract.ts';

// Never interpret an alert as permission to act. Only the latest authorized
// snapshot can supply a destination, including the incarnation after reset.
export function resolveReview(ref: unknown, data: AppData) {
  if (!isRecord(ref) || Object.keys(ref).length !== 5 ||
      ref.userId !== data.user.id || ref.workspaceId !== data.workspaceId) return;
  const row = data.attention.find(item => item.kind === 'approval' && item.id === ref.id &&
    item.createdAt === ref.createdAt && String(item.revision) === ref.revision);
  if (!row) return;
  const { id, mailboxId, revision, createdAt } = row;
  return { id, mailboxId, revision, createdAt };
}

// Native code validates the five provider fields before attaching the local
// button choice. This only selects a confirmation UI, never a mutation.
export function notificationDestination(input: unknown, data: AppData) {
  if (!isRecord(input)) return;
  const { localChoice, ...ref } = input;
  if (localChoice !== undefined && localChoice !== 'APPROVE' && localChoice !== 'REJECT') return;
  const target = resolveReview(ref, data);
  if (!target) return;
  const row = data.attention.find(r => r.id === target.id && r.kind === 'approval');
  if (!localChoice || !data.canWrite || !row?.canDecide || !row.draft) return target;
  return { ...target, sheet: true, choice: localChoice } as const;
}
