// Only a delivered alert starts the cooldown.
export const BRAKE_ALERT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const BRAKE_ALERT_REPEAT_ERROR = "repeat_within_24h";

type Row = Record<string, unknown>;
type Answer = { data: unknown; error: { message: string } | null };

/** The slice of the Supabase query builder this uses. */
export interface BrakeAlertDb {
  from(table: "system_events"): {
    select(columns: string): BrakeAlertQuery;
  };
}
export interface BrakeAlertQuery extends PromiseLike<Answer> {
  eq(column: string, value: unknown): BrakeAlertQuery;
  lt(column: string, value: unknown): BrakeAlertQuery;
  gt(column: string, value: unknown): BrakeAlertQuery;
  limit(count: number): BrakeAlertQuery;
  maybeSingle(): PromiseLike<Answer>;
}

export function digestOnly(payload: Row, previousPause: boolean): boolean {
  return payload.brake === "fanout_hold" ||
    (payload.brake === "provider_refusal_pause" && payload.category === "rate" && !previousPause);
}

export async function isRepeatBrakeAlert(
  db: BrakeAlertDb,
  eventId: string,
  payload: Record<string, unknown>,
  mode: "delivered" | "any" = "delivered",
): Promise<boolean> {
  const inboxId = typeof payload.inbox_id === "string" ? payload.inbox_id : "";
  const brake = typeof payload.brake === "string" ? payload.brake : "";
  if (!inboxId || !brake) return false;
  try {
    const own = await db.from("system_events").select("created_at").eq("id", eventId).maybeSingle();
    const createdAt = (own.data as Row | null)?.created_at;
    if (own.error || typeof createdAt !== "string") return false;
    const ownMs = Date.parse(createdAt);
    if (!Number.isFinite(ownMs)) return false;
    const query = () => db
      .from("system_events")
      .select("id")
      .eq("event_type", "outbound.brake_tripped")
      .eq("payload->>inbox_id", inboxId)
      .eq("payload->>brake", brake)
      .lt("created_at", createdAt)
      .gt("created_at", new Date(ownMs - BRAKE_ALERT_WINDOW_MS).toISOString());
    const previous = query();
    if (mode === "delivered") {
      // Concurrent dispatches can reach the notifier before the first
      // email finishes. A lost request must not mute a whole day.
      const pending = query().eq("status", "pending").gt("created_at", new Date(ownMs - 120000).toISOString());
      if (payload.category) pending.eq("payload->>category", payload.category);
      const active = await pending.limit(1);
      if (Array.isArray(active.data) && active.data.length) return true;
      previous.eq("status", "sent");
      if (payload.category) previous.eq("payload->>category", payload.category);
    }
    const earlier = await previous.limit(1);
    if (earlier.error || !Array.isArray(earlier.data)) return false;
    return earlier.data.length > 0;
  } catch {
    return false;
  }
}

export function renderDigest(payload: Row) {
  const items = Array.isArray(payload.items) ? payload.items as Row[] : [];
  const total = items.reduce((n, item) => n + Number(item.trips), 0);
  return {
    subject: "Daily send brake report",
    body: [
      String(payload.day) + " UTC | " + total + " events across " + new Set(items.map(i => i.inbox)).size + " inboxes",
      "Fan-out holds require review of matching copies only. Check persistent pauses and overdue schedules.",
      ...items.map(i => [i.brake, i.trips + " events", i.alerts + " alerts", "inbox " + i.inbox, "workspace " + i.workspace].join(" | ")),
    ].join("\n"),
  };
}
