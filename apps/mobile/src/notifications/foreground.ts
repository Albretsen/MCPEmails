import type { AppData, AttentionItem } from '../settings/contract.ts';

export function reviewRef(data: AppData, row: AttentionItem) {
  return { userId: data.user.id, workspaceId: data.workspaceId, id: row.id,
    createdAt: row.createdAt, revision: String(row.revision) };
}

// A revision changes on edit. A fresh request can reuse the same id when
// an operator repeats a scenario. Only the latter should ring again.
export function foregroundArrivals() {
  let scope = '';
  const seen = new Set<string>();
  return (snapshot: AppData, baseline = false, now = Date.now()) => {
    const next = snapshot.user.id + '/' + snapshot.workspaceId;
    if (scope !== next || baseline) {
      scope = next;
      baseline = true;
      seen.clear();
    }
    let newest: AttentionItem | undefined;
    const present = new Set<string>();
    for (const row of snapshot.attention) {
      if (row.kind !== 'approval') continue;
      const key = row.id + '/' + row.createdAt;
      present.add(key);
      if (seen.has(key)) continue;
      seen.add(key);
      // Backfilled history (including resetting sample data) goes in the
      // queue silently. Coalesce bursts to the newest actionable draft.
      const time = Date.parse(row.createdAt);
      if (baseline || now - time > 5 * 60_000 || !row.draft || !snapshot.canWrite ||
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
