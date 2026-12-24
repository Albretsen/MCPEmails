import type { AppData, AttentionItem } from '../settings/contract.ts';

export function reviewRef(data: AppData, row: AttentionItem) {
  return { userId: data.user.id, workspaceId: data.workspaceId, id: row.id,
    createdAt: row.createdAt, revision: String(row.revision) };
}

// A revision changes on edit. A fresh request can reuse the same id when
// an operator repeats a scenario. Only the latter should ring again.
/** `renewed`: expired requests that this phone put back up. What replaced them doesn’t ring here. */
export function foregroundArrivals(renewed: ReadonlySet<string> = new Set()) {
  let scope = '';
  const seen = new Set<string>();
  return (snapshot: AppData, baseline = false, now = Date.now()) => {
    const next = JSON.stringify([snapshot.user.id, snapshot.workspaceId]);
    if (scope !== next || baseline) {
      scope = next;
      baseline = true;
      seen.clear();
    }
    let newest: AttentionItem | undefined;
    const present = new Set<string>();
    for (const row of snapshot.attention) {
      if (row.kind !== 'approval') continue;
      const key = JSON.stringify([row.id, row.createdAt]);
      present.add(key);
      if (seen.has(key)) continue;
      seen.add(key);
      // Backfilled history (including resetting sample data) goes in the
      // queue silently. Coalesce bursts to the newest actionable draft.
      const time = Date.parse(row.createdAt);
      if (snapshot.activity?.some(entry => entry.renewedAs === row.id && renewed.has(entry.id))) continue;
      if (baseline || !Number.isFinite(time) || time > now + 60_000 || now - time > 5 * 60_000 || !row.draft || !snapshot.canWrite ||
          !(row.canDecide ?? snapshot.noDelivery)) continue;
      if (!newest || time > Date.parse(newest.createdAt)) newest = row;
    }
    // Keep a small replay window beyond the active requests.
    if (seen.size > present.size + 256) {
      for (const key of seen) {
        if (!present.has(key)) seen.delete(key);
        if (seen.size <= present.size + 256) break;
      }
    }
    return newest && reviewRef(snapshot, newest);
  };
}

type Owner = { status: string; userId: string | null };
export function bannerScope(owner: Owner, data: AppData | undefined, stale: boolean, foreground: boolean) {
  if (owner.status === 'signedIn' && owner.userId && owner.userId === data?.user.id &&
      data.workspaceId && data.canWrite && !stale && foreground) return data;
}

export type ReviewIntent = {
  ref: ReturnType<typeof reviewRef>;
  mailboxId: string;
  sheet: boolean;
  expires: number;
};

// Keep only identifiers while an editor or consent sheet finishes. A tap
// never grants permission to act on a newer revision or a different inbox.
export function bannerTarget(data: AppData | undefined, intent: ReviewIntent, now = Date.now()) {
  const { ref } = intent;
  if (!data || now >= intent.expires || ref.userId !== data.user.id || ref.workspaceId !== data.workspaceId) return;
  const row = data.attention.find(item => item.kind === 'approval' && item.id === ref.id &&
    item.createdAt === ref.createdAt && String(item.revision) === ref.revision);
  if (!row?.draft || row.mailboxId !== intent.mailboxId || !data.canWrite || !(row.canDecide ?? data.noDelivery)) return;
  const { id, createdAt, revision, mailboxId } = row;
  return { id, createdAt, revision, mailboxId, sheet: intent.sheet };
}
