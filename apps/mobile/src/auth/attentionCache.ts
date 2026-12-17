// Persist counts only, inside the existing device-only session record. No
// mailbox names, addresses, request identifiers, drafts or navigation targets.
export type LastAttention = {
  user: string;
  captured: number;
  until: number;
  approvals: number;
  problems: number;
};

export function lastAttention(value: unknown, user: string, now = Date.now()): LastAttention | undefined {
  if (!value || typeof value !== 'object') return;
  const item = value as LastAttention;
  const { approvals, problems, captured, until } = item;
  if (item.user !== user || !user || !Number.isFinite(captured) || !Number.isFinite(until) ||
      now < captured || now >= until || until - captured > 900_000 ||
      !Number.isSafeInteger(approvals) || approvals < 0 || !Number.isSafeInteger(problems) || problems < 0) return;
  return { user, approvals, problems, captured, until };
}
