import { assertEquals } from "jsr:@std/assert@1";
import { briefAddressAllowed, parseOutboundAllowlist } from "./outbound-allowlist.ts";

async function bootStagingWorker() {
  const env = {
    APP_ENV: "staging",
    APP_URL: "https://staging.mcpemails.com",
    SB_REGION: "eu-central-1",
    MCP_SERVER_NO_LISTEN: "1",
    SUPABASE_URL: "https://wwsstwvvkjfqmuuasecu.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "fake",
  };
  const before = Object.keys(env).map((name) => [name, Deno.env.get(name)] as const);
  try {
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    return await import("./index.ts");
  } finally {
    for (const [key, value] of before) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

const { handleRequest } = await bootStagingWorker();

Deno.test("hosted staging refuses invoice exports and unattended work without a recipient allowlist", async () => {
  const env = { DISPATCH_SECRET: "test-dispatch", OUTBOUND_RECIPIENT_ALLOWLIST: "" };
  const before = Object.keys(env).map((name) => [name, Deno.env.get(name)] as const);
  try {
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    const post = (route: string, body: unknown, auth = true) =>
      handleRequest(new Request("https://wwsstwvvkjfqmuuasecu.supabase.co" + "/functions/v1/mcp-server/" + route, {
        method: "POST",
        headers: auth ? { authorization: "Bearer fake", "x-dispatch-secret": env.DISPATCH_SECRET } : {},
        body: JSON.stringify(body),
      }));
    const deliver = { operation: "deliver", manual: true };
    assertEquals((await post("invoice-collection", deliver, false)).status, 401);
    for (const type of ["email", "google_drive", "onedrive"]) {
      for (const manual of [false, true]) {
        const res = await post("invoice-collection", { ...deliver, manual, destination: { type } });
        assertEquals(res.status, 403);
        assertEquals(await res.json(), { error: "invoice_delivery_disabled" });
      }
    }
    for (const operation of ["scan", "read"]) {
      assertEquals((await post("invoice-collection", { operation })).status, 400); // still validates IDs
    }
    for (const path of ["dispatch", "triage-dispatch", "morning-brief-dispatch"]) {
      assertEquals((await post(path, {}, false)).status, 401);
      const res = await post(path, {});
      assertEquals(res.status, 503);
      assertEquals(await res.json(), { error: "outbound_allowlist_missing" });
    }
  } finally {
    for (const [key, value] of before) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});

Deno.test("morning brief source and target must be single allowlisted mailbox addresses", () => {
  const list = parseOutboundAllowlist("staging-a@mcpemails.com, @test.invalid");
  assertEquals(briefAddressAllowed("Staging-A@mcpemails.com", list), true);
  assertEquals(briefAddressAllowed("test@test.invalid", list), true);
  assertEquals(briefAddressAllowed("staging-a@mcpemails.com", null), false);
  for (const address of ["", "other@mcpemails.com", "other@sub.test.invalid", "a@b@test.invalid", "two, test@test.invalid"]) {
    assertEquals(briefAddressAllowed(address, list), false);
  }
});
