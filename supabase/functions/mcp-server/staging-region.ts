// Policy is set by the deployment, never by a request header or URL.
// x-region/forceFunctionRegion steer traffic. Only the runtime's SB_REGION
// decides whether this worker may handle it, including direct function calls.
// This does not restrict upstream TLS termination or platform access.
import { restrictDiagnostics } from "./core-diagnostics.ts";

export const STAGING_REGION = "eu-central-1";
export const STAGING_ORIGIN = "https://staging.mcpemails.com";

// SUPABASE_URL is supplied by the platform. Losing both application
// markers during a restore must not turn this project into production.
export const STAGING_PROJECT = "https://wwsstwvvkjfqmuuasecu.supabase.co";

export function stagingPolicy(appEnv?: string, appUrl?: string, region?: string, isolated = false, projectUrl?: string, direct = false, attachments = false, managedFeatures = false, productionMode?: string) {
  const origin = appUrl?.trim().replace(/\/+$/, "");
  const stagingEnv = appEnv?.trim().toLowerCase() === "staging";
  const stagingProject = projectUrl?.trim().replace(/\/+$/, "") === STAGING_PROJECT;
  // A direct worker has a fixed Docker-only gateway and no Supabase region.
  // The operator verifies German placement separately, before startup.
  const gateway = projectUrl === "http://backend:8080";
  const staging = direct || gateway || stagingEnv || origin === STAGING_ORIGIN || stagingProject;
  const directReady = direct && isolated && gateway && region === undefined &&
    appEnv === "staging" && appUrl === STAGING_ORIGIN;
  const hosted = !direct && stagingEnv && stagingProject && origin === STAGING_ORIGIN && region === STAGING_REGION;
  // Route links and subrequests first. Enable enforcement only after clients
  // and scheduled senders have moved. Never grant staging capabilities here.
  const production = !staging && !isolated && origin === "https://mcpemails.com" &&
    projectUrl?.replace(/\/+$/, "") === "https://swvaxorwumispmjaaszb.supabase.co";
  const routeEU = production && (productionMode === "route" || productionMode === "enforce");
  const productionAllowed = !productionMode ||
    (routeEU && (productionMode === "route" || region === STAGING_REGION));
  // The deployment opt-in only affects feature availability. Never relax the
  // runtime check, diagnostic redaction or isolation of a private rehearsal.
  const managed = managedFeatures && hosted && !isolated;
  return {
    staging,
    pinEU: staging || routeEU,
    managed,
    limitedFeatures: (staging || isolated) && !managed,
    storedAttachments: managed || (!staging && !isolated) || (directReady && attachments),
    signedTarget(url: string, path: string): string {
      if (!directReady) return url;
      const target = new URL(url);
      if (!attachments || target.origin !== projectUrl || target.pathname !== "/storage/v1/object/" + path ||
        target.username || target.password || target.hash || !target.searchParams.get("token")) {
        throw new Error("Unexpected signed attachment target");
      }
      return STAGING_ORIGIN + target.pathname + target.search;
    },
    // A local private deployment has no Supabase regional attestation.
    // It can opt into the same feature restrictions, never out of staging.
    restricted: staging || isolated,
    // Refuse conflicting configuration rather than linking to production.
    allowed: staging ? directReady || hosted : productionAllowed,
    // Links used by browsers cannot set x-region.
    downloadUrl(url: string): string {
      if (directReady && url.startsWith(projectUrl + "/functions/v1/mcp-server/download-link/")) {
        return STAGING_ORIGIN + url.slice(projectUrl.length);
      }
      if ((!staging && !routeEU) || directReady) return url;
      const target = new URL(url);
      target.searchParams.set("forceFunctionRegion", STAGING_REGION);
      return target.href;
    },
  };
}

export const policy = stagingPolicy(
  Deno.env.get("APP_ENV"), Deno.env.get("APP_URL"), Deno.env.get("SB_REGION"),
  Deno.env.get("MCP_EU_CORE") === "1", Deno.env.get("SUPABASE_URL"), Deno.env.get("MCP_EU_DIRECT") === "1",
  Deno.env.get("MCP_EU_ATTACHMENTS") === "1", Deno.env.get("MCP_EU_MANAGED_FEATURES") === "1",
  Deno.env.get("MCP_EU_ROUTING"),
);
if (policy.restricted) restrictDiagnostics(console);

export function regionUnavailable(): Response {
  return Response.json({ error: "eu_region_unavailable" }, {
    status: 503,
    headers: { "Cache-Control": "no-store", "Retry-After": "60" },
  });
}
