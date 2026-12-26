import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { google, refreshGoogle } from "./google.ts";
import type { Input } from "./model.ts";

const id = "fixture@group.calendar.google.com";
const self = "staging-a@mcpemails.com";
const guest = "staging-b@mcpemails.com";
const base: Input = {
  calendar_id: id,
  start: "2027-03-27T10:00:00+01:00",
  end: "2027-03-27T11:00:00+01:00",
  time_zone: "Europe/Oslo",
};
const instance = {
  id: "series_20270327T090000Z",
  etag: '"v1"',
  iCalUID: "uid",
  summary: "Fixture",
  recurringEventId: "series",
  start: { dateTime: base.start },
  end: { dateTime: base.end },
  organizer: { self: true, email: self },
  attendees: [{ self: true, email: self, organizer: true }, {
    email: guest,
    optional: true,
    responseStatus: "accepted",
  }],
};
const target = { calendar_id: id, event_id: instance.id };
const meet = "https://meet.google.com/aaa-bbbb-ccc";
async function fixture(
  replies: unknown[],
  test: (requests: Request[]) => Promise<void>,
) {
  const prev = globalThis.fetch;
  const requests: Request[] = [];
  try {
    globalThis.fetch = (url, init) => {
      const req = new Request(url, init);
      assert(
        ["oauth2.googleapis.com", "www.googleapis.com"].includes(
          new URL(req.url).hostname,
        ),
      );
      assertEquals(req.redirect, "error");
      assert(replies.length > 0, "Unexpected network request");
      requests.push(req);
      const reply = replies.shift();
      return Promise.resolve(
        reply instanceof Response ? reply : Response.json(reply),
      );
    };
    await test(requests);
    assertEquals(replies.length, 0);
  } finally {
    globalThis.fetch = prev;
  }
}

Deno.test("Google calendar: refresh rotates credentials and lists multiple pages without granting owner writes on read tokens", async () => {
  const oldId = Deno.env.get("GMAIL_CLIENT_ID"),
    oldSecret = Deno.env.get("GMAIL_CLIENT_SECRET");
  Deno.env.set("GMAIL_CLIENT_ID", "test-id");
  Deno.env.set("GMAIL_CLIENT_SECRET", "test-secret");
  try {
    await fixture([{ access_token: "access", refresh_token: "rotated" }, {
      items: [],
      nextPageToken: "https://example.org/path?a=b",
    }, {
      items: [{
        id,
        accessRole: "owner",
        summary: "One",
        conferenceProperties: {
          allowedConferenceSolutionTypes: ["hangoutsMeet"],
        },
      }],
    }], async (requests) => {
      let saved = "";
      const p = await refreshGoogle("old", false, (token) => {
        saved = token;
        return Promise.resolve();
      });
      assertEquals(saved, "rotated");
      assertEquals(await p.list(), [{
        id,
        name: "One",
        writable: false,
        conference: "google_meet",
      }]);
      assertEquals(requests[0].url, "https://oauth2.googleapis.com/token");
      assertEquals((await requests[0].formData()).get("refresh_token"), "old");
      assertEquals(requests[1].headers.get("authorization"), "Bearer access");
      assertEquals(
        new URL(requests[2].url).searchParams.get("pageToken"),
        "https://example.org/path?a=b",
      );
      await assertRejects(
        () => p.write(id, "create", base),
        Error,
        "Read-only",
      );
    });
  } finally {
    for (
      const [key, value] of [["GMAIL_CLIENT_ID", oldId], [
        "GMAIL_CLIENT_SECRET",
        oldSecret,
      ]] as const
    ) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});

Deno.test("Google calendar: expanded event pages retain occurrence ids and calendar-local all-day boundaries through DST", async () => {
  await fixture([{
    timeZone: "Europe/Oslo",
    items: [instance, { id: "gone", status: "cancelled" }],
    nextPageToken: "next",
  }, {
    items: [{
      ...instance,
      id: "day",
      start: { date: "2027-03-28" },
      end: { date: "2027-03-29" },
      transparency: "transparent",
    }, {
      ...instance,
      id: "invitation",
      attendees: [{ self: true, email: self, responseStatus: "declined" }],
      organizer: { email: guest },
    }],
  }], async (requests) => {
    const events = await google("test", true).events(id, base);
    assertEquals(events.length, 3);
    assertEquals(events[0].event_id, instance.id);
    assertEquals(events[0].uid, "uid");
    assertEquals(events[0].attendees, [guest]);
    assertEquals(events[0].start, "2027-03-27T09:00:00Z");
    assertEquals(events[1].start, "2027-03-27T23:00:00Z");
    // A cancel request names no zone. The review uses the event's own.
    assertEquals(events[0].time_zone, "Europe/Oslo");
    assertEquals(events[1].time_zone, "Europe/Oslo");
    assertEquals(events[1].end, "2027-03-28T22:00:00Z");
    assert(events[1].all_day && !events[1].busy);
    assertEquals(events[1].all_day_dates, {
      start: "2027-03-28",
      end: "2027-03-29",
    });
    assert(events[2].invitation && !events[2].busy);
    for (const r of requests) {
      const url = new URL(r.url);
      assertEquals(url.searchParams.get("singleEvents"), "true");
      assertEquals(url.searchParams.get("timeMin"), "2027-03-27T09:00:00Z");
    }
  });
});

Deno.test("Google calendar: new conference per creation, pending Meet generation never resubmits the meeting", async () => {
  await fixture([{
    id: "first",
    conferenceData: { createRequest: { status: { statusCode: "pending" } } },
  }, {
    id: "second",
    conferenceData: { entryPoints: [{ entryPointType: "video", uri: meet }] },
  }], async (requests) => {
    const p = google("test", true);
    const create: Input = {
      ...base,
      title: "Fixture",
      conference: "google_meet",
      frequency: "weekly",
      count: 4,
    };
    const pending = await p.write(id, "create", create) as { warning: string };
    assert(pending.warning.includes("generating"));
    assertEquals(await p.write(id, "create", create), {
      event_id: "second",
      join_url: meet,
    });
    const requestIds = new Set();
    for (const r of requests) {
      const query = new URL(r.url).searchParams;
      assertEquals(query.get("conferenceDataVersion"), "1");
      assertEquals(query.get("sendUpdates"), "none");
      const body = await r.json();
      assertEquals(body.start, {
        dateTime: "2027-03-27T09:00:00Z",
        timeZone: "Europe/Oslo",
      });
      assertEquals(body.recurrence, ["RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=4"]);
      assertEquals(
        body.conferenceData.createRequest.conferenceSolutionKey.type,
        "hangoutsMeet",
      );
      requestIds.add(body.conferenceData.createRequest.requestId);
    }
    assertEquals(requestIds.size, 2);
  });
});

Deno.test("Google calendar: guest edits, moves and cancellations conditionally target the instance only", async () => {
  await fixture([
    instance,
    {},
    instance,
    {},
    instance,
    new Response(null, { status: 204 }),
  ], async (requests) => {
    const p = google("test", true);
    await p.write(
      id,
      "update",
      { ...target, attendees: [guest] },
      await p.get(id, instance.id),
    );
    await p.write(
      id,
      "reschedule",
      { ...base, ...target },
      await p.get(id, instance.id),
    );
    await p.write(id, "cancel", target, await p.get(id, instance.id));
    assertEquals((await requests[1].json()).attendees, instance.attendees);
    const move = await requests[3].json();
    assert(
      "start" in move && !("recurrence" in move) && !("attendees" in move),
    );
    assertEquals(requests[5].method, "DELETE");
    for (const r of requests.filter((r) => r.method !== "GET")) {
      assert(new URL(r.url).pathname.endsWith("/events/" + instance.id));
      assertEquals(r.headers.get("If-Match"), instance.etag);
    }
  });
});

Deno.test("Google calendar: RSVP updates the signed-in attendee only", async () => {
  const invited = {
    ...instance,
    organizer: { email: guest },
    attendees: [{ email: self, self: true }, { email: guest }],
  };
  await fixture([invited, {}, invited, {}, invited, {}], async (requests) => {
    const p = google("test", true);
    for (
      const [response, status] of [["accept", "accepted"], [
        "tentative",
        "tentative",
      ], ["decline", "declined"]] as const
    ) {
      await p.write(
        id,
        "rsvp",
        { ...target, response },
        await p.get(id, instance.id),
      );
      assertEquals(await requests.at(-1)!.json(), {
        attendeesOmitted: true,
        attendees: [{ email: self, responseStatus: status }],
      });
    }
  });
});

Deno.test("Google calendar: fail closed for stale versions, hidden guests, id traversal, external recipients and unbounded pages", async () => {
  await fixture([instance, new Response(null, { status: 412 }), {
    ...instance,
    attendeesOmitted: true,
  }, ...Array(10).fill({ nextPageToken: "loop" })], async (requests) => {
    const p = google("test", true);
    const prior = await p.get(id, instance.id);
    await assertRejects(
      () => p.write(id, "cancel", target, prior),
      Error,
      "Event changed",
    );
    await assertRejects(
      () => p.get(id, instance.id),
      Error,
      "complete guest list",
    );
    await assertRejects(() => p.get(id, ".."), Error, "Invalid");
    await assertRejects(
      () =>
        p.write(id, "create", { ...base, attendees: ["external@example.org"] }),
      Error,
      "controlled",
    );
    await assertRejects(() => p.list(), Error, "Too many");
    assertEquals(requests.length, 13);
  });
});

Deno.test("Google rejects invitations with hidden guests and ambiguous self identities", async () => {
  const responses = [
    {
      ...instance,
      organizer: { email: guest },
      guestsCanSeeOtherGuests: false,
    },
    {
      ...instance,
      attendees: [{ email: self, self: true }, { email: guest, self: true }],
    },
    { ...instance, attendees: [{ email: guest, self: "false" }] },
    { ...instance, organizer: { email: guest, self: "false" } },
  ];
  await fixture([...responses], async (requests) => {
    const p = google("test", true);
    for (const _response of responses) {
      await assertRejects(
        () => p.get(id, instance.id),
        Error,
        "complete guest list",
      );
    }
    assert(requests.every((r) => r.method === "GET"));
  });
});

const master = {
  ...instance,
  recurringEventId: undefined,
  id: "series",
  recurrence: ["RRULE:FREQ=WEEKLY;COUNT=2"],
};
const second = { ...instance, id: "series_20270403T090000Z" };
const seriesTarget = { calendar_id: id, event_id: master.id };

Deno.test("Google bounded master checks every page twice and permits moved instances with identical guests", async () => {
  const moved = {
    ...second,
    start: { dateTime: "2029-01-01T00:00:00Z" },
    attendees: [
      { email: guest.toUpperCase(), responseStatus: "declined" },
      instance.attendees[0],
    ],
  };
  const pages = [master, { items: [instance], nextPageToken: "more" }, {
    items: [moved],
  }];
  await fixture([...pages, ...pages, {}], async (requests) => {
    const p = google("test", true);
    const proposal = await p.get(id, master.id);
    const confirmation = await p.get(id, master.id);
    assertEquals(proposal, confirmation);
    await p.write(
      id,
      "update",
      { ...seriesTarget, title: "New title" },
      confirmation,
    );
    assertEquals(requests.length, 7);
    for (const i of [1, 2, 4, 5]) {
      const url = new URL(requests[i].url);
      assert(url.pathname.endsWith("/events/series/instances"));
      assert(
        !url.searchParams.has("timeMin") && !url.searchParams.has("timeMax") &&
          !url.searchParams.has("maxAttendees"),
      );
      assertEquals(
        url.searchParams.get("pageToken"),
        i === 2 || i === 5 ? "more" : null,
      );
      assert(url.searchParams.get("fields")?.includes("attendeesOmitted"));
    }
    assertEquals(requests[6].method, "PATCH");
    assertEquals(requests[6].headers.get("If-Match"), master.etag);
  });
});

Deno.test("Google master blocks added, removed, replaced, hidden and ambiguous exception guests before proposal", async () => {
  for (
    const change of [
      { attendees: [...instance.attendees, { email: "outside@example.org" }] },
      { attendees: [instance.attendees[0]] },
      { attendees: [instance.attendees[0], { email: "outside@example.org" }] },
      { attendeesOmitted: true },
      { attendees: [instance.attendees[0], {}] },
      { attendees: null },
      { organizer: { email: "outside@example.org" } },
      { organizer: undefined },
      { recurringEventId: "other" },
      { id: instance.id },
    ]
  ) {
    await fixture([master, { items: [instance], nextPageToken: "more" }, {
      items: [{ ...second, ...change }],
    }], async (requests) => {
      await assertRejects(
        () => google("test", true).get(id, master.id),
        Error,
        "guest",
      );
      assert(requests.every((r) => r.method === "GET"));
    });
  }
});

Deno.test("Google confirmation cannot reuse prior guest check after an exception changes without a master ETag change", async () => {
  await fixture([master, { items: [instance, second] }, master, {
    items: [instance, { ...second, attendees: [] }],
  }], async (requests) => {
    const p = google("test", true);
    const prior = await p.get(id, master.id);
    await assertRejects(() => p.get(id, master.id), Error, "series guests");
    await assertRejects(
      () => p.write(id, "cancel", seriesTarget, prior),
      Error,
      "changed",
    );
    assert(requests.every((r) => r.method === "GET"));
  });
});

Deno.test("Google refuses unbounded series and incomplete or excessive instance pages", async () => {
  for (
    const replies of [
      [{ ...master, recurrence: ["RRULE:FREQ=DAILY"] }],
      [{ ...master, recurrence: [...master.recurrence, "RRULE:FREQ=YEARLY"] }],
      [master, {}],
      [master, { items: [] }],
      [master, { items: [instance], nextPageToken: null }],
      [master, { items: [instance], nextPageToken: "loop" }, {
        items: [],
        nextPageToken: "loop",
      }],
      [
        master,
        ...Array.from(
          { length: 10 },
          (_, i) => ({ items: [], nextPageToken: String(i) }),
        ),
      ],
    ]
  ) {
    await fixture(replies, async (requests) => {
      await assertRejects(
        () => google("test", true).get(id, master.id),
        Error,
        "series guests",
      );
      assert(requests.every((r) => r.method === "GET"));
    });
  }
});

Deno.test("Google bounded UNTIL series with exclusions and no guests can be cancelled", async () => {
  const series = {
    ...master,
    attendees: undefined,
    recurrence: [
      "RRULE:FREQ=WEEKLY;UNTIL=20270404T090000Z",
      "EXDATE:20270403T090000Z",
    ],
  };
  await fixture([series, {
    items: [{ ...instance, attendees: undefined }, {
      id: second.id,
      recurringEventId: master.id,
      status: "cancelled",
    }],
  }, new Response(null, { status: 204 })], async (requests) => {
    const p = google("test", true);
    await p.write(id, "cancel", seriesTarget, await p.get(id, master.id));
    assertEquals(requests[2].method, "DELETE");
    assertEquals(
      new URL(requests[2].url).searchParams.get("sendUpdates"),
      "none",
    );
  });
});

Deno.test("Google series RSVP requires visible guests on every invitation instance", async () => {
  const invitation = {
    organizer: { email: guest },
    attendees: [{ email: self, self: true }, { email: guest }],
  };
  const series = { ...master, ...invitation };
  const first = { ...instance, ...invitation };
  const last = { ...second, ...invitation };
  await fixture([
    series,
    { items: [first, { ...last, guestsCanSeeOtherGuests: false }] },
    series,
    { items: [first, last] },
    {},
  ], async (requests) => {
    const p = google("test", true);
    await assertRejects(
      () => p.get(id, master.id),
      Error,
      "complete guest list",
    );
    const before = await p.get(id, master.id);
    await p.write(id, "rsvp", { ...seriesTarget, response: "accept" }, before);
    assertEquals(requests.filter((r) => r.method === "PATCH").length, 1);
    assertEquals((await requests.at(-1)!.json()).attendees, [{
      email: self,
      responseStatus: "accepted",
    }]);
  });
});
