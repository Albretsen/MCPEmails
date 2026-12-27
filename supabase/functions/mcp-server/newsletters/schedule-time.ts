/**
 * Send times. A newsletter goes out on a quarter hour, never rounded without
 * saying so, and every time is shown with its weekday and zone. Pure.
 */
import { DECIDE_BEFORE_MS, EARLIEST_MS, QUARTER_MS } from "./contract.ts";

/** Nobody plans further ahead than this, and a typo in the year should not pass. */
const FURTHEST_MS = 366 * 24 * 60 * 60_000;

export type TimeAnswer =
  | { ok: true; at: Date }
  | { ok: false; code: "bad_time" | "not_quarter" | "too_soon" | "too_far"; suggestions: string[] };

/** The first quarter hour that can still be approved. */
export function earliestSendTime(now: Date): Date {
  return new Date(Math.ceil((now.getTime() + EARLIEST_MS) / QUARTER_MS) * QUARTER_MS);
}

/**
 * Reads a send time that a model or a form wrote. It must carry its offset:
 * "09:00" without one is right in one country and wrong in the next.
 */
export function parseSendTime(value: unknown, now: Date, zone: string): TimeAnswer {
  const earliest = earliestSendTime(now);
  const no = (code: "bad_time" | "not_quarter" | "too_soon" | "too_far", dates: Date[]): TimeAnswer => ({
    ok: false, code, suggestions: dates.map((d) => zonedIso(d, zone)),
  });
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) {
    return no("bad_time", [earliest]);
  }
  const at = new Date(value.trim().replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  // Date accepts 31 February and moves it on; the written day must survive.
  const written = value.trim().slice(0, 10);
  if (Number.isNaN(at.getTime()) || new Date(`${written}T00:00:00Z`).toISOString().slice(0, 10) !== written) {
    return no("bad_time", [earliest]);
  }
  if (at.getTime() % QUARTER_MS !== 0) {
    const before = new Date(Math.floor(at.getTime() / QUARTER_MS) * QUARTER_MS);
    const after = new Date(before.getTime() + QUARTER_MS);
    return no("not_quarter", [before, after].filter((d) => d >= earliest));
  }
  if (at < earliest) return no("too_soon", [earliest]);
  if (at.getTime() - now.getTime() > FURTHEST_MS) return no("too_far", []);
  return { ok: true, at };
}

/** When a request for this send time closes. After it, nothing is sent. */
export function decideBy(sendAt: Date): Date {
  return new Date(sendAt.getTime() - DECIDE_BEFORE_MS);
}

export function validZone(zone: string | null | undefined): string | null {
  if (!zone) return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone ? zone : null;
  } catch {
    return null;
  }
}

function parts(at: Date, zone: string): Record<string, string> {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  return Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]));
}

/** `2027-01-08T09:00:00+01:00`: the moment, written the way it is in that zone. */
export function zonedIso(at: Date, zone: string): string {
  const p = parts(at, zone);
  const local = `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
  const minutes = Math.round((Date.parse(`${local}Z`) - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${local}${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** `Friday 8 January 2027, 09:00 (Europe/Oslo)`. English: the tools and the card. */
export function timeLabel(at: Date, zone: string): string {
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(at).replace(",", "");
  const p = parts(at, zone);
  return `${day}, ${p.hour}:${p.minute} (${zone})`;
}

/**
 * The moment a wall-clock time stands for in a zone, for the date and time
 * fields on the approval page. Null when that time does not exist there (the
 * hour skipped in spring). Of an hour that comes twice, the first is meant.
 */
export function fromWallClock(date: string, time: string, zone: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(wall)) return null;
  // Offsets run from -12 to +14 hours; trying each candidate the zone really
  // uses around that day is exact where arithmetic on one offset is not.
  const offsets = new Set<number>();
  for (const hours of [-26, -14, 0, 12, 26]) {
    const at = new Date(wall + hours * 3_600_000);
    offsets.add(Date.parse(zonedIso(at, zone).slice(0, 19) + "Z") - Math.floor(at.getTime() / 1000) * 1000);
  }
  const matches = [...offsets].map((o) => new Date(wall - o))
    .filter((at) => zonedIso(at, zone).slice(0, 16) === `${date}T${time}`)
    .sort((a, b) => a.getTime() - b.getTime());
  return matches[0] ?? null;
}
