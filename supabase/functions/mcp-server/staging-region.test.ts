import { assertEquals } from "jsr:@std/assert@1";

// Deno shares environment variables between test modules. Restore them
// immediately after booting a misrouted worker with no network permissions.
async function bootMisroutedWorker() {
  const env = {
    APP_ENV: "staging",
    APP_URL: "https://staging.mcpemails.com",
    SB_REGION: "us-east-1",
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

const { handleRequest } = await bootMisroutedWorker();
const { stagingPolicy, STAGING_ORIGIN, STAGING_REGION, STAGING_PROJECT } = await import("./staging-region.ts");

Deno.test("staging trusts only Frankfurt runtime metadata and its own origin", () => {
  for (const region of [undefined, "", "us-east-1", "eu-west-2", "eu-central-2", "eu-north-1"]) {
    assertEquals(stagingPolicy("Staging ", STAGING_ORIGIN, region, false, STAGING_PROJECT).allowed, false);
    assertEquals(stagingPolicy(undefined, STAGING_ORIGIN + "/", region).allowed, false);
  }
  assertEquals(stagingPolicy("staging", "https://mcpemails.com", "eu-central-1", false, STAGING_PROJECT).allowed, false);
  assertEquals(stagingPolicy("staging", STAGING_ORIGIN, "eu-central-1", false, STAGING_PROJECT).allowed, true);
  assertEquals(stagingPolicy("production", "https://mcpemails.com", "us-east-1").allowed, true);
  assertEquals(stagingPolicy().allowed, true);
});

Deno.test("the hosted staging project stays restricted even if application markers drift", () => {
  for (const isolated of [false, true]) {
    for (const mode of [undefined, "production"]) {
      const restored = stagingPolicy(mode, undefined, "us-east-1", isolated, STAGING_PROJECT + "/");
      assertEquals(restored.restricted, true);
      assertEquals(restored.allowed, false);
      assertEquals(stagingPolicy(mode, STAGING_ORIGIN, "eu-central-1", isolated, STAGING_PROJECT).allowed, false);
    }
    for (const url of [undefined, "https://other.supabase.co"]) {
      assertEquals(stagingPolicy("staging", STAGING_ORIGIN, "eu-central-1", isolated, url).allowed, false);
    }
  }
});

Deno.test("staging pins download links, other deployments leave URLs alone", () => {
  const url = "https://example.invalid/functions/v1/mcp-server/download-link/id";
  assertEquals(stagingPolicy("staging", STAGING_ORIGIN, "eu-central-1").downloadUrl(url),
    url + "?forceFunctionRegion=eu-central-1");
  assertEquals(stagingPolicy().downloadUrl(url), url);
});

Deno.test("outside Frankfurt, direct, rewritten and scheduled paths refuse before reading the body", async () => {
  for (const path of [
    "", "/web", "/dispatch", "/triage-dispatch", "/download-link/id", "/subscription-followup",
    "/reminders-dispatch", "/morning-brief-dispatch", "/invoice-collection", "/triage-preview", "/approval-original",
    "/approval-draft-edit",
  ]) {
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

Deno.test("direct staging requires the isolated runtime and exact internal gateway", () => {
  const direct = ["staging", STAGING_ORIGIN, undefined, true, "http://backend:8080", true] as const;
  const policy = stagingPolicy(...direct);
  assertEquals([policy.allowed, policy.staging, policy.restricted], [true, true, true]);
  assertEquals(policy.downloadUrl(STAGING_ORIGIN + "/test"), STAGING_ORIGIN + "/test");
  for (const [index, value] of [[0, "production"], [1, "https://mcpemails.com"], [2, "us-east-1"],
    [2, "eu-central-1"], [3, false], [4, STAGING_PROJECT], [4, "http://backend:8080.evil"], [5, false]] as const) {
    const args: Parameters<typeof stagingPolicy> = [...direct];
    Object.assign(args, { [index]: value });
    assertEquals(stagingPolicy(...args).allowed, false);
  }
  assertEquals(stagingPolicy(undefined, undefined, undefined, false, "http://backend:8080").allowed, false);
});

Deno.test("storage opt-in never opens hosted staging or the private rehearsal", () => {
  const gate = (host: string, region?: string, isolated = true, direct = true, enabled = true) =>
    stagingPolicy("staging", STAGING_ORIGIN, region, isolated, host, direct, enabled);
  const backend = "http://backend:8080";
  assertEquals(gate(STAGING_PROJECT, "eu-central-1", false, false).storedAttachments, false);
  assertEquals(gate(backend, "eu-central-1").storedAttachments, false);
  assertEquals(gate(backend, undefined, false).storedAttachments, false);
  assertEquals(gate(backend, undefined, true, true, false).storedAttachments, false);
  assertEquals(stagingPolicy(undefined, undefined, undefined, true, undefined, false, true).storedAttachments, false);
  const direct = gate(backend);
  assertEquals(direct.storedAttachments, true);
  assertEquals(direct.restricted, true);
  const path = "upload/sign/attachment-uploads/fixture/id";
  const signed = "/storage/v1/object/" + path + "?token=synthetic";
  assertEquals(direct.signedTarget(backend + signed, path), STAGING_ORIGIN + signed);
  for (const bad of [STAGING_PROJECT + signed, backend + signed.replace("fixture", "other"), backend + signed.split("?")[0]]) {
    let blocked = false;
    try { direct.signedTarget(bad, path); } catch { blocked = true; }
    assertEquals(blocked, true);
  }
  const link = "/functions/v1/mcp-server/download-link/id";
  assertEquals(direct.downloadUrl(backend + link), STAGING_ORIGIN + link);
  assertEquals(stagingPolicy().storedAttachments, true);
});

Deno.test("managed features require the exact staging runtime and keep diagnostics restricted", () => {
  const hosted = ["staging", STAGING_ORIGIN, STAGING_REGION, false, STAGING_PROJECT, false, false, true] as const;
  const active = stagingPolicy(...hosted);
  assertEquals([active.allowed, active.restricted, active.storedAttachments, active.limitedFeatures], [true, true, true, false]);
  for (const [i, value] of [[0, "production"], [1, ""], [2, "us-east-1"], [2, undefined], [3, true], [4, ""], [5, true], [7, false]] as const) {
    const args: Parameters<typeof stagingPolicy> = [...hosted];
    Object.assign(args, { [i]: value });
    const blocked = stagingPolicy(...args);
    assertEquals([blocked.managed, blocked.storedAttachments, blocked.limitedFeatures], [false, false, true]);
  }
});

Deno.test("production mail routing can be rehearsed before enforcing Frankfurt", () => {
  const project = "https://swvaxorwumispmjaaszb.supabase.co";
  const prod = (mode?: string, region?: string, url = project) =>
    stagingPolicy("production", "https://mcpemails.com", region, false, url, false, false, false, mode);
  const link = project + "/functions/v1/mcp-server/download-link/example";
  assertEquals(prod(undefined, "us-east-1").downloadUrl(link), link);
  assertEquals(prod("route", "us-east-1").allowed, true);
  assertEquals(prod("route").downloadUrl(link), link + "?forceFunctionRegion=eu-central-1");
  for (const region of [undefined, "", "us-east-1", "eu-west-2", "eu-north-1"]) {
    assertEquals(prod("enforce", region).allowed, false);
  }
  const live = prod("enforce", STAGING_REGION);
  assertEquals(live.allowed, true);
  assertEquals(live.pinEU, true);
  assertEquals(live.staging, false);
  assertEquals(live.limitedFeatures, false);
  assertEquals(prod("typo", STAGING_REGION).allowed, false);
  assertEquals(prod("enforce", STAGING_REGION, project + ".invalid").allowed, false);
  assertEquals(prod("route", "us-east-1", STAGING_PROJECT).allowed, false);
});
