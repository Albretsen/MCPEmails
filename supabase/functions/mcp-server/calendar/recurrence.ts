import { Temporal } from "npm:@js-temporal/polyfill@0.5.1";
import {
  CalendarError,
  type Entry,
  type Input,
  requireValid,
  zoned,
} from "./model.ts";
import { norwayHolidays } from "./holidays.ts";

import {
  datePattern,
  frequencyNames,
  weekdayNames,
  weekdays,
} from "./recurrence-schema.ts";
function parsePattern(a: Input) {
  if (a.recurrence_text === undefined) return;
  requireValid(
    typeof a.recurrence_text === "string" && a.recurrence_text.length <= 180 &&
      [a.frequency, a.interval, a.weekdays, a.count, a.until].every((x) =>
        x === undefined
      ),
    "Choose recurrence_text or structured recurrence fields.",
  );
  const pattern = a.recurrence_text.trim().toLowerCase().replace(/\s+/g, " ");
  const m = pattern.match(
    /^(.+?) (?:for (\d{1,3}) (?:occurrences|times)|(?:until|through) (\d{4}-\d{2}-\d{2}))$/,
  );
  requireValid(
    m,
    "Use a bounded recurrence, e.g. every Monday and Wednesday for 10 occurrences.",
  );
  const rule = m[1].match(/^(?:every (?:(other|\d{1,2}) )?)?(.+)$/)!;
  if (rule[1]) a.interval = rule[1] === "other" ? 2 : Number(rule[1]);
  const name = rule[2].replace(/s$/, "");
  const index = ["day", "week", "month", "year"].indexOf(name);
  if (index >= 0) a.frequency = frequencyNames[index];
  else if (frequencyNames.some((x) => x === name)) {
    a.frequency = name as Input["frequency"];
  } else {
    a.frequency = "weekly";
    a.weekdays = name === "weekday"
      ? weekdays.slice(0, 5)
      : rule[2].split(/, *(?:and )?| and /).map((day) => {
        const number = weekdayNames.indexOf(day.replace(/s$/, ""));
        requireValid(
          number >= 0,
          "Use structured recurrence fields for this pattern.",
        );
        return weekdays[number];
      });
  }
  if (m[2]) a.count = Number(m[2]);
  else a.until = m[3];
  // Only the normalized, previewable rule is stored and later confirmed.
  delete a.recurrence_text;
}

export function plain(value: string) {
  try {
    if (typeof value === "string" && new RegExp(datePattern).test(value)) {
      const d = Temporal.PlainDate.from(value);
      if (d.year > 0) return d;
    }
  } catch { /* one error for malformed or nonexistent dates */ }
  throw new CalendarError(
    "Use valid local calendar dates in YYYY-MM-DD format.",
  );
}

export function eventTime(value: string, a: Input) {
  if (!a.all_day) return zoned(value, a.time_zone);
  const day = plain(value);
  try {
    const t = day.toZonedDateTime(a.time_zone ?? "UTC");
    if (t.toPlainDate().equals(day)) return t;
  } catch { /* invalid zone */ }
  throw new CalendarError("Use an existing calendar day and IANA time zone.");
}

type DateOnly = Temporal.PlainDate;
type Slot = { start: string; end: string };
function localDates(a: Input): DateOnly[] {
  const first = eventTime(a.start!, a).toPlainDate();
  if (!a.frequency) return [first];
  const through = a.until !== undefined ? plain(a.until) : undefined;
  const interval = a.interval ?? 1;
  const limit = a.count ?? 365;
  const wanted =
    a.weekdays?.map((day) => weekdays.indexOf(day) + 1).sort((x, y) => x - y) ??
      [first.dayOfWeek];
  requireValid(
    wanted.includes(first.dayOfWeek),
    "The first date must match one of the selected weekdays.",
  );
  const dates: DateOnly[] = [];
  // Restrict to bounded periods even for invalid or sparse leap/month-end rules.
  for (let period = 0; period < 4096; period++) {
    const offset = period * interval;
    const anchor = a.frequency === "weekly"
      ? first.add({ weeks: offset }).subtract({ days: first.dayOfWeek - 1 })
      : a.frequency === "daily"
      ? first.add({ days: offset })
      : a.frequency === "monthly"
      ? first.add({ months: offset })
      : first.add({ years: offset });
    if (through && Temporal.PlainDate.compare(anchor, through) > 0) {
      return dates;
    }
    // RFC 5545 skips impossible dates instead of clamping to the last day.
    if (
      (a.frequency === "monthly" || a.frequency === "yearly") &&
      anchor.day !== first.day
    ) continue;
    for (const weekday of a.frequency === "weekly" ? wanted : [1]) {
      const d = anchor.add({ days: weekday - 1 });
      if (Temporal.PlainDate.compare(d, first) < 0) continue;
      if (through && Temporal.PlainDate.compare(d, through) > 0) return dates;
      requireValid(
        d.year <= 9999 && dates.length < 365,
        "Limit recurrence to 365 occurrences ending by year 9999.",
      );
      dates.push(d);
      if (a.count !== undefined && dates.length === limit) return dates;
    }
  }
  throw new CalendarError("Recurrence exceeds the supported date range.");
}

function slotBuilder(a: Input) {
  const start = eventTime(a.start!, a), end = eventTime(a.end!, a);
  return (day: DateOnly): Slot => {
    if (day.equals(start.toPlainDate())) {
      return {
        start: start.toInstant().toString(),
        end: end.toInstant().toString(),
      };
    }
    const shift = start.toPlainDate().until(day).days;
    const move = (t: Temporal.ZonedDateTime) => {
      const local = t.toPlainDateTime().add({ days: shift });
      try {
        return local.toZonedDateTime(t.timeZoneId, { disambiguation: "reject" })
          .toInstant().toString();
      } catch {
        throw new CalendarError(
          "A recurrence crosses an ambiguous or missing local time. Choose a different time.",
        );
      }
    };
    const slot = { start: move(start), end: move(end) };
    // RRULE + DTEND has an exact elapsed duration for timed events. Do not
    // preview a nominal wall-time duration which is different on the server.
    requireValid(
      a.all_day ||
        Date.parse(slot.end) - Date.parse(slot.start) ===
          end.epochMilliseconds - start.epochMilliseconds,
      "A clock change alters the meeting duration. Choose different start and end times.",
    );
    return slot;
  };
}

export function expandEvent(a: Input, before?: Entry): Slot[] {
  const excluded = new Set(a.exclude_dates);
  const slotOn = slotBuilder(a);
  if (a.future) {
    const list = before?.future_instances;
    requireValid(
      list?.length,
      "Refresh the CalDAV series before moving future instances.",
    );
    const first = eventTime(a.start!, a).toPlainDate();
    return list.map((x) => slotOn(first.add({ days: x.day_offset })));
  }
  return localDates(a).filter((d) => !excluded.has(d.toString())).map(slotOn);
}

export function normalizeEvent(a: Input) {
  parsePattern(a);
  if (a.all_day !== undefined) {
    requireValid(typeof a.all_day === "boolean", "all_day must be boolean.");
  }
  if (a.future !== undefined) {
    requireValid(
      typeof a.future === "boolean" && (!a.future || !!a.occurrence_id),
      "Specify the exact occurrence_id to edit this and later instances.",
    );
  }
  if (a.exclude_norwegian_holidays !== undefined) {
    requireValid(
      typeof a.exclude_norwegian_holidays === "boolean",
      "Holiday exclusion must be boolean.",
    );
  }
  if (a.all_day) {
    const days = plain(a.start!).until(plain(a.end!)).days;
    requireValid(
      days > 0 && days <= 31,
      "All-day end is exclusive. Use 1 to 31 days.",
    );
    eventTime(a.start!, a);
    eventTime(a.end!, a);
  }
  if (
    [
      a.frequency,
      a.count,
      a.until,
      a.interval,
      a.weekdays,
      a.exclude_dates,
      a.exclude_norwegian_holidays,
    ].every((x) => x === undefined)
  ) return;
  requireValid(
    a.frequency && frequencyNames.includes(a.frequency) && a.start && a.end &&
      (a.count !== undefined) !== (a.until !== undefined) &&
      (a.count === undefined ||
        Number.isInteger(a.count) && a.count >= 2 && a.count <= 365) &&
      (a.interval === undefined ||
        Number.isInteger(a.interval) && a.interval >= 1 && a.interval <= 30),
    "Provide frequency and either count (2–365) or an inclusive end date. Interval must be 1–30.",
  );
  if (a.weekdays !== undefined) {
    requireValid(
      a.frequency === "weekly" && Array.isArray(a.weekdays) &&
        a.weekdays.length > 0 &&
        new Set(a.weekdays).size === a.weekdays.length &&
        a.weekdays.every((d) => weekdays.includes(d)),
      "Specify unique weekly weekdays MO through SU.",
    );
  }
  if (!a.all_day) {
    const start = eventTime(a.start, a);
    requireValid(
      !start.millisecond && !start.microsecond && !start.nanosecond,
      "Recurring meetings require a start on a whole second.",
    );
  }
  const dates = localDates(a);
  requireValid(
    dates.length >= 2,
    "The series must include at least two scheduled dates.",
  );
  if (a.exclude_dates !== undefined) {
    requireValid(
      Array.isArray(a.exclude_dates) && a.exclude_dates.length > 0 &&
        a.exclude_dates.length <= 365 &&
        new Set(a.exclude_dates).size === a.exclude_dates.length,
      "Supply distinct dates to skip.",
    );
    a.exclude_dates.forEach(plain);
  }
  const skips = new Set(a.exclude_dates);
  const actual = new Set(dates.map((d) => d.toString()));
  requireValid(
    [...skips].every((s) => actual.has(s)),
    "Exclude only dates that occur in this series.",
  );
  if (a.exclude_norwegian_holidays) {
    for (const year of new Set(dates.map((d) => d.year))) {
      for (const d of norwayHolidays(year)) {
        if (actual.has(d)) skips.add(d);
      }
    }
  }
  requireValid(
    skips.size < dates.length,
    "At least one occurrence must remain.",
  );
  if (skips.size) a.exclude_dates = Array.from(skips).sort();
  // Detect ambiguous transitions before asking for approval.
  const slotOn = slotBuilder(a);
  for (const d of dates) slotOn(d);
}

const compact = (s: string) => s.replace(/[-:]/g, "");
export function rule(a: Input) {
  const bound = a.until
    ? (a.all_day ? compact(a.until) : compact(
      plain(a.until).add({ days: 1 }).toZonedDateTime(a.time_zone ?? "UTC")
        .subtract({ seconds: 1 }).toInstant().toString(),
    ))
    : undefined;
  return "FREQ=" + a.frequency!.toUpperCase() + ";INTERVAL=" +
    (a.interval ?? 1) + (a.weekdays ? ";BYDAY=" + a.weekdays.join(",") : "") +
    (bound ? ";UNTIL=" + bound : ";COUNT=" + a.count);
}
export function skips(a: Input) {
  if (!a.exclude_dates?.length) return [];
  const slotOn = slotBuilder(a);
  return a.exclude_dates.map((day) =>
    a.all_day ? day : slotOn(plain(day)).start
  );
}
export function googleRules(a: Input) {
  return [
    "RRULE:" + rule(a),
    ...skips(a).map((v) =>
      (a.all_day ? "EXDATE;VALUE=DATE:" : "EXDATE:") + compact(v)
    ),
  ];
}

export function checkProviderEvent(
  provider: string,
  action: string,
  args: Input,
  before?: Entry,
) {
  if (args.future) {
    requireValid(
      provider === "caldav" && args.occurrence_id &&
        before?.future_instances?.length,
      "Future edits require a simple bounded CalDAV series.",
    );
    if (action === "reschedule") expandEvent(args, before);
  }
  if (provider === "graph") {
    requireValid(
      !args.exclude_dates?.length,
      "Outlook cannot atomically skip these dates. Remove exclusions or use CalDAV or Google.",
    );
    requireValid(
      !(args.description !== undefined && before?.join_url),
      "Edit online meeting descriptions in Outlook to preserve the join link.",
    );
    if (args.frequency === "monthly" || args.frequency === "yearly") {
      const start = eventTime(args.start!, args);
      requireValid(
        args.frequency === "monthly"
          ? start.day <= 28
          : !(start.month === 2 && start.day === 29),
        "Choose a stable Outlook day for month-end or leap-year meetings.",
      );
    }
  }
}
