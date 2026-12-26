import { t } from '../i18n/index.ts';
import type { AppData, ApprovalChange, AttentionItem } from './contract.ts';

export type Decision = 'approve' | 'reject';
export type BatchKey = Omit<ApprovalChange, 'action' | 'draft'>;
export type BatchChange = { action: Decision; items: BatchKey[] };
// The server's answers (apps/web/src/lib/mobile/approvals.ts). Any other word reads as unknown.
const answers = ['changed', 'expired', 'handled', 'not_allowed', 'mailbox', 'late', 'limit', 'review', 'paused', 'daily', 'failed'] as const;
// The last three are ours: what the inbox itself showed, and a server that was never reached.
const refusals = [...answers, 'gone', 'blocked', 'connection'] as const;
type Refusal = typeof refusals[number];
export type Outcome = 'done' | 'unknown' | Refusal;
export type Results = ReadonlyMap<string, Outcome>;

// BATCH_MAX on the server. A larger selection goes out as groups of this size, one after another.
export const batchSize = 50;

export function selectionKey({ id, mailboxId, revision, createdAt }: AttentionItem) {
  return JSON.stringify([mailboxId, id, createdAt, revision]);
}

export const isOver = ({ expiresAt }: Pick<AttentionItem, 'expiresAt'>, now = Date.now()) => !!expiresAt && Date.parse(expiresAt) <= now;

export function eligible(data: AppData, now = Date.now()) {
  if (!data.canWrite || typeof data.noDelivery !== 'boolean') return [];
  return data.attention.filter(item => item.kind === 'approval' && item.draft && !isOver(item, now) &&
    (item.canDecide ?? data.noDelivery) && data.mailboxes.some(box => box.id === item.mailboxId));
}

// The others have to be opened first: to check the sender, or to choose a new send time because this one has passed.
// The server refuses them too. They can still be selected and rejected together, and they count on the icon.
export const approvable = (items: AttentionItem[], now = Date.now()) => items.filter(({ senderWarning, draft }) =>
  !senderWarning && !(draft?.sendAt && Date.parse(draft.sendAt) <= now));

export function batchChange(items: BatchKey[], action: Decision): BatchChange {
  return { action, items: items.map(({ id, mailboxId, createdAt, revision }) => ({ id, mailboxId, createdAt, revision })) };
}

export function groups({ action, items }: BatchChange): BatchChange[] {
  return Array.from({ length: Math.ceil(items.length / batchSize) }, (_, i) =>
    ({ action, items: items.slice(i * batchSize, (i + 1) * batchSize) }));
}

export function readResults(value: unknown): Results {
  const known: readonly unknown[] = ['done', ...answers];
  return new Map((Array.isArray(value) ? value : []).flatMap(row =>
    typeof row?.id === 'string' ? [[row.id, known.includes(row.outcome) ? row.outcome : 'unknown'] as const] : []));
}

/** What the server said about one request, when it wasn't yes. Nothing: only the account itself can tell. */
export function refused({ status, reason }: { status: number; reason?: string }): Refusal | undefined {
  if (reason === 'usage_limit') return 'limit';
  if (reason === 'not_sendable') return 'not_allowed';
  const known = answers.find(word => word === reason);
  return known ?? (status === 403 ? 'not_allowed' : status === 400 ? 'failed' : undefined);
}

/**
 * What became of a request, read from the account. Nothing: it still waits exactly as the person saw it, so asking
 * (again) is right. Only this person's own decision counts as done, and an approval only once its send is queued:
 * without one, nothing ever goes out.
 */
export function outcomeOf(data: AppData, action: Decision, key: BatchKey): Outcome | undefined {
  const same = (row: Pick<BatchKey, 'id' | 'mailboxId' | 'createdAt'>) => row.id === key.id && row.mailboxId === key.mailboxId && row.createdAt === key.createdAt;
  const waiting = data.attention.find(row => row.kind === 'approval' && same(row));
  if (waiting) return waiting.revision === key.revision ? undefined : 'changed';
  const record = data.activity?.find(row => row.kind === 'approval' && same(row));
  if (!record) return 'unknown';
  if (record.status === 'expired') return 'expired';
  // Rejected is rejected, whoever did it.
  if (action === 'reject') return record.status === 'rejected' ? 'done' : 'handled';
  if (record.actor !== 'You' || record.status !== 'approved') return 'handled';
  return data.noDelivery || data.activity!.some(row => row.kind === 'send' && row.approvalId === key.id) ? 'done' : 'unknown';
}

/** Why each selected request that no longer waits as the person saw it went away. */
export function leftOut(keys: string[], data: AppData): Refusal[] {
  const waiting = new Set(eligible(data).map(selectionKey));
  return keys.filter(key => !waiting.has(key)).map(key => {
    const [, id] = JSON.parse(key) as string[];
    const now = data.attention.find(item => item.kind === 'approval' && item.id === id);
    if (now) return selectionKey(now) !== key ? 'changed' : isOver(now) ? 'expired' : 'not_allowed';
    const status = data.activity?.find(entry => entry.kind === 'approval' && entry.id === id)?.status;
    return status === 'expired' ? 'expired' : status === 'approved' || status === 'rejected' ? 'handled' : 'changed';
  });
}

const reasons: Record<Refusal, () => string> = {
  changed: () => t('changed since you looked'), expired: () => t('expired'), handled: () => t('already handled'),
  not_allowed: () => t('not yours to decide'), mailbox: () => t('inbox disconnected'), late: () => t('scheduled time passed'),
  limit: () => t('plan limit reached'), review: () => t('open to check the sender'),
  paused: () => t('sending is paused'), daily: () => t('daily sending limit reached'), failed: () => t('try again'),
  gone: () => t('the draft is no longer in the inbox'), blocked: () => t('the draft changed in the inbox'),
  connection: () => t('check your connection'),
};

function list(outcomes: Outcome[]) {
  const found = refusals.filter(reason => outcomes.includes(reason));
  return found.map(reason => reasons[reason]() +
    (found.length > 1 ? ' (' + outcomes.filter(value => value === reason).length + ')' : '')).join(', ');
}

export function leftOutText(left: Refusal[], rest: number) {
  return rest ? t('{count} left out: {reasons}', { count: left.length, reasons: list(left) })
    : t('Nothing left in your selection: {reasons}', { reasons: list(left) });
}

/** What was just done: on the card, while it can be undone. */
export function decidedText(action: Decision, count: number) {
  if (count === 1) return action === 'approve' ? t('Approved') : t('Rejected');
  return action === 'approve' ? t('{count} approved', { count }) : t('{count} rejected', { count });
}

/** What didn't work, and why. */
export function troubleText(action: Decision, outcomes: Outcome[]) {
  const approve = action === 'approve';
  const [first] = outcomes;
  if (outcomes.every(outcome => outcome === 'connection')) return approve
    ? t('Couldn’t approve. Check your connection and try again.') : t('Couldn’t reject. Check your connection and try again.');
  if (outcomes.length === 1 && first !== 'done') {
    if (first === 'unknown') return t('Couldn’t confirm your decision. Check if it’s still waiting before you try again.');
    if (first === 'failed') return approve ? t('Couldn’t approve. Try again.') : t('Couldn’t reject. Try again.');
    const reason = reasons[first]();
    return approve ? t('Couldn’t approve: {reason}', { reason }) : t('Couldn’t reject: {reason}', { reason });
  }
  const count = (outcome: Outcome) => outcomes.filter(value => value === outcome).length;
  const done = count('done');
  const unknown = count('unknown');
  const rest = outcomes.length - done - unknown;
  const params = { count: rest, reasons: list(outcomes) };
  return [
    done && (approve ? t('{count} approved', { count: done }) : t('{count} rejected', { count: done })),
    rest && (approve ? t('{count} not approved: {reasons}', params) : t('{count} not rejected: {reasons}', params)),
    unknown && t('{count} not confirmed. Check what’s still waiting before you try again.', { count: unknown }),
  ].filter(Boolean).join('\n');
}
