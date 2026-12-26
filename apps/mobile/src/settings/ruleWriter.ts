import type { AppData, Policy } from './contract.ts';
import { canSelect, type PendingRule, type RuleChange } from './presentation.ts';

type Batch = {
  id: string;
  next: Policy;
  inFlight: Policy;
  result: Promise<boolean>;
};

// Queue lives with the account, so popping an editor doesn't drop the last
// tap. Only the displayed selection is optimistic. Requests always compare
// against the last server-confirmed policy, never an intermediate tap.
// Without a connection it fails at once, unlike every other change of an
// inbox (inboxChanges.ts): somebody who reads "Asks you first" relies on it.
export function createRuleWriter({ shown, fresh, read, write, display, failed }: {
  /** The account as the screen shows it. */
  shown: () => AppData | undefined;
  /** The same, unless something says that it may be out of date. */
  fresh: () => AppData | undefined;
  /** Asks the server. Undefined: no answer. */
  read: () => Promise<AppData | undefined>;
  write: (id: string, change: RuleChange) => Promise<boolean>;
  display: (pending?: PendingRule) => void;
  failed: () => void;
}) {
  let active: Batch | undefined;
  function select(id: string, change: RuleChange) {
    const data = shown();
    const box = data?.mailboxes.find(item => item.id === id);
    if (!data || !box || !canSelect(data, box, change.policy) ||
        (active && active.id !== id) || (active?.next ?? box.policy) !== change.expectedPolicy) {
      return Promise.resolve(false);
    }
    if (active) {
      active.next = change.policy;
      display({ id, policy: change.policy, inFlight: active.inFlight });
      return active.result;
    }
    const { email, status, policy: initial } = box;
    const { workspaceId, user: { id: userId } } = data;
    const batch: Batch = { id, next: change.policy, inFlight: change.policy, result: Promise.resolve(false) };
    active = batch;
    async function drain() {
      let expectedPolicy = initial;
      let saved = false;
      try {
        while (active === batch) {
          // In the first moment after the app was opened it can show an old rule.
          const snapshot = fresh() ?? await read();
          const current = snapshot?.mailboxes.find(item => item.id === id);
          if (!snapshot || !current || snapshot.user.id !== userId ||
              snapshot.workspaceId !== workspaceId || current.email !== email ||
              current.status !== status || current.policy !== expectedPolicy ||
              !canSelect(snapshot, current, batch.next)) break;
          const policy = batch.next;
          if (expectedPolicy === policy) { saved = true; break; }
          batch.inFlight = policy;
          display({ id, policy, inFlight: policy });
          if (!await write(id, { policy, expectedPolicy })) break;
          expectedPolicy = policy;
        }
      } catch { /* Don't retry an ambiguous write. The account will reload. */ }
      if (active !== batch) return false;
      active = undefined;
      display();
      if (!saved) failed();
      return saved;
    }
    display({ id, policy: batch.next, inFlight: batch.inFlight });
    batch.result = drain();
    return batch.result;
  }
  return { select, /** The app was left. What the server may not have got yet. */ cancel() {
    if (!active) return undefined;
    const { id, next: policy } = active;
    active = undefined;
    display();
    return { id, policy };
  } };
}
