import { eligible } from '../settings/batch.ts';
import type { AppData } from '../settings/contract.ts';

type Native = { setBadge?(count: number): void };
type Fresh = Pick<AppData, 'attention' | 'canWrite' | 'mailboxes' | 'noDelivery' | 'user' | 'workspaceId'>;

// The requests this person can decide, exactly those Attention lets them
// select. The server counts the same rows for a push (badgeCount in notices.ts).
export const badgeCount = (data: Fresh) => eligible(data as AppData).length;

// The icon belongs to the account and workspace this phone gets alerts for.
// Without that registration no push would correct it later, so it shows none.
export function createBadge(native: Native | null) {
  let scope: string | undefined;
  const key = (user: string, workspace: string) => JSON.stringify([user, workspace]);
  // Android has no setBadge: it counts the notifications on the screen. An icon is never worth an error either.
  const write = (count: number) => { try { native?.setBadge?.(count); } catch { /* Keep the app usable. */ } };
  return {
    allow(user: string, workspace: string) { scope = key(user, workspace); },
    // Always write. A push may have changed the icon since the last value.
    show(data: Fresh) { if (scope === key(data.user.id, data.workspaceId)) write(badgeCount(data)); },
    clear() { scope = undefined; write(0); },
  };
}
