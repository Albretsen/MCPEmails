import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  availability,
  calendarTools,
  type Input,
  validate,
  zoned,
} from "./model.ts";
import { dav, davBody, davPath, parseDav } from "./dav.ts";
import { graph, graphBody } from "./graph.ts";
const input: Input = {
  calendar_id: "one",
  title: "Review, design; 100%",
  start: "2027-03-27T09:00:00Z",
  end: "2027-03-27T10:00:00Z",
  time_zone: "Europe/Oslo",
  attendees: ["guest@example.com"],
  frequency: "weekly",
  count: 4,
};
Deno.test("calendar schemas separate reads from reviewed writes", () => {
  assertEquals(
    calendarTools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name),
    [
      "calendar_list",
      "calendar_events",
      "calendar_availability",
      "calendar_from_email",
      "calendar_find_times",
      "calendar_prepare",
    ],
  );
  for (const t of calendarTools.filter((t) => !t.annotations.readOnlyHint)) {
    assert(t.annotations.destructiveHint);
    assertEquals(t.requiredScope, "write:calendar");
  }
  // Reading one's own calendar reaches nobody else. A change can, by invitation.
  for (const t of calendarTools) {
    assertEquals(t.annotations.openWorldHint, !t.annotations.readOnlyHint, t.name);
  }
  validate("list", undefined);
  assertThrows(() => validate("create", undefined));
  assertThrows(() => validate("confirm", { ...input, review_id: "x" }));
});
Deno.test("calendar input rejects ambiguous windows, unknown zones and malformed guests", () => {
  validate("create", input);
  for (const conference of ["none", "auto", "teams", "google_meet"] as const) {
    validate("create", { ...input, conference });
  }
  for (
    const patch of [
      { end: input.start },
      { start: "2027-03-27T09:00" },
      { time_zone: "bad" },
      { end: "2028-01-01T00:00:00Z" },
      { attendees: ["a@b.com\nATTENDEE:evil"] },
      { count: 500 },
      { title: "x\r\nATTENDEE:evil" },
    ]
  ) assertThrows(() => validate("create", { ...input, ...patch }));
});
Deno.test("free busy merges overlaps and clips to the requested window", () => {
  const event = (start: string, end: string, busy = true) => ({
    event_id: "i",
    title: "t",
    attendees: [],
    start: "2027-03-27T" + start + ":00Z",
    end: "2027-03-27T" + end + ":00Z",
    busy,
  });
  const result = availability([
    event("09:10", "09:45"),
    event("08:30", "09:30"),
    event("09:50", "10:40"),
    event("09:00", "10:00", false),
  ], input);
  assertEquals(result.free, [{
    start: "2027-03-27T09:45:00.000Z",
    end: "2027-03-27T09:50:00.000Z",
  }]);
  assertEquals(result.busy.length, 2);
  assertEquals(availability([], input).available, true);
});
Deno.test("CalDAV roundtrip preserves times, escaped content, guests and recurrence across DST", () => {
  const text = davBody("owner@example.com", "create", {
    ...input,
    description: "line\nATTENDEE:someone",
  });
  const { entries: [e], doc } = parseDav(text, "event", "guest@example.com");
  assertEquals(e.title, input.title);
  assertEquals(e.attendees, input.attendees);
  assert(e.invitation);
  assertEquals(Date.parse(e.start), Date.parse(input.start!));
  assert(e.recurrence?.includes("COUNT=4"));
  assertEquals(zoned(e.start, input.time_zone).add({ weeks: 1 }).hour, 10);
  const next = davBody("guest@example.com", "rsvp", {
    calendar_id: "one",
    response: "tentative",
  }, doc);
  assertEquals(
    parseDav(next, "event", "guest@example.com").entries[0].response,
    "TENTATIVE",
  );
  assertThrows(() => davBody("other@example.com", "rsvp", input, doc));
});
Deno.test("CalDAV refuses credential redirects and unsupported hosts", () => {
  for (
    const path of [
      "//example.com",
      "https://elsewhere.invalid/test",
      "/path%2Fother",
      "/calendar?x=1",
    ]
  ) assertThrows(() => davPath(path, "https://cdav.migadu.com"));
  assertThrows(() => dav("example.com", "user", "password"));
});
Deno.test("Graph maps local wall time and bounded series", () => {
  const body = graphBody(input);
  assertEquals(body.start, {
    dateTime: "2027-03-27T10:00:00",
    timeZone: "Europe/Oslo",
  });
  assertEquals(body.recurrence?.pattern.daysOfWeek, ["saturday"]);
  assert(body.recurrence && "numberOfOccurrences" in body.recurrence.range);
  assertEquals(body.recurrence.range.numberOfOccurrences, 4);
  assertEquals(body.attendees?.[0].emailAddress.address, "guest@example.com");
});
Deno.test("Graph follows same-origin pages and sends conditional meeting actions", async () => {
  const original = globalThis.fetch;
  const requests: Request[] = [];
  let result: unknown = {};
  try {
    globalThis.fetch = (url, init) => {
      requests.push(new Request(url, init));
      return Promise.resolve(Response.json(result));
    };
    const p = graph("fixture");
    result = { value: [], "@odata.nextLink": "https://example.com/" };
    await assertRejects(() => p.list());
    assertEquals(requests.length, 1);
    result = { value: [{ id: "a", name: "Test", canEdit: false }] };
    assertEquals((await p.list())[0].writable, false);
    const prior = {
      version: '"v1"',
      event_id: "a",
      title: "old",
      attendees: [],
      busy: true,
      start: input.start!,
      end: input.end!,
    };
    for (
      const [action, method] of [
        ["create", "POST"],
        ["update", "PATCH"],
        ["reschedule", "PATCH"],
        ["cancel", "DELETE"],
        ["rsvp", "POST"],
      ]
    ) {
      await p.write("calendar", action, {
        ...input,
        event_id: "a",
        response: "tentative",
      }, prior);
      const req = requests.at(-1)!;
      assertEquals(req.method, method);
      if (action !== "create") {
        assertEquals(req.headers.get("If-Match"), prior.version);
      }
      if (action === "rsvp") assert(req.url.endsWith("/tentativelyAccept"));
    }
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("A stored DAV RSVP can still report a scheduling failure", async () => {
  const original = globalThis.fetch;
  let saved = false;
  const doc = davBody("organizer@example.com", "create", input);
  const id = "/calendar/invite.ics";
  const provider = dav("cdav.migadu.com", "guest@example.com", "fixture");
  try {
    globalThis.fetch = async (_url, init) => {
      if (init?.method === "PUT") {
        saved = true;
        return new Response(null, { status: 204 });
      }
      return new Response(
        saved
          ? doc.replace("ORGANIZER:", "ORGANIZER;SCHEDULE-STATUS=5.0:")
          : doc,
        { headers: { etag: '"test"' } },
      );
    };
    const before = await provider.get("/calendar/", id);
    const result = await provider.write("/calendar/", "rsvp", {
      calendar_id: "account",
      event_id: id,
      response: "accept",
    }, before) as { notification: string; schedule_status: string };
    assert(saved);
    assertEquals(result.notification, "failed");
    assertEquals(result.schedule_status, "5.0");
  } finally {
    globalThis.fetch = original;
  }
});
