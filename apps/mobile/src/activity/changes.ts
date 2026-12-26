import { useMemo, useSyncExternalStore } from 'react';
import type { ActivityCommand, ActivityEntry, AppData } from '../settings/contract.ts';

type Change = Partial<ActivityEntry>;
/** `card`: the one that can still take it back. Without it the server is being told. `was`: the email as the server has it. */
type Made = ReadonlyMap<string, { change: Change; card?: number; was: ActivityEntry }>;

// Bound to the version a person saw. The server's next version says itself how things are, and this is over.
const keyOf = ({ mailboxId, kind, id, version }: Pick<ActivityEntry, 'mailboxId' | 'kind' | 'id' | 'version'>) =>
  [mailboxId, kind, id, version].join('/');
/** Stands in for the new request until the server has named it. */
const unnamed = 'new';

/** How an email looks once a command has gone through. */
export function after({ action, sendAt }: ActivityCommand, now = new Date().toISOString()): Change {
  const over = { updatedAt: now, reason: undefined, canManage: false, canRetry: false };
  switch (action) {
    case 'cancel': return { ...over, status: 'cancelled' };
    case 'retry': return { ...over, status: 'sending' };
    case 'reschedule': return { sendAt };
    case 'renew': return { canRenew: false, renewedAs: unnamed };
  }
}

/** A new time that is the one it has. The server takes no such change, and there is none to make. */
export const sameTime = (was: ActivityEntry, { action, sendAt }: ActivityCommand) =>
  action === 'reschedule' && !!was.sendAt && !!sendAt && Date.parse(was.sendAt) === Date.parse(sendAt);

/** Asked for again, and the server hasn't answered yet. */
export const renewing = (entry: ActivityEntry) => entry.renewedAs === unnamed;

/** What a person just did to their emails, shown before the server knows. In memory only. */
export function createChanges() {
  let made: Made = new Map();
  const listeners = new Set<() => void>();
  function put(next: Made) {
    made = next;
    listeners.forEach(notify => notify());
  }
  return {
    set(was: ActivityEntry, change: Change, card?: number) { put(new Map(made).set(keyOf(was), { change, card, was })); },
    /** Taken back, refused, or in the account by now. */
    drop(entry: ActivityEntry) {
      const next = new Map(made);
      if (next.delete(keyOf(entry))) put(next);
    },
    clear() { put(new Map()); },
    of: (entry: ActivityEntry) => made.get(keyOf(entry)),
    /** The server is being told. Until that is settled, nothing else can be done to this email. */
    telling(entry: ActivityEntry) { const now = made.get(keyOf(entry)); return !!now && now.card === undefined; },
    get: () => made,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
}

export const changes = createChanges();

/** The account as it is once everything just done has gone through. */
export function withChanges(data: AppData, made: Made): AppData {
  if (!made.size || !data.activity) return data;
  const touched = new Set<string>();
  const activity = data.activity.map(row => {
    const change = made.get(keyOf(row))?.change;
    // Asking again gives the old request no new version, only the name of the one that replaced it.
    if (!change || row.renewedAs) return row;
    if (row.kind === 'send') touched.add(row.mailboxId + row.id);
    return { ...row, ...change };
  });
  // A send that failed also waits in Attention. It is dealt with there as well.
  const attention = data.attention.filter(item => item.kind !== 'failed' || !touched.has(item.mailboxId + item.id));
  return { ...data, activity, attention };
}

export function useChanged(data: AppData | undefined) {
  const made = useSyncExternalStore(changes.subscribe, changes.get);
  return useMemo(() => data && withChanges(data, made), [data, made]);
}
