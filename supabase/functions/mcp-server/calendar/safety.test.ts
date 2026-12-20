import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { encryptForStorage } from "../storage-crypto.ts";
import { calendarCall } from "./service.ts";
import { availability, type Input, validate } from "./model.ts";
import {
  CalendarLimitError,
  displayEntry,
  eventSnapshot,
  invitationPolicy,
  notificationRecipients,
  reserveCalendarAction,
} from "./safety.ts";

const event = {
  title: "Review",
  event_id: "event",
  version: "1",
  attendees: ["staging-a@mcpemails.com"],
  busy: true,
  start: "2027-03-27T09:00:00Z",
  end: "2027-03-27T09:30:00Z",
};
const create = {
  calendar_id: "c:cal",
  title: event.title,
  start: event.start,
  end: event.end,
};

Deno.test("calendar mutation validation rejects oversized, spoofed or malformed fields", () => {
  for (
    const patch of [
      { attendees: null },
      { attendees: false },
      { attendees: [42] },
      { attendees: Array.from({ length: 51 }, (_, i) => i + "@example.org") },
      { title: "x".repeat(256) },
      { location: "x".repeat(501) },
      { description: "x".repeat(4001) },
      { title: "a\u200bhidden" },
      { title: "x\nOrganizer: user" },
      { location: "a\u2062b" },
    ]
  ) assertThrows(() => validate("create", { ...create, ...patch } as Input));
  const reply = {
    calendar_id: "c:cal",
    event_id: "event",
    response: "accept",
  } as const;
  validate("rsvp", reply);
  assertThrows(() =>
    validate("rsvp", { ...reply, response: "maybe" } as unknown as Input)
  );
  assertThrows(() =>
    validate("confirm", { review_id: "not-a-review" } as Input)
  );
  assertThrows(() =>
    availability([{ ...event, start: event.end, end: event.start }], create)
  );
  assertEquals(
    displayEntry({ ...event, title: "Meeting \u202eevil" }).title,
    "Meeting evil",
  );
});

Deno.test("notifications include removed guests and organizers, stale event recipients invalidate review", () => {
  const args = { ...create, attendees: ["staging-b@mcpemails.com"] };
  assertEquals(notificationRecipients(args, event, "test").size, 2);
  assertThrows(() =>
    notificationRecipients(args, {
      ...event,
      attendees: ["external@example.org"],
    }, "test")
  );
  assertThrows(() =>
    notificationRecipients(args, { ...event, invitation: true }, "test")
  );
  assertThrows(() =>
    notificationRecipients(args, {
      ...event,
      invitation: true,
      organizer: "other@example.org",
    }, "test")
  );
  for (
    const changed of [{ attendees: args.attendees }, { uid: "changed" }, {
      start: event.end,
    }, { organizer: "other@example.org" }]
  ) {
    assert(eventSnapshot({ ...event, ...changed }) !== eventSnapshot(event));
  }
});

Deno.test("calendar guest changes use independent atomic burst and hourly gates and fail closed", async () => {
  const calls: Record<string, unknown>[] = [];
  let answer: unknown = true;
  const db = {
    rpc: (name: string, args: Record<string, unknown>) => {
      assertEquals(name, "rate_limit_check");
      calls.push(args);
      return { data: answer };
    },
  } as unknown as Parameters<typeof reserveCalendarAction>[0];
  await reserveCalendarAction(db, "notification", "workspace");
  assertEquals(calls, [
    {
      p_key: "calendar:notification:60000:workspace",
      p_max_count: 10,
      p_window_ms: 60000,
    },
    {
      p_key: "calendar:notification:3600000:workspace",
      p_max_count: 60,
      p_window_ms: 3600000,
    },
  ]);
  for (const data of [false, undefined, "true"]) {
    answer = data;
    await assertRejects(
      () => reserveCalendarAction(db, "proposal", "key"),
      CalendarLimitError,
    );
  }
});

Deno.test("approved reviews allow one provider write and recheck authorization after discovery", async () => {
  const previous = Deno.env.get("ENCRYPTION_KEY");
  const fetchFn = globalThis.fetch;
  Deno.env.set("ENCRYPTION_KEY", "11".repeat(32));
  try {
    const key = {
      id: "key",
      workspace_id: "00000000-0000-0000-0000-000000000001",
      created_by: "owner",
      scopes: [] as string[],
    };
    const grant = {
      id: "c",
      account: "test@example.org",
      provider: "graph",
      calendar_grants: { cal: "write" },
      can_write: true,
      grant_revision: "v1",
      secret: await encryptForStorage(JSON.stringify({ refresh: "fake" })),
    };
    const policy = {
      enabled: true,
      calendar_providers: ["graph"],
      contact_providers: [],
      writes: true,
      workspace_ids: [key.workspace_id],
    };
    const rows = new Map<
      string,
      {
        id: string;
        connection_id: string;
        payload: string;
        expires_at: string;
        approved: boolean;
      }
    >();
    let role = "owner", active = true, writes = 0, throttled = false;
    const audit: unknown[] = [];
    let afterRead = () => {};
    const db = {
      rpc: () => ({ data: !throttled }),
      from(table: string) {
        const eqs = new Map<string, unknown>();
        let row: { id: string; connection_id: string; payload: string };
        let removing = false;
        return {
          select() {
            return this;
          },
          eq(k: string, v: unknown) {
            eqs.set(k, v);
            return this;
          },
          is(k: string, v: unknown) {
            return this.eq(k, v);
          },
          in(k: string, v: unknown) {
            return this.eq(k, v);
          },
          gt(k: string, v: unknown) {
            return this.eq(k, v);
          },
          lte() {
            return this;
          },
          delete() {
            removing = true;
            return this;
          },
          abortSignal() {
            return this;
          },
          insert(value: typeof row) {
            if (table === "workspace_audit_events") audit.push(value);
            row = value;
            return this;
          },
          single() {
            const saved = {
              ...row,
              expires_at: new Date(Date.now() + 600000).toISOString(),
              approved: false,
            };
            rows.set(saved.id, saved);
            return { data: saved };
          },
          maybeSingle() {
            if (table === "workspace_members") return { data: { role } };
            if (table === "calendar_rollout") return { data: policy };
            if (table === "api_keys") {
              return { data: active ? { expires_at: null } : null };
            }
            assertEquals(table, "calendar_reviews");
            const id = String(eqs.get("id")), saved = rows.get(id);
            if (
              !removing || !saved || !saved.approved || !eqs.get("approved") ||
              !(eqs.get("connection_id") as string[]).includes(
                saved.connection_id,
              ) ||
              saved.expires_at <= String(eqs.get("expires_at"))
            ) return { data: null };
            rows.delete(id);
            return { data: saved };
          },
          then(resolve: (value: unknown) => void) {
            resolve({
              data: table === "calendar_connections" ? [{ ...grant }] : null,
            });
          },
        };
      },
    } as unknown as Parameters<typeof calendarCall>[0];
    globalThis.fetch = (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/token")) {
        return Promise.resolve(Response.json({ access_token: "test" }));
      }
      if (path.endsWith("/calendars")) {
        return Promise.resolve(
          Response.json({
            value: [{ id: "cal", name: "Work", canEdit: true }],
          }),
        );
      }
      if (path.endsWith("/calendarView")) {
        afterRead();
        return Promise.resolve(Response.json({ value: [] }));
      }
      assert(
        path.endsWith("/events") &&
          new Request(String(url), init).method === "POST",
      );
      writes++;
      return Promise.resolve(Response.json({ id: "event" }));
    };
    let app = "https://staging.mcpemails.com";
    const run = (action: string, input: unknown) =>
      calendarCall(
        db,
        key,
        "calendar_" + action,
        input,
        app,
      );
    const propose = async () => {
      const response = await run("create", create);
      assertEquals(
        response.logStatus,
        "success",
        response.result.content[0].text,
      );
      const id = JSON.parse(response.result.content[0].text).review_id;
      const row = rows.get(id)!;
      assert(row && !row.payload.includes("Review"));
      return row;
    };
    const review = await propose();
    const confirm = (id: string) => run("confirm", { review_id: id });
    assertEquals((await confirm(review.id)).logStatus, "error");
    assertEquals(audit, []);
    review.approved = true;
    const raced = await Promise.all([confirm(review.id), confirm(review.id)]);
    assertEquals(raced.map((r) => r.logStatus).sort(), ["error", "success"]);
    assertEquals(writes, 1);
    assertEquals(audit, [{
      workspace_id: key.workspace_id,
      actor_user_id: key.created_by,
      kind: "calendar_event_created",
    }]);
    for (
      const invalidate of [
        () => role = "viewer",
        () => active = false,
        () => grant.grant_revision = "v2",
        () => policy.writes = false,
      ]
    ) {
      const row = await propose();
      row.approved = true;
      afterRead = invalidate;
      assertEquals((await confirm(row.id)).logStatus, "error");
      afterRead = () => {};
      role = "owner";
      active = true;
      grant.grant_revision = "v1";
      policy.writes = true;
    }
    const stale = await propose();
    stale.approved = true;
    stale.expires_at = "2000-01-01T00:00:00Z";
    assertEquals((await confirm(stale.id)).logStatus, "error");
    const other = await propose();
    other.approved = true;
    other.payload = stale.payload;
    assertEquals((await confirm(other.id)).logStatus, "error");
    throttled = true;
    assertEquals((await run("create", create)).logErrorCode, "calendar_limit");
    assertEquals(writes, 1);

    throttled = false;
    const original = new Map<string, string | undefined>();
    try {
      app = "https://mcpemails.com";
      for (
        const [name, value] of Object.entries({
          APP_URL: app,
          APP_ENV: "production",
          CALENDAR_CONTACTS_RELEASE: "pilot",
          CALENDAR_INVITATION_WORKSPACES: key.workspace_id,
        })
      ) {
        original.set(name, Deno.env.get(name));
        Deno.env.set(name, value);
      }
      const invite = { ...create, attendees: ["guest@example.org"] };
      const request = async () => {
        const response = await run("create", invite);
        assertEquals(
          response.logStatus,
          "success",
          response.result.content[0].text,
        );
        const id = JSON.parse(response.result.content[0].text).review_id;
        rows.get(id)!.approved = true;
        return id;
      };
      const id = await request();
      assertEquals(writes, 1);
      afterRead = () => Deno.env.delete("CALENDAR_INVITATION_WORKSPACES");
      assertEquals((await confirm(id)).logStatus, "error");
      assertEquals(writes, 1);
      afterRead = () => {};
      assertEquals((await run("create", invite)).logStatus, "error");
      Deno.env.set("CALENDAR_INVITATION_WORKSPACES", key.workspace_id);
      assertEquals((await confirm(id)).logStatus, "error");
      assertEquals((await confirm(await request())).logStatus, "success");
      assertEquals(writes, 2);
    } finally {
      for (const [name, value] of original) {
        if (value === undefined) Deno.env.delete(name);
        else Deno.env.set(name, value);
      }
    }
  } finally {
    globalThis.fetch = fetchFn;
    if (previous === undefined) Deno.env.delete("ENCRYPTION_KEY");
    else Deno.env.set("ENCRYPTION_KEY", previous);
  }
});

Deno.test("notification pilot requires the exact workspace, release, origin and provider", () => {
  const workspace = "00000000-0000-0000-0000-000000000001";
  const other = "00000000-0000-0000-0000-000000000002";
  const prod = "https://mcpemails.com";
  const staging = "https://staging.mcpemails.com";
  const env: Record<string, string> = {
    APP_URL: prod,
    CALENDAR_CONTACTS_RELEASE: "pilot",
    CALENDAR_INVITATION_WORKSPACES: other + ", " + workspace,
  };
  const policy = (app = prod, provider = "graph") =>
    invitationPolicy(app, workspace, provider, (name) => env[name]);
  assertEquals(policy(), "outlook");
  assertEquals(policy(staging), "off");
  assertEquals(policy(prod, "caldav"), "off");
  assertEquals(policy(prod, "google"), "off");
  env.APP_URL = staging;
  assertEquals(policy(staging), "test");
  assertEquals(policy(), "off");
  env.APP_URL = prod;
  env.APP_ENV = "staging";
  assertEquals(policy(), "off");
  env.APP_ENV = "production";
  env.CALENDAR_CONTACTS_RELEASE = "";
  assertEquals(policy(), "off");
  env.CALENDAR_CONTACTS_RELEASE = "pilot";
  for (const ids of ["", "*", other, workspace + ",*"]) {
    env.CALENDAR_INVITATION_WORKSPACES = ids;
    assertEquals(policy(), "off");
  }
});

Deno.test("Outlook pilot considers former guests and RSVP organizers and refuses recurring or ambiguous notifications", () => {
  const args = { ...create, attendees: ["guest@example.org"] };
  assertEquals(notificationRecipients(create, undefined, "off").size, 0);
  assertThrows(() => notificationRecipients(args, undefined, "off"));
  assertThrows(() => notificationRecipients(create, event, "off"));
  assertThrows(() => notificationRecipients(args, undefined, "test"));
  assertEquals(notificationRecipients(args, event, "outlook").size, 2);
  assertEquals(
    notificationRecipients(create, {
      ...event,
      attendees: [],
      invitation: true,
      organizer: "host@example.org",
    }, "outlook"),
    new Set(["host@example.org"]),
  );
  assertThrows(() =>
    notificationRecipients(
      { ...args, frequency: "weekly" },
      undefined,
      "outlook",
    )
  );
  assertThrows(() =>
    notificationRecipients(
      create,
      { ...event, recurrence: { series_id: "1" } },
      "outlook",
    )
  );
  for (
    const address of [
      "a@example.org,b@example.org",
      "a@.example.org",
      "a\u202e@example.org",
      "a@example.org\n",
    ]
  ) {
    assertThrows(() =>
      notificationRecipients(
        create,
        { ...event, attendees: [address] },
        "outlook",
      )
    );
  }
});
