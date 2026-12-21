import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { graph } from "./graph.ts";
import { CalendarError } from "./model.ts";

const address = (address: string) => ({ emailAddress: { address } });
const guest = address("guest@example.com");
const master = {
  id: "series",
  type: "seriesMaster",
  subject: "Fixture",
  start: { dateTime: "2027-03-22T09:00:00" },
  end: { dateTime: "2027-03-22T10:00:00" },
  recurrence: {
    pattern: { type: "daily" },
    range: { type: "numbered", numberOfOccurrences: 3 },
  },
  organizer: address("owner@example.com"),
  isOrganizer: true,
  attendees: [guest, address("other@example.org")],
  "@odata.etag": 'W/"one"',
};
const exception = {
  ...master,
  id: "changed",
  type: "exception",
  seriesMasterId: master.id,
  recurrence: null,
  attendees: [address("OTHER@example.org"), guest],
};
const expanded = { ...master, exceptionOccurrences: [exception] };
const key = "work";
const args = { calendar_id: key, event_id: master.id };
async function fixture(
  rows: unknown[],
  test: (requests: Request[]) => Promise<void>,
) {
  const original = globalThis.fetch;
  const requests: Request[] = [];
  try {
    globalThis.fetch = (url, init) => {
      const request = new Request(url, init);
      requests.push(request);
      assertEquals(new URL(request.url).origin, "https://graph.microsoft.com");
      assert(requests.length <= rows.length);
      const result = rows[requests.length - 1];
      return Promise.resolve(
        result instanceof Response ? result : Response.json(result),
      );
    };
    await test(requests);
    assertEquals(requests.length, rows.length);
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("Graph rechecks series exceptions on confirmation even when the master version did not change", async () => {
  await fixture([master, expanded, master, {
    ...expanded,
    exceptionOccurrences: [{ ...exception, attendees: [guest] }],
  }], async (requests) => {
    const provider = graph("fixture");
    const before = await provider.get(key, master.id);
    assertEquals(before.version, master["@odata.etag"]);
    await assertRejects(
      () => provider.get(key, master.id),
      CalendarError,
      "different participants",
    );
    assert(requests.every((r) => r.method === "GET"));
    for (const index of [1, 3]) {
      const url = new URL(requests[index].url);
      assertEquals(url.pathname, "/v1.0/me/calendars/work/events/series");
      assertEquals(url.searchParams.get("$expand"), "exceptionOccurrences");
      const fields = url.searchParams.get("$select")!.split(",");
      for (
        const required of [
          "exceptionOccurrences",
          "attendees",
          "organizer",
          "isOrganizer",
          "seriesMasterId",
          "type",
          "hideAttendees",
        ]
      ) assert(fields.includes(required));
    }
  });
});

Deno.test("Graph refuses added, substituted and removed guests or changed organizer on any modified occurrence", async () => {
  for (
    const change of [
      { attendees: [] },
      { attendees: [...exception.attendees, address("hidden@example.org")] },
      { attendees: [guest, address("substitute@example.org")] },
      { organizer: address("another@example.com") },
      { isOrganizer: false },
    ]
  ) {
    await fixture([master, {
      ...expanded,
      exceptionOccurrences: [exception, {
        ...exception,
        id: "second",
        ...change,
      }],
    }], async () => {
      await assertRejects(
        () => graph("fixture").get(key, master.id),
        CalendarError,
        "different participants",
      );
    });
  }
});

Deno.test("Graph refuses unknown, inconsistent, paged or unbounded exception data without following links", async () => {
  for (
    const result of [
      master,
      { ...expanded, exceptionOccurrences: null },
      { ...expanded, exceptionOccurrences: [null] },
      { ...expanded, id: "other" },
      { ...expanded, attendees: [] },
      { ...expanded, "@odata.etag": 'W/"two"' },
      { ...expanded, "@odata.nextLink": "https://example.org/untrusted" },
      {
        ...expanded,
        "exceptionOccurrences@odata.nextLink": "https://example.org/untrusted",
      },
      { ...expanded, "exceptionOccurrences@odata.count": 2 },
      { ...expanded, exceptionOccurrences: [exception, exception] },
      {
        ...expanded,
        exceptionOccurrences: Array.from(
          { length: 17 },
          (_, i) => ({ ...exception, id: "child" + i }),
        ),
      },
      ...[
        { id: "" },
        { type: "occurrence" },
        { isCancelled: true },
        { seriesMasterId: "another" },
        { attendees: undefined },
        { attendees: [{}] },
        { organizer: undefined },
        { isOrganizer: false, hideAttendees: true },
        { "attendees@odata.count": 3 },
        { "attendees@odata.nextLink": "https://example.org/untrusted" },
      ].map((change) => ({
        ...expanded,
        exceptionOccurrences: [{ ...exception, ...change }],
      })),
    ]
  ) {
    await fixture([master, result], async () => {
      await assertRejects(
        () => graph("fixture").get(key, master.id),
        CalendarError,
        "complete series",
      );
    });
  }
});

Deno.test("Graph retains eligible series edits and cancellations and does not expand a selected exception", async () => {
  const delegate = "owner@example.com";
  const delegateKey = "delegated:" + delegate;
  await fixture([
    master,
    expanded,
    {},
    master,
    { ...expanded, exceptionOccurrences: [] },
    new Response(null, { status: 204 }),
    exception,
    {},
  ], async (requests) => {
    const provider = graph("fixture", delegate);
    const series = { ...args, calendar_id: delegateKey };
    const before = await provider.get(delegateKey, master.id);
    await provider.write(
      delegateKey,
      "update",
      { ...series, title: "Edited" },
      before,
    );
    await provider.write(
      delegateKey,
      "cancel",
      series,
      await provider.get(delegateKey, master.id),
    );
    const one = await provider.get(delegateKey, exception.id);
    await provider.write(delegateKey, "update", {
      ...series,
      event_id: exception.id,
      title: "Just this one",
    }, one);
    assertEquals(requests.map((r) => r.method), [
      "GET",
      "GET",
      "PATCH",
      "GET",
      "GET",
      "DELETE",
      "GET",
      "PATCH",
    ]);
    for (const [i, r] of requests.entries()) {
      assertEquals(
        new URL(r.url).pathname,
        "/v1.0/users/owner%40example.com/calendar/events/" +
          (i < 6 ? master.id : exception.id),
      );
      if (r.method !== "GET") {
        assertEquals(r.headers.get("If-Match"), master["@odata.etag"]);
      }
    }
  });
});

Deno.test("Graph refuses ambiguous recurrence metadata before treating a meeting as a single event", async () => {
  for (
    const patch of [
      { type: undefined, recurrence: null },
      { type: "occurrence", recurrence: null },
      { type: "singleInstance" },
      { type: "seriesMaster", recurrence: null },
    ]
  ) {
    await fixture([{ ...master, ...patch }], async () => {
      await assertRejects(
        () => graph("fixture").get(key, master.id),
        CalendarError,
        "recurrence scope",
      );
    });
  }
});
