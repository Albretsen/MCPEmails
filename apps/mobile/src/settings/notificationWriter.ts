import { validPreferences, type AppData, type NotificationPreferences } from './contract.ts';
import { samePreferences } from './presentation.ts';

/** What was chosen for each inbox, until the server has it. */
export type PendingNotifications = ReadonlyMap<string, NotificationPreferences>;
/** What an inbox had, and what was chosen for it, when the app was left before the server had answered. */
export type Interrupted = ReadonlyMap<string, { from: NotificationPreferences; next: NotificationPreferences }>;
type Item = { email: string; confirmed: NotificationPreferences; next: NotificationPreferences };
type Batch = { items: Map<string, Item>; result: Promise<boolean> };

export function validSelection(next: NotificationPreferences) {
  return validPreferences(next) && (next.quietStart === null || next.quietStart !== next.quietEnd);
}

/** After an interruption, once the account has been read again: what to save once more, and whether anything
 * was changed somewhere else in the meantime. That stays. */
export function afterwards(data: AppData, interrupted: Interrupted) {
  const again: [string, NotificationPreferences][] = [];
  let changed = false;
  for (const [id, { from, next }] of interrupted) {
    const now = data.mailboxes.find(box => box.id === id)?.notifications;
    if (!now || samePreferences(now, next)) continue;
    if (samePreferences(now, from)) again.push([id, next]);
    else changed = true;
  }
  return { again, changed };
}

// Keep the last selection alive when the editor is popped. Coalesce taps into
// one follow-up snapshot, without mutating the last verified account data.
export function createNotificationWriter(
  read: () => AppData | undefined,
  write: (id: string, next: NotificationPreferences) => Promise<boolean>,
  display: (pending?: PendingNotifications) => void,
  failed: () => void,
) {
  let active: Batch | undefined;
  const show = () => display(active && new Map([...active.items].map(([id, { next }]) => [id, next])));
  const open = (batch: Batch) => [...batch.items].filter(([, { confirmed, next }]) => !samePreferences(confirmed, next));

  /** The same change for one inbox or for several. The server gets them one after another. */
  function select(ids: readonly string[], fields: Partial<NotificationPreferences>) {
    const data = read();
    const boxes = data?.mailboxes.filter(box => ids.includes(box.id)) ?? [];
    // These are personal alerts. canEdit controls the shared sending rule.
    if (!data?.canWrite || !ids.length || boxes.length !== ids.length) return Promise.resolve(false);
    const wanted = boxes.map(({ id, email, notifications }): [string, Item] => {
      const item = active?.items.get(id) ?? { email, confirmed: notifications, next: notifications };
      return [id, { ...item, next: { ...item.next, ...fields } }];
    });
    if (!wanted.every(([, { next }]) => validSelection(next))) return Promise.resolve(false);
    if (active) {
      wanted.forEach(([id, item]) => active!.items.set(id, item));
      show();
      return active.result;
    }
    const { workspaceId, user: { id: userId } } = data;
    const batch: Batch = { items: new Map(wanted), result: Promise.resolve(false) };
    active = batch;
    show();
    async function drain() {
      let saved = false;
      try {
        while (active === batch) {
          const snapshot = read();
          if (!snapshot?.canWrite || snapshot.workspaceId !== workspaceId || snapshot.user.id !== userId) break;
          const [first] = open(batch);
          if (!first) { saved = true; break; }
          const [id, { email, confirmed, next }] = first;
          const current = snapshot.mailboxes.find(item => item.id === id);
          if (!current || current.email !== email || !samePreferences(current.notifications, confirmed)) break;
          if (!await write(id, next)) break;
          // Another tap may have replaced it while this one was on its way.
          batch.items.set(id, { ...batch.items.get(id)!, confirmed: next });
        }
      } catch { /* Refresh first. Retrying blindly could overwrite another device's settings. */ }
      if (active !== batch) return false;
      active = undefined;
      show();
      if (!saved) failed();
      return saved;
    }
    batch.result = drain();
    return batch.result;
  }
  return { select, /** The app was left. What the server may not have got yet. */ cancel(): Interrupted | undefined {
    if (!active) return undefined;
    const lost = new Map(open(active).map(([id, { confirmed, next }]) => [id, { from: confirmed, next }]));
    active = undefined;
    show();
    return lost;
  } };
}
