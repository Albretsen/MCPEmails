import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { contactHost, getRollout, rolloutPolicy } from "./rollout.ts";

Deno.test("Contacts require exact app origins and explicit rollout to this workspace", () => {
  for (
    const origin of ["https://mcpemails.com", "https://staging.mcpemails.com"]
  ) assertEquals(contactHost(origin), true);
  for (
    const origin of [
      undefined,
      "",
      "https://mcpemails.com/",
      "http://mcpemails.com",
      "https://staging.mcpemails.com.example.org",
      "https://preview.mcpemails.com",
      "https://mcpemails.com:443",
    ]
  ) assertEquals(contactHost(origin), false);
  const active = {
    enabled: true,
    contact_providers: ["graph", "carddav"],
    workspace_ids: ["w"],
  };
  for (
    const policy of [
      null,
      {},
      { ...active, enabled: false },
      { ...active, workspace_ids: [] },
      { ...active, workspace_ids: ["other"] },
      { ...active, contact_providers: ["bad", "graph"] },
      { ...active, contact_providers: [] },
    ]
  ) {
    const off = rolloutPolicy({
      ...policy,
      contact_writes: true,
      contact_imports: true,
    }, "w");
    assertEquals(off.contactProviders, []);
    assertEquals(off.contactWrites, false);
  }
  const gated = rolloutPolicy(active, "w");
  assertEquals(gated.contact("graph"), true);
  assertEquals(gated.contact("google"), false);
  assertEquals(gated.contact("vcf"), false);
  assertEquals(gated.contactWrites, false);
  const all = rolloutPolicy({
    ...active,
    workspace_ids: null,
    contact_imports: true,
    contact_writes: true,
  }, "other");
  assertEquals(all.contactProviders, ["graph", "carddav", "vcf"]);
  assertEquals(all.contactWrites, true);
});

Deno.test("Contact policy is read fresh by singleton id and fails closed on missing or unavailable data", async () => {
  let requests = 0;
  const row = {
    enabled: true,
    contact_providers: ["google"],
    workspace_ids: null,
  };
  const db = {
    from(table: string) {
      assertEquals(table, "contact_rollout");
      return {
        select(columns: string) {
          assertEquals(
            columns,
            "enabled,contact_providers,contact_imports,contact_writes,workspace_ids",
          );
          return {
            eq(key: string, value: boolean) {
              assertEquals([key, value], ["id", true]);
              return {
                maybeSingle() {
                  requests++;
                  if (requests === 1) return { data: row };
                  if (requests === 2) return { data: row, error: {} };
                  if (requests === 3) return { data: null };
                  throw new Error("Unavailable");
                },
              };
            },
          };
        },
      };
    },
  };
  for (const expected of [true, false, false, false]) {
    assertEquals((await getRollout(db, "w")).contact("google"), expected);
  }
  assertEquals(requests, 4);
});
