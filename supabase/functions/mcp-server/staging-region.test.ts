import { assertEquals } from "jsr:@std/assert@1";

// Each Deno test file runs in its own worker. Import the real handler as a
// misrouted staging worker with no network permissions.
Deno.env.set("APP_ENV", "staging");
Deno.env.set("APP_URL", "https://staging.mcpemails.com");
Deno.env.set("SB_REGION", "us-east-1");
Deno.env.set("MCP_SERVER_NO_LISTEN", "1");
Deno.env.set("SUPABASE_URL", "https://example.invalid");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "fake");
const { stagingPolicy, STAGING_ORIGIN } = await import("./staging-region.ts");
const { handleRequest } = await import("./index.ts");

Deno.test("staging trusts only Frankfurt runtime metadata and its own origin", () => {
  for (const region of [undefined, "", "us-east-1", "eu-west-2", "eu-central-2", "eu-north-1"]) {
    assertEquals(stagingPolicy("Staging ", STAGING_ORIGIN, region).allowed, false);
    assertEquals(stagingPolicy(undefined, STAGING_ORIGIN + "/", region).allowed, false);
  }
  assertEquals(stagingPolicy("staging", "https://mcpemails.com", "eu-central-1").allowed, false);
  assertEquals(stagingPolicy("staging", STAGING_ORIGIN, "eu-central-1").allowed, true);
  assertEquals(stagingPolicy("production", "https://mcpemails.com", "us-east-1").allowed, true);
  assertEquals(stagingPolicy().allowed, true);
});

Deno.test("staging pins download links, other deployments leave URLs alone", () => {
  const url = "https://example.invalid/functions/v1/mcp-server/download-link/id";
  assertEquals(stagingPolicy("staging", STAGING_ORIGIN, "eu-central-1").downloadUrl(url),
    url + "?forceFunctionRegion=eu-central-1");
  assertEquals(stagingPolicy().downloadUrl(url), url);
});

Deno.test("outside Frankfurt, direct, rewritten and scheduled paths refuse before reading the body", async () => {
  for (const path of ["", "/web", "/dispatch", "/triage-dispatch", "/download-link/id"]) {
    const req = new Request("https://example.invalid/mcp-server" + path + "?forceFunctionRegion=eu-central-1", {
      method: "POST",
      headers: { "x-region": "eu-central-1", "x-sb-edge-region": "eu-central-1" },
      body: "unread",
    });
    const res = await handleRequest(req);
    assertEquals(req.bodyUsed, false);
    assertEquals(res.status, 503);
    assertEquals(res.headers.get("cache-control"), "no-store");
    assertEquals(await res.json(), { error: "eu_region_unavailable" });
  }
});
