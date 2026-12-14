import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CalendarError, type Input, validate } from "./model.ts";
import {
  checkProviderEvent,
  expandEvent,
  googleRules,
  rule,
} from "./recurrence.ts";
import { dav, davBody, futureSlots, parseDav } from "./dav.ts";
import { graphBody } from "./graph.ts";
import { google } from "./google.ts";

const calendar_id = "/work/";
const event_id = "/work/series.ics";
const user = "owner@example.com";
const series: Input = {
  calendar_id,
  title: "Team",
  start: "2027-03-22T09:00:00Z",
  end: "2027-03-22T10:00:00Z",
  time_zone: "Europe/Oslo",
};
const allDay: Input = {
  ...series,
  all_day: true,
  start: "2027-03-22",
  end: "2027-03-23",
};

Deno.test("structured and natural-language weekly rules preserve wall time, offsets and inclusive dates", () => {
  const a: Input = {
    ...series,
    recurrence_text: "Every other Monday and Wednesday for 4 occurrences",
  };
  validate("create", a);
  assertEquals(a.weekdays, ["MO", "WE"]);
  assertEquals(a.interval, 2);
  assertEquals(a.recurrence_text, undefined);
  assertEquals(expandEvent(a).map((s) => s.start), [
    "2027-03-22T09:00:00Z",
    "2027-03-24T09:00:00Z",
    "2027-04-05T08:00:00Z",
    "2027-04-07T08:00:00Z",
  ]);
  const b: Input = {
    ...series,
    recurrence_text: "every weekday until 2027-03-29",
  };
  validate("create", b);
  assertEquals(expandEvent(b).length, 6);
  assertEquals(
    rule(b),
    "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR;UNTIL=20270329T215959Z",
  );
  const graph = graphBody(b).recurrence!;
  assertEquals(graph.range.type, "endDate");
  assertEquals(graph.range.endDate, "2027-03-29");
  assertEquals(graph.pattern.daysOfWeek, [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
  ]);
});

Deno.test("Norwegian holidays and explicit skips are deduplicated and confined to actual occurrences", () => {
  const a: Input = {
    ...series,
    frequency: "daily",
    count: 9,
    exclude_dates: ["2027-03-23", "2027-03-25"],
    exclude_norwegian_holidays: true,
  };
  validate("create", a);
  validate("create", a);
  assertEquals(a.exclude_dates, [
    "2027-03-23",
    "2027-03-25",
    "2027-03-26",
    "2027-03-28",
    "2027-03-29",
  ]);
  assertEquals(expandEvent(a).length, 4);
  assert(googleRules(a).includes("EXDATE:20270329T080000Z"));
  assertThrows(() => checkProviderEvent("graph", "create", a), CalendarError);
  const body = davBody(user, "create", a);
  assert(body.includes("EXDATE;TZID=Europe/Oslo:20270329T100000"));
  const b: Input = {
    ...allDay,
    start: "2027-12-24",
    end: "2027-12-25",
    frequency: "daily",
    until: "2028-01-02",
    exclude_norwegian_holidays: true,
  };
  validate("create", b);
  assertEquals(b.exclude_dates, ["2027-12-25", "2027-12-26", "2028-01-01"]);
});

Deno.test("month-end recurrence skips short months and bounded input rejects ambiguous or invalid schedules", () => {
  const a: Input = {
    ...allDay,
    start: "2027-01-31",
    end: "2027-02-01",
    frequency: "monthly",
    count: 3,
  };
  validate("create", a);
  assertEquals(expandEvent(a).map((r) => r.start), [
    "2027-01-30T23:00:00Z",
    "2027-03-30T22:00:00Z",
    "2027-05-30T22:00:00Z",
  ]);
  assertThrows(() => checkProviderEvent("graph", "create", a), CalendarError);
  for (
    const extra of [
      { until: "2027-03-30" },
      { weekdays: ["TU"] },
      { weekdays: ["MO", "MO"] },
      { weekdays: ["XX"] },
      { count: 1 },
      { count: 366 },
      { interval: 0 },
      { exclude_dates: ["2027-03-23"] },
      { exclude_dates: ["2027-03-22", "2027-03-29"] },
      { recurrence_text: "every Monday for 3 times" },
    ]
  ) {
    assertThrows(() =>
      validate("create", {
        ...series,
        frequency: "weekly",
        count: 2,
        ...extra,
      }), CalendarError);
  }
  for (
    const extra of [
      { recurrence_text: "every week" },
      { recurrence_text: "probably Tuesday until 2027-03-30" },
      { all_day: true },
      { ...allDay, end: "2027-02-30" },
      { frequency: "daily" as const, until: "2030-01-01" },
      {
        frequency: "daily" as const,
        count: 3,
        start: "2027-03-27T01:30:00Z",
        end: "2027-03-27T02:30:00Z",
      },
    ]
  ) {
    assertThrows(
      () => validate("create", { ...series, ...extra }),
      CalendarError,
    );
  }
  assertThrows(
    () => validate("cancel", { calendar_id, event_id, future: true }),
    CalendarError,
  );
  assertThrows(
    () =>
      checkProviderEvent("google", "cancel", {
        calendar_id,
        event_id,
        future: true,
        occurrence_id: "2027-03-22",
      }),
    CalendarError,
  );
});

Deno.test("all-day recurrence emits native dates for Google and CalDAV and midnight for Outlook", async () => {
  const a: Input = {
    ...allDay,
    frequency: "weekly",
    weekdays: ["MO", "WE"],
    until: "2027-04-05",
    exclude_dates: ["2027-03-24"],
  };
  validate("create", a);
  const body = davBody(user, "create", a);
  assert(body.includes("DTSTART;VALUE=DATE:20270322"));
  assert(body.includes("DTEND;VALUE=DATE:20270323"));
  assert(body.includes("EXDATE;VALUE=DATE:20270324"));
  const { doc, entries: [base] } = parseDav(body, event_id, user);
  assert(base.all_day);
  const occurrence_id = "2027-03-29";
  const remaining = futureSlots(
    doc.getFirstSubcomponent("vevent")!,
    base,
    occurrence_id,
  );
  assertEquals(remaining.map((s) => s.day_offset), [0, 2, 7]);
  const moved = davBody(
    user,
    "reschedule",
    {
      calendar_id,
      event_id,
      occurrence_id,
      all_day: true,
      start: "2027-03-30",
      end: "2027-03-31",
    },
    doc,
    { ...base, occurrence_id, ...remaining[0] },
  );
  assert(moved.includes("RECURRENCE-ID;VALUE=DATE:20270329"));
  assert(moved.includes("DTSTART;VALUE=DATE:20270330"));
  assertEquals(
    parseDav(moved, event_id, user, "America/New_York").entries[1]
      .occurrence_id,
    occurrence_id,
  );
  const graph = graphBody(allDay);
  assert(graph.isAllDay);
  assertEquals(graph.start, {
    dateTime: "2027-03-22T00:00:00",
    timeZone: "Europe/Oslo",
  });
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      assertEquals(req.method, "POST");
      const body = await req.json();
      assertEquals(body.start, { date: a.start });
      assertEquals(body.end, { date: a.end });
      assertEquals(body.recurrence, [
        "RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE;UNTIL=20270405",
        "EXDATE;VALUE=DATE:20270324",
      ]);
      return Response.json({ id: "event" });
    };
    await google("test", true).write("shared@example.com", "create", a);
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("CalDAV future reschedule commits one guarded PUT, preserving earlier events, skips and original recurrence ids", async () => {
  const initial = davBody(user, "create", {
    ...series,
    frequency: "weekly",
    weekdays: ["MO", "WE"],
    until: "2027-04-07",
    exclude_dates: ["2027-03-31"],
  });
  const { entries: [base] } = parseDav(initial, event_id, user);
  const expanded = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:" + base.uid,
    "SUMMARY:Team",
    "DTSTART:20270324T090000Z",
    "DTEND:20270324T100000Z",
    "RECURRENCE-ID:20270324T090000Z",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const original = globalThis.fetch;
  let writes = 0, resource = initial;
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      if (req.method === "GET") {
        return new Response(resource, {
          headers: { etag: '"v' + writes + '"' },
        });
      }
      if (req.method === "REPORT") {
        return new Response(
          '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>' +
            event_id + "</d:href><d:propstat><d:prop><c:calendar-data>" +
            expanded +
            "</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>",
          { status: 207 },
        );
      }
      assertEquals(req.method, "PUT");
      assertEquals(req.headers.get("if-match"), '"v0"');
      writes++;
      resource = await req.text();
      return new Response(null, { status: 204 });
    };
    const provider = dav("cdav.migadu.com", user, "fixture");
    const occurrence_id = "2027-03-24T09:00:00.000Z";
    const prior = await provider.get(
      calendar_id,
      event_id,
      occurrence_id,
      true,
    );
    assertEquals(prior.future_instances?.map((s) => s.day_offset), [
      0,
      5,
      12,
      14,
    ]);
    const target = { calendar_id, event_id, occurrence_id, future: true };
    const updated = davBody(
      user,
      "update",
      { ...target, title: "Later title" },
      parseDav(initial, event_id, user).doc,
      prior,
    );
    assertEquals(
      parseDav(updated, event_id, user).entries.map((e) => e.title),
      ["Team", ...Array(4).fill("Later title")],
    );
    const cancelled = davBody(
      user,
      "cancel",
      target,
      parseDav(initial, event_id, user).doc,
      prior,
    );
    assertEquals(cancelled.match(/EXDATE/g)?.length, 5);
    const request = {
      ...target,
      start: "2027-03-24T11:00:00Z",
      end: "2027-03-24T12:00:00Z",
      time_zone: "Europe/Oslo",
    };
    await provider.write(calendar_id, "reschedule", request, prior);
    assertEquals(writes, 1);
    assertEquals(
      parseDav(resource, event_id, user).entries.map((e) => e.start),
      [
        "2027-03-22T09:00:00Z",
        "2027-03-24T11:00:00Z",
        "2027-03-29T10:00:00Z",
        "2027-04-05T10:00:00Z",
        "2027-04-07T10:00:00Z",
      ],
    );
    assert(resource.includes("RECURRENCE-ID;TZID=Europe/Oslo:20270329T100000"));
    await assertRejects(
      () => provider.get(calendar_id, event_id, occurrence_id, true),
      CalendarError,
      "overrides",
    );
    await assertRejects(
      () => provider.write(calendar_id, "cancel", target, prior),
      CalendarError,
      "changed",
    );
    assertEquals(writes, 1);
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("CalDAV refuses unsupported future edits and keeps all-day future changes date-only", () => {
  const initial = davBody(user, "create", {
    ...allDay,
    frequency: "daily",
    count: 35,
  });
  const parsed = parseDav(initial, event_id, user);
  const master = parsed.doc.getFirstSubcomponent("vevent")!;
  const base = parsed.entries[0];
  assertThrows(
    () => futureSlots(master, base, allDay.start!),
    CalendarError,
    "32",
  );
  const occurrence_id = "2027-04-23";
  const future_instances = futureSlots(master, base, occurrence_id);
  const body = davBody(
    user,
    "reschedule",
    {
      calendar_id,
      event_id,
      occurrence_id,
      future: true,
      all_day: true,
      start: "2027-04-24",
      end: "2027-04-25",
      time_zone: "Europe/Oslo",
    },
    parsed.doc,
    { ...base, occurrence_id, future_instances },
  );
  assertEquals(body.match(/RECURRENCE-ID;VALUE=DATE/g)?.length, 3);
  assert(body.includes("DTSTART;VALUE=DATE:20270426"));
  const complex = parseDav(
    initial.replace("FREQ=DAILY", "FREQ=DAILY;BYHOUR=10"),
    event_id,
    user,
  );
  assertThrows(
    () =>
      futureSlots(
        complex.doc.getFirstSubcomponent("vevent")!,
        complex.entries[0],
        occurrence_id,
      ),
    CalendarError,
  );
  assertThrows(
    () =>
      validate("create", {
        ...series,
        start: "2027-03-27T00:00:00Z",
        end: "2027-03-27T03:00:00Z",
        frequency: "daily",
        count: 2,
      }),
    CalendarError,
    "duration",
  );
});

Deno.test("CalDAV reports attendee scheduling failures without retrying a saved event", async () => {
  const original = globalThis.fetch;
  let puts = 0, resource = "";
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      if (req.method === "PUT") {
        puts++;
        resource = (await req.text()).replace(
          "ATTENDEE;",
          "ATTENDEE;SCHEDULE-STATUS=5.1;",
        );
        return new Response(null, { status: 204 });
      }
      assertEquals(req.method, "GET");
      return new Response(resource);
    };
    const provider = dav("cdav.migadu.com", user, "fixture");
    const result = await provider.write(calendar_id, "create", {
      ...series,
      attendees: ["staging-b@mcpemails.com"],
    }) as Record<string, string>;
    assertEquals(result.notification, "failed");
    assertEquals(puts, 1);
  } finally {
    globalThis.fetch = original;
  }
});
