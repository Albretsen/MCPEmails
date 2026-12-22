import { isId, isRecord, type AppData } from '../settings/contract.ts';
import type { PreferencePage } from '../settings/presentation.ts';

// A notice only names a page. It must belong to the account and workspace on
// screen. Unknown kinds are ignored, so a newer server cannot steer this build.
export function noticePage(input: unknown, data: Pick<AppData, 'user' | 'workspaceId'>): PreferencePage | undefined {
  if (!isRecord(input) || Object.keys(input).length !== 4 || input.kind !== 'connection' ||
      input.userId !== data.user.id || input.workspaceId !== data.workspaceId || !isId(input.mailboxId)) return;
  return { name: 'Mailbox', mailboxId: input.mailboxId };
}

// Holds one tap until the account is verified, navigation is mounted and no
// sheet is open. Native code keeps a tap for two minutes, this for one.
export function noticeOpener(take: () => Promise<unknown>, open: (page: PreferencePage) => void, now = Date.now) {
  let pending: { input: unknown; until: number } | undefined;
  return async (current: () => Pick<AppData, 'user' | 'workspaceId'> | undefined) => {
    if (!current()) return;
    const input = await take().catch(() => null);
    if (input) pending = { input, until: now() + 60_000 };
    const data = current();
    if (!pending || !data) return;
    const { input: tap, until } = pending;
    pending = undefined;
    const page = now() < until ? noticePage(tap, data) : undefined;
    if (page) open(page);
  };
}
