import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { dav, davBody, parseDav } from "./dav.ts";
import { graph, graphBody } from "./graph.ts";
import { CalendarError, type Input } from "./model.ts";

const user = "user@example.com";
const calendar_id = "/work/";
const event_id = "/work/series.ics";
const occurrence_id = "2027-03-28T08:00:00.000Z";
const series: Input = {
  calendar_id,
  title: "Conference",
  start: "2027-03-27T09:00:00Z",
  end: "2027-03-27T09:30:00Z",
  time_zone: "Europe/Oslo",
  frequency: "daily",
  count: 3,
};
const target = { calendar_id, event_id, occurrence_id };
const moved = {
  ...target,
  start: "2027-03-28T13:00:00Z",
  end: "2027-03-28T13:30:00Z",
  time_zone: "Europe/Oslo",
};

Deno.test("CalDAV keeps the original local recurrence id after moving, editing and cancelling one instance across DST", async () => {
  const initial = davBody(user, "create", series);
  const uid = parseDav(initial, event_id, user).entries[0].uid;
  const expanded = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:" + uid,
    "SUMMARY:Conference",
    "DTSTART:20270328T080000Z",
    "DTEND:20270328T083000Z",
    "RECURRENCE-ID:20270328T080000Z",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  let resource = initial;
  let version = 1;
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      if (req.method === "REPORT") {
        assert(req.url.endsWith(calendar_id));
        const body = await req.text();
        const result = body.includes('start="20270328T080000Z"')
          ? "<d:response><d:href>" + event_id +
            "</d:href><d:propstat><d:prop><c:calendar-data>" + expanded +
            "</c:calendar-data></d:prop></d:propstat></d:response>"
          : "";
        return new Response(
          '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
            result + "</d:multistatus>",
          { status: 207 },
        );
      }
      assert(req.url.endsWith(event_id));
      if (req.method === "GET") {
        return new Response(resource, {
          headers: { etag: '"' + version + '"' },
        });
      }
      assertEquals(req.method, "PUT");
      assertEquals(req.headers.get("if-match"), '"' + version + '"');
      resource = await req.text();
      version++;
      return new Response(null, { status: 204 });
    };
    const provider = dav("cdav.migadu.com", user, "fixture");
    await assertRejects(
      () => provider.get(calendar_id, event_id, "2028-03-28T08:00:00.000Z"),
      CalendarError,
      "missing",
    );
    const first = await provider.get(calendar_id, event_id, occurrence_id);
    assertEquals(first.uid, uid);
    await provider.write(calendar_id, "reschedule", moved, first);
    assert(resource.includes("RECURRENCE-ID;TZID=Europe/Oslo:20270328T100000"));
    assert(resource.includes("DTSTART;TZID=Europe/Oslo:20270328T150000"));
    await assertRejects(
      () => provider.write(calendar_id, "cancel", target, first),
      CalendarError,
      "changed",
    );
    const second = await provider.get(calendar_id, event_id, occurrence_id);
    assertEquals(second.occurrence_id, occurrence_id);
    assertEquals(Date.parse(second.start), Date.parse(moved.start));
    await provider.write(calendar_id, "update", {
      ...target,
      title: "Replacement",
    }, second);
    const entries = parseDav(resource, event_id, user).entries;
    assertEquals(entries.map((e) => e.title), ["Conference", "Replacement"]);
    assertEquals(entries[0].recurrence, "FREQ=DAILY;COUNT=3");
    assertEquals(entries[1].uid, uid);
    const third = await provider.get(calendar_id, event_id, occurrence_id);
    await provider.write(calendar_id, "cancel", target, third);
    assert(resource.includes("EXDATE;TZID=Europe/Oslo:20270328T100000"));
    assert(!resource.includes("RECURRENCE-ID"));
    assertEquals(parseDav(resource, event_id, user).entries.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("CalDAV occurrence RSVP preserves the rest of the series and rejects mismatched identity", () => {
  const { doc, entries } = parseDav(
    davBody(user, "create", { ...series, attendees: ["guest@example.com"] }),
    event_id,
    "guest@example.com",
  );
  const prior = {
    ...entries[0],
    start: occurrence_id,
    end: "2027-03-28T08:30:00Z",
    occurrence_id,
  };
  assertThrows(
    () =>
      davBody(
        "guest@example.com",
        "rsvp",
        { ...target, response: "accept" },
        doc,
        { ...prior, uid: "wrong" },
      ),
    CalendarError,
    "changed",
  );
  const output = davBody(
    "guest@example.com",
    "rsvp",
    { ...target, response: "accept" },
    doc,
    prior,
  );
  assertEquals(
    parseDav(output, event_id, "guest@example.com").entries.map((e) =>
      e.response
    ),
    ["NEEDS-ACTION", "ACCEPTED"],
  );
});

Deno.test("Graph offers Teams only for eligible calendars and returns the provider join URL", async () => {
  const provider = graph("fixture");
  const joinUrl = "https://teams.microsoft.com/l/meetup-join/fixture";
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      if (req.method === "GET") {
        return Response.json({
          value: [
            {
              id: "work",
              name: "Work",
              canEdit: true,
              allowedOnlineMeetingProviders: ["teamsForBusiness"],
            },
            {
              id: "other",
              name: "Other",
              canEdit: true,
              allowedOnlineMeetingProviders: ["skypeForConsumer"],
            },
          ],
        });
      }
      assert(req.url.endsWith("/work/events"));
      const input = await req.json();
      assertEquals(input.onlineMeetingProvider, "teamsForBusiness");
      assertEquals(input.isOnlineMeeting, true);
      assert(input.transactionId);
      return Response.json({ id: "id1", onlineMeeting: { joinUrl } });
    };
    assertEquals((await provider.list()).map((c) => c.conference), [
      "teams",
      undefined,
    ]);
    assertEquals(
      await provider.write("work", "create", {
        ...series,
        conference: "teams",
      }),
      { event_id: "id1", join_url: joinUrl },
    );
    assertEquals(
      graphBody({ ...series, conference: "none" }).isOnlineMeeting,
      undefined,
    );
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("Graph keeps occurrence ids distinct from the series and preserves online meeting information", async () => {
  const provider = graph("fixture");
  const joinUrl = "https://teams.microsoft.com/l/meetup-join/fixture";
  const event = {
    id: "occurrence",
    seriesMasterId: "master",
    type: "occurrence",
    iCalUId: "Cal-UID",
    subject: "Weekly meeting",
    start: { dateTime: "2027-03-28T08:00:00.0000000" },
    end: { dateTime: "2027-03-28T08:30:00.0000000" },
    attendees: [],
    isOrganizer: true,
    onlineMeeting: { joinUrl },
    "@odata.etag": 'W/"v1"',
  };
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      if (req.url.includes("calendarView")) {
        return Response.json({ value: [event] });
      }
      assert(req.url.endsWith("/work/events/occurrence"));
      if (req.method === "GET") return Response.json(event);
      assertEquals(req.headers.get("if-match"), event["@odata.etag"]);
      if (req.method === "PATCH") {
        const body = await req.json();
        assert(!body.body && !body.recurrence && !body.isOnlineMeeting);
      } else assertEquals(req.method, "DELETE");
      return new Response(null, { status: 204 });
    };
    const [listed] = await provider.events("work", series);
    assertEquals(listed.event_id, event.id);
    assertEquals(listed.join_url, joinUrl);
    assertEquals(listed.uid, event.iCalUId);
    assertEquals(listed.recurrence, {
      series_id: "master",
      type: "occurrence",
    });
    const prior = await provider.get("work", listed.event_id);
    await assertRejects(
      () => provider.get("work", "master", occurrence_id),
      CalendarError,
      "event_id",
    );
    const request = { calendar_id: "work", event_id: event.id };
    await assertRejects(
      () =>
        provider.write("work", "update", {
          ...request,
          description: "overwrite",
        }, prior),
      CalendarError,
      "Outlook",
    );
    await provider.write("work", "reschedule", {
      ...request,
      start: moved.start,
      end: moved.end,
    }, prior);
    await provider.write("work", "cancel", request, prior);
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("CalDAV rejects unreviewed recipient routes and new guests even when a server reuses an ETag", async () => {
  const original = globalThis.fetch;
  const provider = dav("cdav.migadu.com", user, "test");
  const alarm = (address: string) =>
    [
      "BEGIN:VALARM",
      "ACTION:EMAIL",
      "TRIGGER:-PT15M",
      "ATTENDEE:mailto:" + address,
      "END:VALARM",
    ].join("\r\n");
  const source = davBody(user, "create", series);
  const resource = (extra: string) =>
    source.replace("END:VEVENT", extra + "\r\nEND:VEVENT");
  let current = resource(alarm(user));
  const writes: string[] = [];
  try {
    globalThis.fetch = (_url, init) => {
      if (init?.method !== "GET") writes.push(init!.method!);
      return Promise.resolve(
        new Response(current, { headers: { etag: '"same"' } }),
      );
    };
    const prior = await provider.get(calendar_id, event_id);
    assertEquals(prior.attendees, []);
    for (
      const extra of [
        "ATTENDEE;EMAIL=unseen@example.org:mailto:staging-a@mcpemails.com",
        alarm("unseen@example.org"),
        "ORGANIZER:mailto:" + user + "\r\nORGANIZER:mailto:unseen@example.org",
        'ORGANIZER;SENT-BY="mailto:unseen@example.org":mailto:' + user,
        'ATTENDEE;DELEGATED-TO="mailto:unseen@example.org":mailto:staging-a@mcpemails.com',
        'ATTENDEE;MEMBER="mailto:unseen@example.org":mailto:staging-a@mcpemails.com',
      ]
    ) {
      current = resource(extra);
      await assertRejects(
        () => provider.get(calendar_id, event_id),
        CalendarError,
        "Hidden calendar recipients",
      );
      await assertRejects(
        () =>
          provider.write(
            calendar_id,
            "cancel",
            { calendar_id, event_id },
            prior,
          ),
        CalendarError,
        "Hidden calendar recipients",
      );
    }
    current = resource("ATTENDEE:mailto:unseen@example.org");
    await assertRejects(
      () =>
        provider.write(calendar_id, "update", {
          calendar_id,
          event_id,
          title: "Edited",
        }, prior),
      CalendarError,
      "changed",
    );
    assertEquals(writes, []);
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("Graph rejects hidden, paged, malformed or mismatched recipient data before editing", async () => {
  const original = globalThis.fetch;
  const provider = graph("fixture");
  try {
    for (
      const invalid of [
        { "attendees@odata.count": 2 },
        { hideAttendees: true, isOrganizer: false },
        { "attendees@odata.nextLink": "https://example.org/next" },
        { attendees: [{ emailAddress: {} }] },
        { attendees: null },
        { id: "wrong" },
        { isOrganizer: "false" },
      ]
    ) {
      globalThis.fetch = () =>
        Promise.resolve(
          Response.json({
            id: "item",
            isOrganizer: true,
            attendees: [],
            ...invalid,
          }),
        );
      await assertRejects(
        () => provider.get("work", "item"),
        CalendarError,
        "guest list",
      );
    }
  } finally {
    globalThis.fetch = original;
  }
});
