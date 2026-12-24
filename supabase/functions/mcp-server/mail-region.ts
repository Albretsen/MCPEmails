// Where hosted mailbox work may run. Rolled out in three steps with the
// Supabase secret MCP_EU_ROUTING (docs/runbooks/eu-processing.md):
//
//   unset    nothing changes.
//   route    links and internal calls ask for Frankfurt. Traffic that still
//            lands elsewhere is served and logged as `eu_region_stray`.
//   enforce  anything outside Frankfurt is refused with a 503.
//
// Only deployment settings select a policy, never a request header: x-region
// and forceFunctionRegion steer a call, SB_REGION says where it really runs.
// Only `enforce` may refuse. A typo or a missing APP_URL in any other mode
// must not take the product down, so it leaves routing as it was and logs.
export const MAIL_REGION = "eu-central-1";
const production = "https://swvaxorwumispmjaaszb.supabase.co";

export function mailPolicy(mode?: string, region?: string, project?: string, app?: string, env?: string) {
  const base = project?.replace(/\/+$/, "");
  const origin = app?.replace(/\/+$/, "");
  const target = env === "staging"
    ? origin === "https://staging.mcpemails.com" && base !== production && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base ?? "")
    : origin === "https://mcpemails.com" && base === production;
  const pinned = target && (mode === "route" || mode === "enforce");
  return {
    pinned,
    allowed: mode !== "enforce" || (pinned && region === MAIL_REGION),
    /** The switch is set but cannot take effect: wrong value, project or origin. */
    misconfigured: !!mode && !pinned,
    /** Served, but it would be refused under `enforce`. */
    stray: pinned && mode === "route" && region !== MAIL_REGION,
    download(url: string): string {
      if (!pinned) return url;
      const link = new URL(url);
      if (link.origin !== base) throw new Error("Unexpected attachment origin");
      link.searchParams.set("forceFunctionRegion", MAIL_REGION);
      return link.href;
    },
  };
}

export const mailRegion = mailPolicy(
  Deno.env.get("MCP_EU_ROUTING"), Deno.env.get("SB_REGION"), Deno.env.get("SUPABASE_URL"),
  Deno.env.get("APP_URL"), Deno.env.get("APP_ENV"),
);
if (mailRegion.misconfigured) {
  console.error(JSON.stringify({ event: "eu_region_misconfigured", refusing: !mailRegion.allowed }));
}

/**
 * The route for the log: the function and its first path segment. Anything
 * after that can be a download-link id, which opens an attachment.
 */
export function strayRoute(url: string): string {
  const [fn = "", route = ""] = new URL(url).pathname.replace(/^\/functions\/v1/, "").split("/").filter(Boolean);
  return [fn, route].filter((part) => /^[a-z][a-z-]{0,40}$/.test(part)).join("/");
}

/** Every entry point calls this first. A Response means: refuse, before reading the body. */
export function refuseRegion(req: Request, policy: Pick<typeof mailRegion, "allowed" | "stray"> = mailRegion): Response | null {
  if (!policy.allowed) return regionUnavailable();
  if (policy.stray) {
    console.warn(JSON.stringify({ event: "eu_region_stray", route: strayRoute(req.url), method: req.method, region: Deno.env.get("SB_REGION") ?? null }));
  }
  return null;
}

export function regionUnavailable(): Response {
  return Response.json({ error: "eu_region_unavailable" }, {
    status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "60" },
  });
}
