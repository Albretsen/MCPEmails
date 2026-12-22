import { t } from '../i18n/index.ts';
import type { AppData, ApprovalChange, AttentionItem } from './contract.ts';

export type Decision = 'approve' | 'reject';
export type BatchKey = Omit<ApprovalChange, 'action' | 'draft'>;
export type BatchChange = { action: Decision; items: BatchKey[] };
// The server's answers (apps/web/src/lib/mobile/approvals.ts). Any other word reads as unknown.
const refusals = ['changed', 'expired', 'handled', 'not_allowed', 'mailbox', 'late', 'limit', 'review', 'paused', 'daily', 'failed'] as const;
export type Outcome = 'done' | 'unknown' | typeof refusals[number];
export type Results = ReadonlyMap<string, Outcome>;
export type Settled = { outcomes: Results; data?: AppData };
export type DecideAll = (change: BatchChange, current: () => boolean) => Promise<Settled | undefined>;

// BATCH_MAX on the server. A larger selection goes out as groups of this
// size, one after another, behind one busy state and one result.
export const batchSize = 50;

export function selectionKey({ id, mailboxId, revision, createdAt }: AttentionItem) {
  return JSON.stringify([mailboxId, id, createdAt, revision]);
}

export function eligible(data: AppData) {
  if (!data.canWrite || typeof data.noDelivery !== 'boolean') return [];
  return data.attention.filter(item => item.kind === 'approval' && item.draft &&
    (item.canDecide ?? data.noDelivery) && data.mailboxes.some(box => box.id === item.mailboxId));
}

// Someone has to open these one by one, and the server refuses them in a batch.
// They can still be selected and denied together, and they count on the icon.
export const approvable = (items: AttentionItem[]) => items.filter(item => !item.senderWarning);

export function batchChange(items: AttentionItem[], action: Decision): BatchChange {
  return { action, items: items.map(({ id, mailboxId, createdAt, revision }) => ({ id, mailboxId, createdAt, revision })) };
}

export function groups({ action, items }: BatchChange): BatchChange[] {
  return Array.from({ length: Math.ceil(items.length / batchSize) }, (_, i) =>
    ({ action, items: items.slice(i * batchSize, (i + 1) * batchSize) }));
}

export function readResults(value: unknown): Results {
  const known: readonly unknown[] = ['done', ...refusals];
  return new Map((Array.isArray(value) ? value : []).flatMap(row =>
    typeof row?.id === 'string' ? [[row.id, known.includes(row.outcome) ? row.outcome : 'unknown'] as const] : []));
}

// What happened to each item, read against the latest snapshot. An answer that
// never came is only filled in from the record of this person's own decision, and
// for an approval only once its send is queued: without one, nothing ever goes out.
export function settle({ action, items }: BatchChange, reported: Results, data?: AppData): Settled {
  const status = action === 'approve' ? 'approved' : 'rejected';
  return { data, outcomes: new Map(items.map((key): [string, Outcome] => {
    const outcome = reported.get(key.id) ?? 'unknown';
    if (!data || (outcome !== 'done' && outcome !== 'unknown')) return [key.id, outcome];
    if (data.attention.some(item => item.kind === 'approval' && item.id === key.id)) return [key.id, 'unknown'];
    const recorded = outcome === 'done' || data.activity?.some(entry => entry.kind === 'approval' && entry.id === key.id &&
      entry.mailboxId === key.mailboxId && entry.createdAt === key.createdAt && entry.status === status && entry.actor === 'You') &&
      (action === 'reject' || data.noDelivery || data.activity.some(entry => entry.kind === 'send' && entry.approvalId === key.id &&
        ['scheduled', 'sending', 'sent'].includes(entry.status)));
    return [key.id, recorded ? 'done' : 'unknown'];
  })) };
}

/** Still waiting exactly as the person saw them, so they can stay selected. */
export function remaining(items: AttentionItem[], { outcomes, data }: Settled) {
  if (!data) return [];
  const waiting = new Set(eligible(data).map(selectionKey));
  return items.filter(item => outcomes.get(item.id) !== 'done').map(selectionKey).filter(key => waiting.has(key));
}

const reasons: Record<typeof refusals[number], () => string> = {
  changed: () => t('changed since you looked'), expired: () => t('expired'), handled: () => t('already handled'),
  not_allowed: () => t('not yours to decide'), mailbox: () => t('mailbox disconnected'), late: () => t('scheduled time passed'),
  limit: () => t('plan limit reached'), review: () => t('open to check the sender'),
  paused: () => t('sending is paused'), daily: () => t('daily sending limit reached'), failed: () => t('couldn’t be saved'),
};

export function summary(action: Decision, outcomes: Results) {
  const count = (outcome: Outcome) => [...outcomes.values()].filter(value => value === outcome).length;
  const deny = action === 'reject';
  const done = count('done');
  const unknown = count('unknown');
  const refused = refusals.filter(reason => count(reason));
  const total = refused.reduce((sum, reason) => sum + count(reason), 0);
  const lines = [];
  if (done) lines.push(done === 1 ? (deny ? t('Draft rejected') : t('Draft approved'))
    : deny ? t('{count} drafts denied', { count: done }) : t('{count} drafts approved', { count: done }));
  if (total) {
    const list = refused.map(reason => reasons[reason]() + (refused.length > 1 ? ' (' + count(reason) + ')' : '')).join(', ');
    lines.push(deny ? t('{count} not denied: {reasons}', { count: total, reasons: list })
      : t('{count} not approved: {reasons}', { count: total, reasons: list }));
  }
  if (unknown) lines.push(t('{count} not confirmed. Check what’s still waiting before you try again.', { count: unknown }));
  return lines.join('\n');
}
