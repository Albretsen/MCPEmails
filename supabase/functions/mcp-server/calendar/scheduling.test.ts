import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Entry, type Input, validate } from "./model.ts";
import { conflicts, findTimes } from "./scheduling.ts";
import { norwayHolidays } from "./holidays.ts";
const range = {
  calendar_id: "test",
  start: "2027-03-26T00:00:00Z",
  end: "2027-03-30T18:00:00Z",
  time_zone: "Europe/Oslo",
};
const find = (a: Input) =>
  findTimes(a, {
    calendar_count: 2,
    free: [a] as { start: string; end: string }[],
  }).suggestions;
Deno.test("find times uses local working hours across DST and skips holidays, breaks and travel", () => {
  const args = {
    ...range,
    work_end: "13:00",
    lunch_start: "10:30",
    lunch_end: "11:30",
    travel_minutes: 15,
    buffer_before: 15,
    buffer_after: 15,
    duration_minutes: 30,
    skip_norwegian_holidays: true,
  };
  validate("find_times", args);
  const candidates = find(args);
  assertEquals(candidates.map((x) => x.start), [
    "2027-03-30T09:30:00+02:00",
    "2027-03-30T12:00:00+02:00",
  ]);
  assertEquals(find({ ...args, avoid_dates: ["2027-03-30"] }), []);
  assertEquals(
    find({ ...args, skip_norwegian_holidays: false })[0].start,
    "2027-03-26T09:30:00+01:00",
  );
  assert(norwayHolidays(2026).includes("2026-05-14"));
  assertEquals(
    norwayHolidays(2027).filter((x) => x === "2027-05-17").length,
    1,
  );
});
Deno.test("find times rejects invalid preferences and does not bridge a busy period", () => {
  for (
    const p of [
      { working_days: [0] },
      { work_end: "08:00" },
      { lunch_start: "09:00" },
      { buffer_before: -1 },
      { step_minutes: 0 },
      { avoid_dates: ["2026-02-30"] },
      { duration_minutes: 0 },
      { limit: 100 },
    ]
  ) {
    assertThrows(() => validate("find_times", { ...range, ...p } as Input));
  }
  assertThrows(() =>
    validate("create", {
      ...range,
      title: "test",
      check_calendar_ids: ["test"],
    })
  );
  const shares = findTimes({ ...range, duration_minutes: 45 }, {
    calendar_count: 2,
    free: [{ start: "2027-03-26T08:00:00Z", end: "2027-03-26T08:30:00Z" }, {
      start: "2027-03-26T08:40:00Z",
      end: "2027-03-26T09:15:00Z",
    }],
  });
  assertEquals(shares.suggestions, []);
});
Deno.test("conflict preview excludes the moved event, checks siblings and detects changes privately", async () => {
  const s = { start: "2027-04-07T10:00:00Z", end: "2027-04-07T10:45:00Z" };
  const entry: Entry = {
    ...s,
    attendees: ["private@fixture.test"],
    event_id: "existing",
    title: "Private",
    busy: true,
    occurrence_id: "first",
  };
  const args = { ...range, ...s, event_id: "existing", occurrence_id: "first" };
  const source = (rows: Entry[], ref = "test") => ({
    ref,
    revision: "one",
    read: () => Promise.resolve(rows),
  });
  const before = await conflicts(args, [s], [source([entry])]);
  assertEquals(before.summary.count, 0);
  const after = await conflicts(args, [s], [
    source([entry, { ...entry, occurrence_id: "second" }]),
  ]);
  assertEquals(after.summary.count, 1);
  const other = await conflicts(args, [s], [
    source([entry]),
    source([entry], "second"),
  ]);
  assertEquals(other.summary.count, 1);
  assert(!JSON.stringify(other).includes("private"));
  assert(other.fingerprint !== after.fingerprint);
  assertEquals(
    (await conflicts(args, [s, {
      start: "2028-01-01T00:00Z",
      end: "2028-01-01T01:00Z",
    }], [source([])])).summary.partial,
    true,
  );
  await assertRejects(() =>
    conflicts(args, [s], [{
      ...source([]),
      read: () => Promise.reject(Error()),
    }])
  );
});
