// Only runs on the closed Compose network. Do not log bodies or tokens.
const root = "http://backend:8080";
const origin = "https://app-staging.mcpemails.com";
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
async function probe(path: string, expected: number, init: RequestInit = {}) {
  const response = await fetch(root + path, { redirect: "error", signal: AbortSignal.timeout(15000), ...init });
  if (response.status !== expected) throw new Error(path + " unexpected status " + response.status);
  return response;
}
await probe("/healthz", 200);
await probe("/auth/v1/health", 200);
const settings = await (await probe("/auth/v1/settings", 200)).json();
if (settings.disable_signup !== true || settings.external?.anonymous === true) throw new Error("Signups enabled");
await probe("/storage/v1/bucket", 403);
await probe("/functions/v1/system-notify", 403);
await probe("/api/mcp", 401, { method: "POST" });
await probe("/functions/v1/client-api/session", 401);
await probe("/functions/v1/attachment-extract", 401, { method: "POST" });
await probe("/functions/v1/outlook-token-refresh", 401, { method: "POST" });
const login = await probe("/auth/v1/token?grant_type=password", 200, {
  method: "POST", headers: { apikey: anon, origin, "content-type": "application/json" },
  body: JSON.stringify({ email: "eustaging@fixture.invalid", password: (await Deno.readTextFile("/run/check")).trim() }),
});
if (login.headers.get("access-control-allow-origin") !== origin) throw new Error("Auth CORS");
const { access_token } = await login.json();
const headers = { apikey: anon, origin, authorization: "Bearer " + access_token };
await probe("/auth/v1/user", 200, { headers });
const workspaces = await (await probe("/rest/v1/workspaces?select=id", 200, { headers })).json();
if (workspaces.length !== 1) throw new Error("workspace isolation");
const session = await probe("/functions/v1/client-api/session", 200, { headers });
if (session.headers.get("access-control-allow-origin") !== origin) throw new Error("Client CORS");
await probe("/auth/v1/logout?scope=local", 204, { method: "POST", headers });
console.log("Gateway, Auth, PostgREST, client session, MCP and worker guards passed");
