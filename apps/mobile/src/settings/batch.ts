import type { AppData, ApprovalChange, AttentionItem } from './contract.ts';

export type Decision = 'approve' | 'reject';
export type Decide = (change: ApprovalChange, current: () => boolean) => Promise<boolean>;

export function selectionKey({ id, mailboxId, revision, createdAt }: AttentionItem) {
  return JSON.stringify([mailboxId, id, createdAt, revision]);
}

export function eligible(data: AppData) {
  if (!data.canWrite || typeof data.noDelivery !== 'boolean') return [];
  return data.attention.filter(item => item.kind === 'approval' && item.draft &&
    (item.canDecide ?? data.noDelivery) && data.mailboxes.some(box => box.id === item.mailboxId));
}

// Exactly one write at a time. Each authoritative response updates the store
// before the next revision is checked. Never retry an uncertain send.
export async function decideSelection(items: AttentionItem[], action: Decision, decide: Decide,
  current: () => boolean, progress: (completed: number) => void) {
  let completed = 0;
  for (const { id, mailboxId, createdAt, revision } of items) {
    if (!current()) break;
    try {
      if (!await decide({ id, mailboxId, createdAt, revision, action }, current)) break;
    } catch {
      break;
    }
    progress(++completed);
  }
  return completed;
}
