import { Temporal } from "npm:@js-temporal/polyfill@0.5.1";
import { type Entry, type Input, requireValid, zoned } from "./model.ts";
import { norwayHolidays } from "./holidays.ts";

export type Preferences = {
  duration_minutes?: number;
  working_days?: number[];
  work_start?: string;
  work_end?: string;
  lunch_start?: string;
  lunch_end?: string;
  buffer_before?: number;
  buffer_after?: number;
  travel_minutes?: number;
  step_minutes?: number;
  limit?: number;
  avoid_dates?: string[];
  skip_norwegian_holidays?: boolean;
  check_calendar_ids?: string[];
};
const clock = { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" };
const minutes = { type: "integer", minimum: 0, maximum: 240 };
export const timePreferences = {
  duration_minutes: {
    type: "integer",
    minimum: 1,
    maximum: 1440,
    description: "Meeting length in elapsed minutes. Default 30.",
  },
  working_days: {
    type: "array",
    items: { type: "integer", minimum: 1, maximum: 7 },
    uniqueItems: true,
    minItems: 1,
    maxItems: 7,
    description:
      "Local weekdays from 1 (Monday) through 7 (Sunday). Default Monday–Friday.",
  },
  work_start: {
    ...clock,
    description: "Start of work in time_zone. Default 09:00.",
  },
  work_end: {
    ...clock,
    description: "End of work in time_zone. Default 17:00.",
  },
  lunch_start: { ...clock, description: "Optional break. Set lunch_end too." },
  lunch_end: clock,
  buffer_before: {
    ...minutes,
    description: "Minutes to reserve before the meeting.",
  },
  buffer_after: {
    ...minutes,
    description: "Minutes to reserve after the meeting.",
  },
  travel_minutes: {
    ...minutes,
    description: "Extra minutes to reserve on each side for travel.",
  },
  step_minutes: {
    type: "integer",
    minimum: 1,
    maximum: 120,
    description:
      "Interval between possible starts from opening time. Default 15.",
  },
  limit: {
    type: "integer",
    minimum: 1,
    maximum: 20,
    description: "Maximum non-overlapping suggestions. Default 3.",
  },
  avoid_dates: {
    type: "array",
    items: { type: "string" },
    maxItems: 60,
    description: "Local dates to omit as YYYY-MM-DD.",
  },
  skip_norwegian_holidays: { type: "boolean" },
};
export const checkCalendars = {
  type: "array",
  items: { type: "string", minLength: 1, maxLength: 2048 },
  uniqueItems: true,
  maxItems: 11,
  description:
    "Additional granted calendars for conflict checks. The target calendar is always checked. Free/busy only.",
};
const minute = 60000;
function time(s: string) {
  requireValid(
    typeof s === "string" && new RegExp(clock.pattern).test(s),
    "Enter a local time as HH:MM.",
  );
  return Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
}
function options(a: Preferences) {
  for (const [name, spec] of Object.entries(timePreferences)) {
    const v = a[name as keyof Preferences];
    if (v === undefined) continue;
    if ("minimum" in spec) {
      requireValid(
        typeof v === "number" && Number.isInteger(v) && v >= spec.minimum &&
          v <= spec.maximum,
        "Invalid duration, interval, limit or buffer.",
      );
    }
  }
  const days = a.working_days ?? [1, 2, 3, 4, 5];
  requireValid(
    Array.isArray(days) && days.length > 0 && days.length <= 7 &&
      new Set(days).size === days.length &&
      days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7),
    "Choose working days from 1 to 7.",
  );
  const start = time(a.work_start ?? "09:00"),
    end = time(a.work_end ?? "17:00");
  requireValid(
    start < end,
    "Working hours must start and end on the same local day.",
  );
  const lunch = a.lunch_start !== undefined || a.lunch_end !== undefined
    ? [time(a.lunch_start!), time(a.lunch_end!)]
    : null;
  requireValid(
    !lunch || lunch[0] < lunch[1],
    "Specify an ordered lunch break.",
  );
  requireValid(
    a.skip_norwegian_holidays === undefined ||
      typeof a.skip_norwegian_holidays === "boolean",
    "Invalid holiday option.",
  );
  const dates = a.avoid_dates ?? [];
  requireValid(
    Array.isArray(dates) && dates.length <= 60 && dates.every((d) => {
      if (typeof d !== "string" || !/^\d{4}-\d\d-\d\d$/.test(d)) return false;
      try {
        return Temporal.PlainDate.from(d).toString() === d;
      } catch {
        return false;
      }
    }),
    "Use local dates as YYYY-MM-DD.",
  );
  return { days, start, end, lunch, dates: new Set(dates) };
}
export function validatePreferences(a: Preferences) {
  options(a);
}
type Slot = { start: string; end: string };
export function findTimes(
  a: Input,
  available: { free: Slot[]; calendar_count: number },
) {
  const { days, start, end, lunch, dates } = options(a);
  const zone = a.time_zone ?? "UTC";
  const first = zoned(a.start!, zone).toPlainDate(),
    last = zoned(a.end!, zone).toPlainDate();
  if (a.skip_norwegian_holidays) {
    for (let year = first.year; year <= last.year; year++) {
      for (const d of norwayHolidays(year)) dates.add(d);
    }
  }
  const free = available.free.map(
    (s) => [Date.parse(s.start), Date.parse(s.end)],
  );
  const before = (a.buffer_before ?? 0) + (a.travel_minutes ?? 0),
    after = (a.buffer_after ?? 0) + (a.travel_minutes ?? 0);
  const duration = a.duration_minutes ?? 30;
  const suggestions: Slot[] = [];
  let earliest = Date.parse(a.start!), index = 0;
  const local = (t: number) =>
    Temporal.Instant.fromEpochMilliseconds(t).toZonedDateTimeISO(zone).toString(
      { timeZoneName: "never" },
    );
  for (
    let date = first;
    Temporal.PlainDate.compare(date, last) <= 0;
    date = date.add({ days: 1 })
  ) {
    if (!days.includes(date.dayOfWeek) || dates.has(date.toString())) continue;
    const instant = (v: number) =>
      date.toZonedDateTime({
        timeZone: zone,
        plainTime: { hour: Math.floor(v / 60), minute: v % 60 },
      }).epochMilliseconds;
    const open = instant(start), close = instant(end);
    const pause = lunch && [instant(lunch[0]), instant(lunch[1])];
    for (let t = open; t < close; t += (a.step_minutes ?? 15) * minute) {
      const from = t - before * minute, to = t + (duration + after) * minute;
      if (
        from < open || from < earliest || to > close ||
        (pause && from < pause[1] && to > pause[0])
      ) continue;
      while (index < free.length && free[index][1] <= from) index++;
      if (index === free.length) break;
      if (from < free[index][0] || to > free[index][1]) continue;
      suggestions.push({ start: local(t), end: local(t + duration * minute) });
      earliest = to;
      if (suggestions.length >= (a.limit ?? 3)) break;
    }
    if (suggestions.length >= (a.limit ?? 3)) break;
  }
  return {
    suggestions,
    time_zone: zone,
    duration_minutes: duration,
    calendar_count: available.calendar_count,
  };
}

// Count conflicting proposed occurrences, never reveal another event's details.
// Re-check the exact busy intervals on confirmation, including permission revisions.
export async function conflicts(
  a: Input,
  occurrences: Slot[],
  sources: {
    ref: string;
    revision: string;
    read: (window: Input) => Promise<Entry[]>;
  }[],
) {
  requireValid(
    occurrences.length && occurrences.length <= 365,
    "Invalid conflict window.",
  );
  const start = Date.parse(occurrences[0].start),
    cutoff = start + 31 * 86400000;
  const end = Math.min(
    cutoff,
    Math.max(...occurrences.map((o) => Date.parse(o.end))),
  );
  requireValid(
    Number.isFinite(start) && end > start && sources.length > 0,
    "Invalid conflict window.",
  );
  const times = occurrences.map((o) => [Date.parse(o.start), Date.parse(o.end)])
    .filter(([s]) => s < end);
  const blocked = new Set<number>(), snapshot: string[] = [];
  for (let offset = 0; offset < sources.length; offset += 3) {
    await Promise.all(
      sources.slice(offset, offset + 3).map(async ({ ref, revision, read }) => {
        const entries = await read({
          calendar_id: ref,
          start: new Date(start).toISOString(),
          end: new Date(end).toISOString(),
          time_zone: a.time_zone,
        });
        requireValid(
          entries.length <= 500,
          "Too many events to verify conflicts.",
        );
        snapshot.push(JSON.stringify([ref, revision]));
        for (const entry of entries) {
          if (!entry.busy) continue;
          if (
            ref === a.calendar_id && entry.event_id === a.event_id &&
            (!a.occurrence_id || entry.occurrence_id === a.occurrence_id ||
              (a.future && entry.occurrence_id &&
                entry.occurrence_id >= a.occurrence_id))
          ) continue;
          const f = Date.parse(entry.start), t = Date.parse(entry.end);
          requireValid(
            Number.isFinite(f) && t > f,
            "Incomplete calendar data.",
          );
          let collision = false;
          times.forEach(([s, e], i) => {
            if (f < e && t > s) {
              blocked.add(i);
              collision = true;
            }
          });
          if (collision) snapshot.push(JSON.stringify([ref, f, t]));
        }
      }),
    );
  }
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(snapshot.sort())),
  );
  return {
    fingerprint: Array.from(new Uint8Array(digest)).join("."),
    summary: {
      count: blocked.size,
      calendar_count: sources.length,
      partial: occurrences.some((o) => Date.parse(o.end) > cutoff),
    },
  };
}
