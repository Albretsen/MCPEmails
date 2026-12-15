// Runs manually through the private backend. Takes a single approved account
// via stdin. No password, invitation, provider API call or credential output.
const base = "http://backend:8080/auth/v1";
const origin = "https://staging.mcpemails.com";
const fail = (check: string) => { throw new Error("Provisioning stopped: " + check); };
if (Deno.env.get("SUPABASE_URL") !== "http://backend:8080" || Deno.env.get("MCP_EU_DIRECT") !== "1") fail("deployment");
const email = (await new Response(Deno.stdin.readable).text()).trim().toLowerCase();
if (!/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) fail("expected one approved email");
const token = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!token) fail("missing key");
const headers = { "content-type": "application/json", authorization: "Bearer " + token };
async function request(path: string, init: RequestInit = {}) {
  return await fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(10000), ...init });
}
const settings = await (await request("/settings")).json();
if (settings.disable_signup !== true || settings.external?.google !== true) fail("Google and signup settings");
const response = await request("/authorize?provider=google&redirect_to=" + encodeURIComponent(origin + "/auth/callback"));
const location = response.headers.get("location");
if (response.status !== 302 || !location) fail("authorize " + response.status);
const redirect = new URL(location!);
if (redirect.origin !== "https://accounts.google.com" || redirect.searchParams.get("redirect_uri") !== origin + "/auth/v1/callback") {
  fail("incorrect OAuth redirect");
}
console.log("Google authorization redirect and closed registration verified");
const result = await request("/admin/users", {
  method: "POST", headers, body: JSON.stringify({ email, email_confirm: true }),
});
if (!result.ok) fail("admin create status " + result.status);
const account = await result.json();
if (account.email !== email || !account.email_confirmed_at) fail("account state");
console.log("Approved account provisioned without invitation");
