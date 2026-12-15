export const workspace = "00000000-0000-0000-0000-000000000001";
export const ids = [
  "30e0584a-389a-42ad-9e04-20f8d3b84ffa",
  "bf5024c5-d181-406e-ab86-0788be2ee488",
];
export const addresses = ["staging-a@mcpemails.com", "staging-b@mcpemails.com"];
export const gateway = "http://backend:8080";
export const host = "fixture.invalid";

// Apply before loading supabase-js. Include stale lease sweeps and conditional
// writes, not just the first due query. PostgREST combines filters with AND.
export function scope(url: URL, method: string) {
  if (url.origin !== gateway || !url.pathname.startsWith("/rest/v1/")) {
    throw Error("network");
  }
  const table = url.pathname.slice("/rest/v1/".length);
  if (
    ["scheduled_sends", "triage_rules", "inboxes"].includes(table) &&
    method !== "POST"
  ) {
    url.searchParams.append("workspace_id", "eq." + workspace);
    url.searchParams.append(
      table === "inboxes" ? "id" : "inbox_id",
      "in.(" + ids.join(",") + ")",
    );
  }
  return url;
}
