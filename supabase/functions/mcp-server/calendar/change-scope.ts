// Provider adapters expose a series_id only on Graph/Google instances.
// CalDAV addresses occurrences using the same event ID plus occurrence_id.
export function changeScope(
  args: { future?: boolean; occurrence_id?: string; frequency?: string },
  before?: { recurrence?: unknown },
) {
  if (args.future) return "following";
  const rule = before?.recurrence;
  if (
    args.occurrence_id ||
    (rule && typeof rule === "object" && "series_id" in rule && rule.series_id)
  ) return "occurrence";
  if (args.frequency || rule) return "series";
  return "event";
}
