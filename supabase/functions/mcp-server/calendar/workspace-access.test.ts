import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { calendarCall, calendarListing } from "./service.ts";
import { contactCall, hasAddressBook } from "../contacts/service.ts";
import { contactWriteListing } from "../contacts/writes.ts";
import { rolloutPolicy } from "../calendar-rollout.ts";

const app = "https://staging.mcpemails.com";
const policy = {
  enabled: true,
  calendar_providers: ["graph"],
  contact_providers: ["graph"],
  writes: true,
  contact_writes: true,
  workspace_ids: ["team", "other"],
};
const key = {
  created_by: "alice",
  workspace_id: "team",
  id: "primary",
  scopes: ["manage:contacts"],
};
const review_id = "00000000-0000-4000-9000-000000000001";

// The test uses the real query builder, simulating only the PostgREST responses.
// A second user in the same workspace and the same user in another workspace
// deliberately have grants of their own. Neither may consume Alice's review.
function fixture(shared = true) {
  const requests: URL[] = [];
  const roles = new Map([["team:alice", "member"], ["team:bob", "admin"], [
    "other:alice",
    "owner",
  ]]);
  const db = createClient("https://db.example.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input) => {
        const url = new URL(String(input));
        requests.push(url);
        const table = url.pathname.split("/").at(-1);
        const params = url.searchParams;
        const value = (name: string) => params.get(name)?.slice(3);
        const user = value("user_id"),
          workspace = value("workspace_id"),
          apiKey = value("api_key_id");
        const reply = (data: unknown) => Promise.resolve(Response.json(data));
        if (table === "calendar_rollout") return reply([policy]);
        if (table === "workspace_members") {
          const role = roles.get(workspace + ":" + user);
          return reply(role ? [{ role }] : []);
        }
        if (table === "rate_limit_check") return reply(true);
        if (
          table === "calendar_reviews" || table === "contact_reviews"
        ) return reply([]);
        const grant = [
          ["team", "alice", "primary"],
          ["team", "bob", "second"],
          ["other", "alice", "third"],
        ].find(([w, u, k]) => workspace === w && user === u && apiKey === k);
        if (!grant) return reply([]);
        return reply([{
          id: "grant-" + apiKey,
          provider: "graph",
          can_write: true,
          writes: true,
          calendar_grants: shared ? { main: "write" } : {},
        }]);
      },
    },
  });
  return { db, roles, requests };
}

Deno.test("calendar and book discovery requires the current operator, workspace and exact key", async () => {
  const { db, roles } = fixture();
  async function expect(actor: typeof key, allowed: boolean) {
    const policyForKey = rolloutPolicy(policy, actor.workspace_id);
    const tools = await calendarListing(db, actor, policyForKey);
    assertEquals(tools.some((t) => t.name === "calendar_list"), allowed);
    assertEquals(tools.some((t) => t.name === "calendar_confirm"), allowed);
    assertEquals(await hasAddressBook(db, actor, policyForKey), allowed);
    assertEquals(
      (await contactWriteListing(db, actor, policyForKey)).length > 0,
      allowed,
    );
  }
  for (const role of ["owner", "admin", "member", "viewer", "unknown"]) {
    roles.set("team:alice", role);
    await expect(key, ["owner", "admin", "member"].includes(role));
  }
  roles.set("team:alice", "member");
  await expect({ ...key, id: "second" }, false);
  await expect({ ...key, created_by: "bob" }, false);
  await expect({ ...key, workspace_id: "other" }, false);
  roles.delete("team:alice");
  await expect(key, false);
  assertEquals(
    (await calendarCall(db, key, "calendar_list", {}, app)).logErrorCode,
    "calendar_access",
  );
  assertEquals(
    (await contactCall(db, key, "address_book_list", {}, app)).logStatus,
    "error",
  );
});

Deno.test("a key without a calendar gets the link to connect one", async () => {
  const { db } = fixture();
  const call = await calendarCall(
    db,
    { ...key, id: "second" },
    "calendar_list",
    {},
    app,
  );
  assertEquals(call.logErrorCode, "calendar_access");
  const message = call.result.content[0].text;
  assert(message.includes("MCP key") && message.includes("Availability only"));
  assert(message.includes("Wait for setup"));
  assert(
    call.result.content[0].text.endsWith(": " + app + "/dashboard/calendars"),
  );
});

Deno.test("a teammate or second workspace cannot consume another approval, even using cached tool names", async () => {
  const { db, requests, roles } = fixture();
  for (
    const actor of [{ ...key, created_by: "bob", id: "second" }, {
      ...key,
      workspace_id: "other",
      id: "third",
    }]
  ) {
    assertEquals(
      (await calendarCall(db, actor, "calendar_confirm", { review_id }, app))
        .logErrorCode,
      "calendar_approval",
    );
    assertEquals(
      (await contactCall(db, actor, "contact_confirm", { review_id }, app))
        .logErrorCode,
      "contacts_approval",
    );
    const attempts = requests.filter((u) => u.pathname.endsWith("_reviews"));
    assertEquals(attempts.length, 2);
    for (const { searchParams: p } of attempts) {
      assertEquals(p.get("connection_id"), "in.(grant-" + actor.id + ")");
      assertEquals(p.get("id"), "eq." + review_id);
      assertEquals(p.get("approved"), "eq.true");
      assert(p.get("expires_at")?.startsWith("gt."));
    }
    requests.length = 0;
  }
  roles.delete("team:alice");
  assertEquals(
    (await calendarCall(db, key, "calendar_confirm", { review_id }, app))
      .logErrorCode,
    "calendar_access",
  );
  assertEquals(
    (await contactCall(db, key, "contact_confirm", { review_id }, app))
      .logErrorCode,
    "contacts_access",
  );
  assert(!requests.some((u) => u.pathname.endsWith("_reviews")));
});

Deno.test("a connected account without calendar grants needs selection, not reconnection", async () => {
  const { db } = fixture(false);
  const call = await calendarCall(db, key, "calendar_list", {}, app);
  assertEquals(call.logErrorCode, "calendar_access");
  assert(call.result.content[0].text.includes("Select at least one calendar"));
  assert(call.result.content[0].text.endsWith(app + "/dashboard/calendars"));
});
