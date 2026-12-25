import { mailPolicy, MAIL_REGION, refuseRegion, regionUnavailable, strayRoute } from "./mail-region.ts";

const project = "https://swvaxorwumispmjaaszb.supabase.co";
const app = "https://mcpemails.com";
const link = project + "/functions/v1/mcp-server/download-link/123?token=test";
function check(ok: boolean) {
  if (!ok) throw new Error("Unexpected regional routing policy");
}

Deno.test("unset mode leaves existing callers unchanged", () => {
  const policy = mailPolicy();
  check(policy.allowed && !policy.pinned && policy.download(link) === link);
});

Deno.test("route steers new links while accepting legacy traffic", () => {
  const policy = mailPolicy("route", "us-east-1", project, app);
  check(policy.allowed && policy.pinned);
  const url = new URL(policy.download(link + "&forceFunctionRegion=us-east-1"));
  check(url.searchParams.get("token") === "test" && url.searchParams.getAll("forceFunctionRegion").join() === MAIL_REGION);
  let rejected = false;
  try { policy.download("https://example.invalid/"); } catch { rejected = true; }
  check(rejected);
});

Deno.test("only the deployment region authorizes enforcement", () => {
  check(mailPolicy("enforce", MAIL_REGION, project, app).allowed);
  for (const region of [undefined, "", "us-east-1", "eu-west-1"]) {
    check(!mailPolicy("enforce", region, project, app).allowed);
  }
  // Enforcement on the wrong project or without its origin fails closed.
  check(!mailPolicy("enforce", MAIL_REGION, project, app, "staging").allowed);
  check(!mailPolicy("enforce", MAIL_REGION, "https://other.supabase.co", app).allowed);
  check(!mailPolicy("enforce", MAIL_REGION, project, undefined).allowed);
  check(regionUnavailable().status === 503);
});

Deno.test("isolated staging must use its own project and staging origin", () => {
  const origin = "https://staging.mcpemails.com";
  check(mailPolicy("enforce", MAIL_REGION, "https://example.supabase.co", origin, "staging").allowed);
  check(!mailPolicy("enforce", MAIL_REGION, project, origin, "staging").allowed);
});

Deno.test("a typo or a missing APP_URL never takes the product down outside enforce", () => {
  for (const policy of [
    mailPolicy("1", "us-east-1", project, app),
    mailPolicy("Enforce", "us-east-1", project, app),
    mailPolicy("route", "us-east-1", project, undefined),
    mailPolicy("route", "us-east-1", "https://other.supabase.co", app),
    mailPolicy("route", "us-east-1", project, app, "staging"),
  ]) {
    check(policy.allowed && policy.misconfigured && !policy.pinned && !policy.stray && policy.download(link) === link);
  }
  check(!mailPolicy().misconfigured && !mailPolicy("route", MAIL_REGION, project, app).misconfigured);
});

Deno.test("route mode serves and logs a stray caller, without the download id", () => {
  check(mailPolicy("route", "us-east-1", project, app).stray);
  check(!mailPolicy("route", MAIL_REGION, project, app).stray && !mailPolicy(undefined, "us-east-1", project, app).stray);
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (line: string) => void lines.push(line);
  try {
    check(refuseRegion(new Request(link), { allowed: true, stray: true }) === null);
    check(refuseRegion(new Request(link), { allowed: true, stray: false }) === null);
  } finally {
    console.warn = original;
  }
  check(lines.length === 1 && JSON.parse(lines[0]).route === "mcp-server/download-link");
  check(!lines[0].includes("123") && !lines[0].includes("token"));
  check(strayRoute(project + "/client-api/7f3a9c/secret") === "client-api");
});

Deno.test("a refused request is answered before its body is read", () => {
  const req = new Request(project + "/functions/v1/mcp-server", { method: "POST", body: "private" });
  check(refuseRegion(req, { allowed: false, stray: false })?.status === 503 && !req.bodyUsed);
});

Deno.test("all six functions ask before doing anything else", async () => {
  for (const fn of ["mcp-server", "client-api", "attachment-extract", "system-notify", "synthetic-monitor", "outlook-token-refresh"]) {
    const source = await Deno.readTextFile(new URL(`../${fn}/index.ts`, import.meta.url));
    const entry = source.slice(source.search(fn === "mcp-server" ? /function handleRequest\(req: Request\)/ : /Deno\.serve\(/));
    const first = entry.slice(entry.search(/\{\n|=> /)).split("\n").slice(0, 2).join("\n");
    check(first.includes("refuseRegion("));
  }
});
