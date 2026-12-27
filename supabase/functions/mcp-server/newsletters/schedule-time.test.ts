import { assertEquals } from "jsr:@std/assert@1";
import { decideBy, earliestSendTime, fromWallClock, parseSendTime, timeLabel, validZone, zonedIso } from "./schedule-time.ts";

const now = new Date("2026-12-26T13:05:00Z");
const oslo = "Europe/Oslo";

Deno.test("a time needs its offset, a real date and a quarter hour", () => {
  for (const bad of [undefined, 7, "", "tomorrow", "2027-01-08", "2027-01-08T09:00:00", "2027-02-31T09:00:00+01:00"]) {
    const answer = parseSendTime(bad, now, oslo);
    assertEquals(answer.ok ? "ok" : answer.code, "bad_time", String(bad));
  }
  const off = parseSendTime("2027-01-08T09:10:00+01:00", now, oslo);
  assertEquals(off, {
    ok: false, code: "not_quarter", suggestions: ["2027-01-08T09:00:00+01:00", "2027-01-08T09:15:00+01:00"],
  });
  assertEquals(parseSendTime("2027-01-08T09:00:00+01:00", now, oslo), { ok: true, at: new Date("2027-01-08T08:00:00Z") });
  assertEquals(parseSendTime("2027-01-08T09:00+0100", now, oslo), { ok: true, at: new Date("2027-01-08T08:00:00Z") });
  assertEquals(parseSendTime("2027-01-08T08:00:00Z", now, oslo), { ok: true, at: new Date("2027-01-08T08:00:00Z") });
});

Deno.test("the past and the next few minutes are refused with the first time that works", () => {
  assertEquals(earliestSendTime(now).toISOString(), "2026-12-26T13:30:00.000Z");
  assertEquals(earliestSendTime(new Date("2026-12-26T13:00:00Z")).toISOString(), "2026-12-26T13:15:00.000Z");
  for (const early of ["2026-12-01T09:00:00+01:00", "2026-12-26T14:15:00+01:00"]) {
    assertEquals(parseSendTime(early, now, oslo), {
      ok: false, code: "too_soon", suggestions: ["2026-12-26T14:30:00+01:00"],
    });
  }
  assertEquals(parseSendTime("2036-01-08T09:00:00+01:00", now, oslo), { ok: false, code: "too_far", suggestions: [] });
});

Deno.test("labels carry weekday, year and zone, in summer and winter", () => {
  assertEquals(timeLabel(new Date("2027-01-08T08:00:00Z"), oslo), "Friday 8 January 2027, 09:00 (Europe/Oslo)");
  assertEquals(timeLabel(new Date("2027-07-08T07:00:00Z"), oslo), "Thursday 8 July 2027, 09:00 (Europe/Oslo)");
  assertEquals(zonedIso(new Date("2027-07-08T07:00:00Z"), "America/New_York"), "2027-07-08T03:00:00-04:00");
  assertEquals(zonedIso(new Date("2027-07-08T07:00:00Z"), "Asia/Kolkata"), "2027-07-08T12:30:00+05:30");
  assertEquals(decideBy(new Date("2027-01-08T08:00:00Z")).toISOString(), "2027-01-08T07:50:00.000Z");
  assertEquals([validZone("Europe/Oslo"), validZone("Mars/Base"), validZone(null)], ["Europe/Oslo", null, null]);
});

Deno.test("clock changes: a skipped hour does not exist, a repeated one is the first", () => {
  // Oslo goes from 02:00 to 03:00 on 28 March 2027, and from 03:00 to 02:00 on 31 October 2027.
  assertEquals(fromWallClock("2027-03-28", "02:30", oslo), null);
  assertEquals(fromWallClock("2027-03-28", "03:00", oslo)?.toISOString(), "2027-03-28T01:00:00.000Z");
  assertEquals(fromWallClock("2027-10-31", "02:30", oslo)?.toISOString(), "2027-10-31T00:30:00.000Z");
  assertEquals(fromWallClock("2027-10-31", "03:00", oslo)?.toISOString(), "2027-10-31T02:00:00.000Z");
  assertEquals(fromWallClock("2027-01-08", "09:00", oslo)?.toISOString(), "2027-01-08T08:00:00.000Z");
  assertEquals(fromWallClock("2027-01-08", "09:00", "Pacific/Auckland")?.toISOString(), "2027-01-07T20:00:00.000Z");
  assertEquals(fromWallClock("2027-01-08", "9:00", oslo), null);
});
