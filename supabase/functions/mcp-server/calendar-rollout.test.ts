import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  calendarEnabled,
  calendarStaging,
  getRollout,
  rolloutMode,
  rolloutPolicy,
} from "./calendar-rollout.ts";
import { calendarCall, calendarListing } from "./calendar/service.ts";

const active = {
  enabled: true,
  calendar_providers: ["google", "migadu"],
  contact_providers: ["graph"],
  writes: true,
  workspace_ids: null,
};
const key = {
  created_by: crypto.randomUUID(),
  workspace_id: crypto.randomUUID(),
  id: crypto.randomUUID(),
  scopes: [],
};

Deno.test("calendar rollout is staging only, fail closed and independent by workspace and provider", async () => {
  assert(calendarStaging("https://staging.mcpemails.com"));
  for (
    const url of [
      undefined,
      "https://mcpemails.com",
      "https://staging.mcpemails.com.example.com",
    ]
  ) {
    assert(!calendarStaging(url));
  }
  for (
    const row of [
      null,
      { ...active, enabled: false },
      { ...active, workspace_ids: [] },
      { ...active, workspace_ids: [crypto.randomUUID()] },
      { ...active, workspace_ids: undefined },
    ]
  ) {
    const deny = rolloutPolicy(row, key.workspace_id);
    assert(
      !deny.writes && !deny.contact("graph") && !deny.calendar("google", ""),
    );
  }
  const denied = await getRollout({
    from() {
      throw Error("timeout");
    },
  }, key.workspace_id);
  assert(
    !denied.writes && !denied.contactProviders.length &&
      !denied.calendarProviders.length,
  );
  const policy = rolloutPolicy(
    { ...active, workspace_ids: [key.workspace_id] },
    key.workspace_id,
  );
  assert(
    policy.writes && policy.contact("graph") && policy.calendar("google", ""),
  );
  assert(!policy.contact("google") && !policy.calendar("graph", ""));
  assert(policy.calendar("caldav", "a@example.org · cdav.migadu.com"));
  assert(!policy.calendar("caldav", "a@example.org · dav.example.org"));
  assert(!policy.calendar("caldav", "cdav.migadu.com"));
  const custom = rolloutPolicy(
    { ...active, calendar_providers: ["custom"] },
    key.workspace_id,
  );
  for (
    const host of [
      "calendar.zoho.eu",
      "caldav.fastmail.com",
      "cdav.migadu.com.",
      "caldav.icloud.com",
      "p32-caldav.icloud.com",
      "dav.mailbox.org",
    ]
  ) {
    assert(!custom.calendar("caldav", "a@example.org · " + host));
  }
  assert(custom.calendar("caldav", "a@example.org · dav.example.org"));
});

Deno.test("a paused provider or calendar write denies direct calls even for a cached tool list", async () => {
  const grant = {
    id: crypto.randomUUID(),
    provider: "google",
    account: "a@example.org",
    can_write: true,
    calendar_grants: { primary: "write" },
    grant_revision: crypto.randomUUID(),
  };
  let writes = true, enabled = true, role = "owner";
  let provider = "google";
  const db = {
    from(table: string) {
      assert(
        ["calendar_connections", "workspace_members", "calendar_rollout"]
          .includes(table),
        "no approval consumption",
      );
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle() {
          return {
            data: table === "calendar_rollout"
              ? { ...active, enabled, writes, calendar_providers: [provider] }
              : { role },
          };
        },
        data: [grant],
      };
    },
  } as unknown as Parameters<typeof calendarListing>[0];
  const names = async () => (await calendarListing(db, key)).map((t) => t.name);
  const direct = async (expected: string) => {
    const result = await calendarCall(db, key, "calendar_confirm", {
      review_id: crypto.randomUUID(),
    }, "https://staging.mcpemails.com");
    assertEquals(result.logStatus, "error");
    assertEquals(result.logErrorCode, "calendar_access");
    assert(result.result.content[0].text.includes(expected), result.result.content[0].text);
  };
  assert((await names()).includes("calendar_confirm"));
  writes = false;
  const limited = await names();
  assert(
    limited.includes("calendar_events") &&
      !limited.includes("calendar_confirm") &&
      !limited.includes("calendar_create"),
  );
  await direct("requested calendar action");
  assertEquals(grant.calendar_grants.primary, "write");
  writes = true;
  provider = "graph";
  assertEquals(await names(), []);
  await direct("provider is unavailable");
  provider = "google";
  enabled = false;
  assertEquals(await names(), []);
  await direct("paused");
  enabled = true;
  role = "viewer";
  assertEquals(await names(), []);
});

Deno.test("contact editing and snapshot imports need distinct grants and respect global pauses", () => {
  const flags = {
    ...active,
    writes: false,
    contact_writes: true,
    contact_imports: true,
  };
  const enabled = rolloutPolicy(flags, key.workspace_id);
  assert(enabled.contactWrites && enabled.contact("vcf") && !enabled.writes);
  for (
    const row of [
      active,
      { ...flags, enabled: false },
      { ...flags, workspace_ids: [] },
      { ...flags, contact_providers: [] },
      { ...flags, contact_providers: ["unknown"] },
    ]
  ) {
    const policy = rolloutPolicy(row, key.workspace_id);
    assert(!policy.contactWrites && !policy.contact("vcf"));
  }
});

Deno.test("production requires an explicit pilot, exact origin and workspace cohort", async () => {
  assert(calendarEnabled("https://staging.mcpemails.com"));
  assert(!calendarEnabled("https://mcpemails.com"));
  assert(!calendarEnabled(undefined, "pilot"));
  assert(!calendarEnabled("https://mcpemails.com.example.com", "pilot"));
  assert(calendarEnabled("https://mcpemails.com", "pilot"));
  for (const ids of [null, [], ["other"], [key.workspace_id]]) {
    const db = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { ...active, workspace_ids: ids, contact_writes: true },
              error: null,
            }),
          }),
        }),
      }),
    };
    const policy = await getRollout(db, key.workspace_id, true);
    const admitted = !!ids?.includes(key.workspace_id);
    assertEquals(policy.writes, admitted);
    assertEquals(policy.contactWrites, admitted);
    assertEquals(policy.contact("graph"), admitted);
    assertEquals(policy.calendar("caldav", "a · cdav.migadu.com"), admitted);
    assert(!policy.calendar("google", ""));
  }
});

Deno.test("pilot excludes Google from both provider lists and existing grants while staging keeps it", async () => {
  const row = {
    ...active,
    workspace_ids: [key.workspace_id],
    calendar_providers: ["graph", "google", "migadu"],
    contact_providers: ["google", "graph", "carddav"],
    contact_imports: true,
    contact_writes: true,
  };
  const db = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: row, error: null }),
        }),
      }),
    }),
  };
  const staging = await getRollout(db, key.workspace_id);
  assert(staging.calendar("google", "") && staging.contact("google"));
  const pilot = await getRollout(db, key.workspace_id, true);
  assertEquals(pilot.calendarProviders, ["graph", "migadu"]);
  assertEquals(pilot.contactProviders, ["graph", "carddav", "vcf"]);
  assert(pilot.writes && pilot.contactWrites);
  assert(!pilot.calendar("google", "") && !pilot.contact("google"));
  row.calendar_providers = row.contact_providers = ["google"];
  const empty = await getRollout(db, key.workspace_id, true);
  assertEquals(empty.calendarProviders, []);
  assertEquals(empty.contactProviders, []);
  assert(!empty.writes && !empty.contactWrites);
});

Deno.test("public read release honors pauses and forbids writes, imports and Google", () => {
  const url = "https://mcpemails.com";
  assert(calendarEnabled(url, "read"));
  assert(!calendarEnabled(url + ".example.org", "read"));
  const mode = rolloutMode(url, "read");
  const row = {
    ...active,
    contact_imports: true,
    contact_writes: true,
    contact_providers: ["google", "graph", "carddav"],
  };
  const policy = rolloutPolicy(row, key.workspace_id, mode);
  assertEquals(policy.calendarProviders, ["migadu"]);
  assertEquals(policy.contactProviders, ["graph", "carddav"]);
  assert(!policy.writes && !policy.contactWrites);
  for (
    const restricted of [{ enabled: false }, { workspace_ids: [] }, {
      workspace_ids: ["elsewhere"],
    }]
  ) {
    const closed = rolloutPolicy(
      { ...row, ...restricted },
      key.workspace_id,
      mode,
    );
    assert(!closed.calendarProviders.length && !closed.contactProviders.length);
  }
});

Deno.test("production admits Google only for named workspaces or the general release", () => {
  const url = "https://mcpemails.com";
  const row = {
    ...active,
    workspace_ids: null,
    contact_providers: ["google", "graph"],
    contact_writes: true,
  };
  const read = (extra: Record<string, unknown>, workspace = key.workspace_id) =>
    rolloutPolicy({ ...row, ...extra }, workspace, rolloutMode(url, "read"));
  for (
    const extra of [
      {},
      { google_open: "true" },
      { google_workspace_ids: null },
      { google_workspace_ids: [crypto.randomUUID()] },
      { google_open: true, enabled: false },
      { google_workspace_ids: [key.workspace_id], enabled: false },
    ]
  ) {
    const closed = read(extra);
    assert(!closed.calendar("google", "") && !closed.contact("google"));
    assert(!closed.googleApproved && !closed.writes);
  }

  const named = { google_workspace_ids: [key.workspace_id] };
  const pilot = read(named);
  assert(pilot.calendar("google", "") && pilot.contact("google"));
  assert(pilot.googleApproved && pilot.writes);
  assert(!pilot.contactWrites && !pilot.googleContactWrites);
  assert(!read({ ...named, writes: false }).writes);
  const elsewhere = read(named, crypto.randomUUID());
  assert(!elsewhere.calendar("google", "") && !elsewhere.writes);
  assert(elsewhere.calendar("caldav", "a · cdav.migadu.com"));

  const open = read({ google_open: true });
  assert(open.calendar("google", "") && open.contact("google"));
  assert(open.googleApproved && !open.writes);
  const release = { google_open: true, google_event_writes: true };
  const publicGoogle = read(release);
  assert(publicGoogle.writes && publicGoogle.canWriteCalendar("google"));
  assert(!publicGoogle.canWriteCalendar("graph"));
  assert(!publicGoogle.canWriteCalendar("caldav"));
  assert(!publicGoogle.contactWrites && !publicGoogle.googleContactWrites);
  assert(!read({ ...release, writes: false }).writes);
  assert(!read({ ...release, google_open: false }).writes);
  assert(!read({ ...release, google_event_writes: "true" }).writes);
  assert(!read({ ...release, calendar_providers: ["migadu"] }).writes);
  // Removing Google from the provider lists still pauses it.
  assert(
    !read({ google_open: true, calendar_providers: ["migadu"] })
      .calendar("google", ""),
  );

  assertEquals(rolloutMode(url, "full"), "full");
  assert(calendarEnabled(url, "full"));
  const full = rolloutPolicy(row, key.workspace_id, "full");
  assert(full.writes && full.contactWrites && !full.googleContactWrites);
  assert(!full.calendar("google", ""));
});
