import type { Memory } from '../approval/memory.ts';
import { requestKey } from '../settings/approval.ts';
import type { AppData } from '../settings/contract.ts';
import { isRecord } from '../settings/contract.ts';

const addressed = (ref: unknown, data: AppData): ref is Record<string, unknown> => isRecord(ref) && Object.keys(ref).length === 5 &&
  ref.userId === data.user.id && ref.workspaceId === data.workspaceId;
const about = (ref: Record<string, unknown>) => (row: { kind: string; id: string; createdAt: string }) =>
  row.kind === 'approval' && row.id === ref.id && row.createdAt === ref.createdAt;

// Never interpret an alert as permission to act. Only the latest authorized
// snapshot can supply a destination, including the incarnation after reset.
export function resolveReview(ref: unknown, data: AppData) {
  if (!addressed(ref, data)) return;
  const row = data.attention.find(item => about(ref)(item) && String(item.revision) === ref.revision);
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

/** Where a tap leads when the version it is about no longer waits: to the one that does, to be read like any other, or to
 * the page that says how the request ended. A choice is never taken along, it was about other words. The page says that
 * they changed to somebody who made one, or who has seen the old ones already (`seen`). */
export function laterDestination(input: unknown, data: AppData, seen = false) {
  if (!isRecord(input)) return;
  const { localChoice, ...ref } = input;
  if (!addressed(ref, data)) return;
  const row = data.attention.find(about(ref)), entry = row ?? data.activity?.find(about(ref));
  if (!entry) return;
  const { id, mailboxId, createdAt } = entry, old = Number(ref.revision) || 0;
  const changed = !!row && row.revision !== old && (seen || localChoice !== undefined);
  return { id, mailboxId, createdAt, revision: row?.revision ?? old, ...(changed ? { changed: true as const } : {}) };
}

type Key = Parameters<typeof requestKey>[0];
/** The pages once a request from a notification, or from the card at the top, is opened. One at a time: it takes the
 * place of a request that is in front, so Back leads out of both, and none is there twice. A request that somebody is
 * typing in stays below it with its form (`typed`), and so does an inbox that is being reconnected. */
export function withRequest<Page extends { name: string; params?: object }, Params extends Key>(pages: readonly Page[], params: Params, typed?: Pick<Memory, 'get'>) {
  const below = pages.filter(({ name, params: shown }, i) => {
    const request = shown as Key | undefined;
    if (name !== 'Request' || !request || request.id === request.mailboxId) return true;
    const key = requestKey(request);
    return key !== requestKey(params) && (i < pages.length - 1 || !!typed?.get(key));
  });
  return { routes: [...below, { name: 'Request' as const, params }], index: below.length };
}

// takeAsync consumes a tap exactly once. During cold launch navigation may
// still be mounting or UIKit may be active before RN sees the event.
export function reviewOpener<T>(
  ready: () => boolean,
  foreground: (current: () => boolean) => Promise<boolean>,
  open: (target: T) => void,
) {
  let pending: { target: T; signal: AbortSignal; until: number } | undefined;
  async function flush() {
    const tap = pending;
    if (!tap || !ready()) return;
    const current = () => pending === tap && !tap.signal.aborted && Date.now() < tap.until;
    if (!current() || !await foreground(current).catch(() => false) || !current() || !ready()) return;
    pending = undefined;
    open(tap.target);
  }
  return {
    flush,
    enqueue(target: T, signal: AbortSignal) {
      pending = { target, signal, until: Date.now() + 10000 };
      return flush();
    },
    clear() { pending = undefined; },
  };
}
