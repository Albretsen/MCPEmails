import {
  availability,
  calendarTools,
  type Entry,
  type Input,
  requireValid,
  zoned,
} from "./model.ts";
export type Grant = {
  id: string;
  can_write: boolean;
  calendar_grants: Record<string, string>;
  grant_revision: string;
};
export function level(c: Grant, id: string) {
  if (!c.calendar_grants || !Object.hasOwn(c.calendar_grants, id)) return 0;
  switch (c.calendar_grants[id]) {
    case "write":
      return c.can_write ? 3 : 2;
    case "read":
      return 2;
    case "availability":
      return 1;
    default:
      return 0;
  }
}
export function allowedTools(connections: Grant[], scopes: string[]) {
  const max = connections.reduce(
    (max, c) =>
      Object.keys(c.calendar_grants ?? {}).reduce(
        (n, id) => Math.max(n, level(c, id)),
        max,
      ),
    0,
  );
  return calendarTools.filter((t) =>
    t.securityScopes.every((s) => scopes.includes(s)) &&
    max >=
      ({ "availability:calendar": 1, "read:calendar": 2, "write:calendar": 3 })[
        t.requiredScope
      ]
  );
}
export function authorize<T extends Grant>(
  connections: T[],
  calendarId: string,
  action: string,
) {
  const c = connections.find((c) => calendarId.startsWith(c.id + ":"));
  requireValid(c, "Check calendar id and permissions.", "access");
  const id = calendarId.slice(c.id.length + 1);
  const minimum = action === "availability" || action === "find_times"
    ? 1
    : action === "events" || action === "from_email" || action === "prepare"
    ? 2
    : 3;
  requireValid(
    id && level(c, id) >= minimum,
    "Check calendar id and permissions.", "access",
  );
  return { c, id };
}
export async function combinedAvailability(
  ids: string[],
  args: Input,
  read: (id: string) => Promise<Entry[]>,
) {
  // A failed source makes the entire result unknown. Never return partial free time.
  const events: Entry[] = [];
  for (let offset = 0; offset < ids.length; offset += 3) {
    const group = await Promise.all(ids.slice(offset, offset + 3).map(read));
    for (const entries of group) {
      requireValid(
        entries.length <= 500,
        "Too many events. Narrow the window.",
      );
      events.push(...entries);
    }
  }
  const result = availability(events, args);
  for (const slot of [...result.busy, ...result.free]) {
    slot.start = zoned(slot.start, args.time_zone).toString({
      timeZoneName: "never",
    });
    slot.end = zoned(slot.end, args.time_zone).toString({
      timeZoneName: "never",
    });
  }
  return { ...result, calendar_count: ids.length };
}
