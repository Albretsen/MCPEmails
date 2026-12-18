import { validPreferences, type AppData, type NotificationPreferences } from './contract.ts';
import { samePreferences } from './presentation.ts';

export type PendingNotifications = { id: string; next: NotificationPreferences };
type Batch = PendingNotifications & { result: Promise<boolean> };

export function validSelection(next: NotificationPreferences) {
  return validPreferences(next) && (next.quietStart === null || next.quietStart !== next.quietEnd);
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
  function select(id: string, fields: Partial<NotificationPreferences>) {
    const data = read();
    const box = data?.mailboxes.find(item => item.id === id);
    // These are personal alerts. canEdit controls the shared sending rule.
    if (!data?.canWrite || !box || (active && active.id !== id)) return Promise.resolve(false);
    const next = { ...(active?.next ?? box.notifications), ...fields };
    if (!validSelection(next)) return Promise.resolve(false);
    if (active) {
      active.next = next;
      display({ id, next });
      return active.result;
    }
    const { workspaceId, user: { id: userId } } = data;
    const { email, notifications } = box;
    const batch: Batch = { id, next, result: Promise.resolve(false) };
    active = batch;
    display({ id, next });
    async function drain() {
      let confirmed = notifications;
      let saved = false;
      try {
        while (active === batch) {
          const snapshot = read();
          const current = snapshot?.mailboxes.find(item => item.id === id);
          if (!snapshot?.canWrite || snapshot.workspaceId !== workspaceId || snapshot.user.id !== userId ||
              !current || current.email !== email || !samePreferences(current.notifications, confirmed)) break;
          const desired = batch.next;
          if (samePreferences(confirmed, desired)) { saved = true; break; }
          if (!await write(id, desired)) break;
          confirmed = desired;
        }
      } catch { /* Refresh first. Retrying blindly could overwrite another device's settings. */ }
      if (active !== batch) return false;
      active = undefined;
      display();
      if (!saved) failed();
      return saved;
    }
    batch.result = drain();
    return batch.result;
  }
  return { select, cancel() {
    if (!active) return false;
    active = undefined;
    display();
    return true;
  } };
}
