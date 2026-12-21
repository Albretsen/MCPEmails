import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  allowedTools,
  authorize,
  combinedAvailability,
  level,
} from "./access.ts";
import { availabilityIds, type Entry, type Input, validate } from "./model.ts";
const grant = {
  id: "a",
  calendar_grants: {
    private: "off",
    family: "availability",
    work: "read",
    personal: "write",
  },
  can_write: true,
  grant_revision: "version",
};
const range: Input = {
  calendar_id: "a:work",
  start: "2027-03-28T00:00:00Z",
  end: "2027-03-28T04:00:00Z",
  time_zone: "Europe/Oslo",
};
Deno.test("calendar rights are per connection, independent of mail and deny unknown calendars", () => {
  assertEquals(allowedTools([], ["read:email", "send:email"]), []);
  assertEquals(
    allowedTools([{ ...grant, calendar_grants: {} }], [
      "read:email",
      "send:email",
    ]),
    [],
  );
  assertEquals(
    allowedTools([{ ...grant, calendar_grants: { a: "availability" } }], [
      "read:email",
      "send:email",
    ]).map((t) => t.name),
    ["calendar_list", "calendar_availability", "calendar_find_times"],
  );
  const names = allowedTools([grant], []).map((t) => t.name);
  assert(names.includes("calendar_confirm"));
  assert(!names.includes("calendar_from_email"));
  assert(
    allowedTools([grant], ["read:email"]).some((t) =>
      t.name === "calendar_from_email"
    ),
  );
  assertEquals(authorize([grant], "a:personal", "confirm").id, "personal");
  for (
    const ref of [
      "a:private",
      "a:new",
      "b:personal",
      "a:constructor",
      "a:__proto__",
    ]
  ) assertThrows(() => authorize([grant], ref, "availability"));
  for (
    const action of [
      "events",
      "from_email",
      "prepare",
      "rsvp",
      "update",
      "reschedule",
      "confirm",
      "create",
      "cancel",
    ]
  ) assertThrows(() => authorize([grant], "a:family", action));
  assertThrows(() => authorize([grant], "a:work", "create"));
  assertThrows(() =>
    authorize([{ ...grant, can_write: false }], "a:personal", "create")
  );
  assertEquals(level(grant, "family"), 1);
});
Deno.test("combined availability enforces one selector, valid windows, and distinct IDs", () => {
  validate("availability", range);
  assertEquals(availabilityIds(range), ["a:work"]);
  const { calendar_id: _, ...rest } = range;
  for (
    const ids of [
      [],
      ["a", "a"],
      Array.from({ length: 13 }, (_, i) => String(i)),
      [""],
    ]
  ) {
    assertThrows(() =>
      availabilityIds({ ...rest, calendar_ids: ids } as Input)
    );
  }
  assertThrows(() => availabilityIds({ ...range, calendar_ids: ["b"] }));
});
Deno.test("combined availability merges overlapping accounts across DST and never returns metadata", async () => {
  const event = (hour: number): Entry => ({
    start: "2027-03-28T0" + hour + ":00:00Z",
    end: "2027-03-28T0" + (hour + 2) + ":00:00Z",
    title: "Private",
    event_id: "Secret",
    attendees: ["hidden@example.com"],
    busy: true,
  });
  const result = await combinedAvailability(
    ["work", "personal"],
    range,
    async (id) => [event(id === "work" ? 0 : 1)],
  );
  assertEquals(result, {
    calendar_count: 2,
    available: false,
    busy: [{
      start: "2027-03-28T01:00:00+01:00",
      end: "2027-03-28T05:00:00+02:00",
    }],
    free: [{
      start: "2027-03-28T05:00:00+02:00",
      end: "2027-03-28T06:00:00+02:00",
    }],
  });
  await assertRejects(() =>
    combinedAvailability(
      ["work", "broken"],
      range,
      (id) =>
        id === "broken" ? Promise.reject(new Error()) : Promise.resolve([]),
    )
  );
});
