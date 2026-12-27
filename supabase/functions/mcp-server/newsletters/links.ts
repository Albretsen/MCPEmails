/**
 * Which links lead nowhere. The addresses come from a stranger's text, so every
 * host is approved by the caller before it is asked, redirects included (see
 * one-click-post.ts for the reasoning).
 */
import type { ReviewedLink } from "./views.ts";

export interface LinkDeps {
  fetch: typeof fetch;
  /**
   * False for anything that is not a public host. A name that does not resolve
   * should pass, so that `fetch` can say so, or throw with `code:
   * "host_not_found"`; a plain false leaves the link as unknown.
   */
  hostAllowed(host: string): Promise<boolean>;
}

/** A host guard's verdict, as `hostAllowed`. A name that does not exist is a dead link, and is never asked. */
export const publicHost = (guard: (host: string) => Promise<{ ok: true } | { ok: false; code: string }>) => async (host: string) => {
  const verdict = await guard(host);
  if (!verdict.ok && verdict.code === "host_not_found") throw Object.assign(new Error("no such host"), { code: "host_not_found" });
  return verdict.ok;
};

const TIMEOUT_MS = 5_000;
const MOST_LINKS = 25;
const MOST_REDIRECTS = 5;

function noSuchHost(error: unknown): boolean {
  const e = error as { code?: string; message?: string; cause?: unknown } | null;
  if (!e) return false;
  if (e.code === "host_not_found" || e.code === "ENOTFOUND") return true;
  if (/failed to lookup address|name or service not known|nodename nor servname|ENOTFOUND|no such host/i.test(e.message ?? "")) {
    return true;
  }
  return e.cause !== undefined && noSuchHost(e.cause);
}

function askable(url: string, base?: URL): URL | null {
  try {
    const parsed = new URL(url, base);
    const web = parsed.protocol === "https:" || parsed.protocol === "http:";
    // A port of its own is not a web page we should knock on.
    return web && !parsed.port && !parsed.username && !parsed.password ? parsed : null;
  } catch {
    return null;
  }
}

async function ask(start: URL, deps: LinkDeps, method: "HEAD" | "GET"): Promise<number | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url: URL | null = start;
  for (let hop = 0; url && hop <= MOST_REDIRECTS; hop++) {
    if (!await deps.hostAllowed(url.hostname)) return null;
    const response: Response = await deps.fetch(url.href, {
      method,
      redirect: "manual",
      credentials: "omit",
      headers: { "User-Agent": "MCPEmails-LinkCheck/1.0 (+https://mcpemails.com)" },
      signal,
    });
    await response.body?.cancel().catch(() => {});
    const next = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !next) return response.status;
    url = askable(next, url);
  }
  return null;
}

async function isDead(start: URL, deps: LinkDeps): Promise<boolean> {
  try {
    let status: number | null = null;
    try {
      status = await ask(start, deps, "HEAD");
    } catch (error) {
      if (noSuchHost(error)) return true;
    }
    // Plenty of sites refuse HEAD, or answer it wrongly.
    if (status === null || status >= 400) status = await ask(start, deps, "GET");
    return status === 404 || status === 410;
  } catch (error) {
    return noSuchHost(error);
  }
}

export async function deadLinks(links: ReviewedLink[], deps: LinkDeps): Promise<string[]> {
  const urls = [...new Set(links.map((l) => l.url))].flatMap((url) => {
    const parsed = askable(url);
    return parsed ? [{ url, parsed }] : [];
  }).slice(0, MOST_LINKS);
  const dead = await Promise.all(urls.map(({ parsed }) => isDead(parsed, deps)));
  return urls.filter((_, i) => dead[i]).map((u) => u.url);
}
