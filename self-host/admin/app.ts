// HTTP handler: routing, sign-in, form handling. No I/O of its own beyond the
// injected store, so tests drive it with a fake store (app_test.ts).

import {
  checkCredentials,
  clientAddress,
  isSameOrigin,
  LoginThrottle,
  readCookie,
  SESSION_COOKIE,
  SESSION_DAYS,
  sessionCookie,
  Sessions,
} from "./auth.ts";
import type { Config } from "./config.ts";
import type { Html } from "./html.ts";
import { type MessageKey, translator } from "./i18n.ts";
import type { Maintenance } from "./maintenance.ts";
import { UnreachableError } from "./rest.ts";
import { ALL_SCOPES, type InboxInput, type KeyInput, SERVICES, type Store, UUID_PATTERN } from "./store.ts";
import type { Flash, ViewContext } from "./views/layout.ts";
import {
  activityPage,
  editInboxPage,
  editKeyPage,
  homePage,
  keyCreatedPage,
  loginPage,
  scheduledPage,
} from "./views/pages.ts";

export const PAGE_SIZE = 100;

export interface AppDeps {
  config: Config;
  store: Store;
  maintenance: Pick<Maintenance, "last">;
  brand: { logoSvg: string; faviconUrl: string };
  /** Reads a static asset by its path under static/, or null if unknown. */
  readStatic: (path: string) => Promise<{ body: Uint8Array<ArrayBuffer>; type: string } | null>;
  now?: () => number;
}

// Inline styles stay allowed: password managers (Bitwarden and others) inject
// styled elements into the sign-in page. Scripts are 'self' only.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

const HTML_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Content-Security-Policy": CSP,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
};

const FLASH_KEYS: MessageKey[] = [
  "flash.inboxConnected",
  "flash.inboxUpdated",
  "flash.inboxDisconnected",
  "flash.keyUpdated",
  "flash.keyRevoked",
  "flash.notFound",
  "flash.invalidId",
  "flash.emailAndPassword",
  "flash.oneServer",
  "flash.unreachable",
  "flash.error",
];

// ── form parsing ─────────────────────────────────────────────────────────────

function text(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function port(form: FormData, key: string, fallback: number): number {
  const n = parseInt(text(form, key), 10);
  return n >= 1 && n <= 65535 ? n : fallback;
}

function inboxInput(form: FormData): InboxInput {
  const service = text(form, "service");
  const password = form.get("password");
  return {
    email: text(form, "email") || undefined,
    displayName: text(form, "display_name") || null,
    service: (SERVICES as readonly string[]).includes(service) ? service : "generic",
    imapHost: text(form, "imap_host") || null,
    imapPort: port(form, "imap_port", 993),
    smtpHost: text(form, "smtp_host") || null,
    smtpPort: port(form, "smtp_port", 465),
    username: text(form, "username") || null,
    // Passwords are not trimmed: spaces can be part of them.
    password: typeof password === "string" && password !== "" ? password : null,
  };
}

function keyInput(form: FormData, expiresAt: string | null): KeyInput {
  const scopes = form.getAll("scopes").map(String).filter((s) => (ALL_SCOPES as readonly string[]).includes(s));
  const inboxIds = form.getAll("inboxes").map(String).filter((id) => UUID_PATTERN.test(id));
  return {
    name: text(form, "name").slice(0, 100) || "key",
    scopes: scopes.length ? scopes : [...ALL_SCOPES],
    inboxIds: inboxIds.length ? inboxIds : null,
    expiresAt,
  };
}

// ── handler ──────────────────────────────────────────────────────────────────

export function createApp(deps: AppDeps): (req: Request) => Promise<Response> {
  const { config, store } = deps;
  const now = deps.now ?? Date.now;
  const t = translator(config.locale);
  const base = config.basePath;
  const sessions = new Sessions(config.adminPassword, now);
  const throttle = new LoginThrottle(5, 15 * 60_000, now);
  const ctx: ViewContext = {
    t,
    base,
    locale: config.locale,
    timeZone: config.timeZone,
    logoSvg: deps.brand.logoSvg,
    faviconUrl: deps.brand.faviconUrl,
  };

  const htmlResponse = (body: Html, status = 200, extra: Record<string, string> = {}) =>
    new Response(body.value, { status, headers: { ...HTML_HEADERS, ...extra } });
  const redirect = (location: string, extra: Record<string, string> = {}) =>
    new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store", ...extra } });
  const flashRedirect = (key: MessageKey, value = "") =>
    redirect(`${base}/?${new URLSearchParams({ flash: key.replace("flash.", ""), ...(value ? { v: value } : {}) })}`);

  function readFlash(url: URL): Flash {
    const key = `flash.${url.searchParams.get("flash") ?? ""}` as MessageKey;
    if (!FLASH_KEYS.includes(key)) return null;
    const v = (url.searchParams.get("v") ?? "").slice(0, 200);
    const ok = [
      "flash.inboxConnected",
      "flash.inboxUpdated",
      "flash.inboxDisconnected",
      "flash.keyUpdated",
      "flash.keyRevoked",
    ]
      .includes(key);
    return { kind: ok ? "ok" : "err", message: t(key, { email: v, name: v, detail: v }) };
  }

  // ── pages ──

  async function home(url: URL) {
    const [inboxes, keys] = await Promise.all([store.listInboxes(), store.listKeys()]);
    return htmlResponse(homePage(ctx, { inboxes, keys, flash: readFlash(url) }));
  }

  async function activity(url: URL) {
    const p = url.searchParams;
    const status = p.get("status");
    const filter = {
      inboxId: p.get("inbox") || undefined,
      keyId: p.get("key") || undefined,
      tool: p.get("tool") || undefined,
      status: status === "success" || status === "error" ? status : undefined,
    } as const;
    const pageNo = Math.max(parseInt(p.get("page") ?? "1", 10) || 1, 1);
    const [{ rows, total }, tools, labels] = await Promise.all([
      store.activity(filter, pageNo, PAGE_SIZE),
      store.recentToolNames(),
      store.labels(),
    ]);
    return htmlResponse(activityPage(ctx, {
      rows,
      total,
      page: pageNo,
      pageSize: PAGE_SIZE,
      filter,
      tools,
      inboxes: labels.inboxes,
      keys: labels.keys,
      retentionDays: config.activityRetentionDays,
      lastRun: deps.maintenance.last,
    }));
  }

  async function scheduled() {
    const [sends, labels] = await Promise.all([store.scheduledSends(), store.labels()]);
    return htmlResponse(scheduledPage(ctx, sends, labels.inboxes));
  }

  async function editInbox(url: URL) {
    const inbox = await store.getInbox(url.searchParams.get("id") ?? "");
    return inbox ? htmlResponse(editInboxPage(ctx, inbox)) : flashRedirect("flash.notFound");
  }

  async function editKey(url: URL) {
    const [key, inboxes] = await Promise.all([store.getKey(url.searchParams.get("id") ?? ""), store.listInboxes()]);
    return key ? htmlResponse(editKeyPage(ctx, key, inboxes)) : flashRedirect("flash.notFound");
  }

  // ── actions ──

  async function connectInbox(form: FormData) {
    const input = inboxInput(form);
    if (!input.email || !input.password) return flashRedirect("flash.emailAndPassword");
    if (!input.imapHost && !input.smtpHost) return flashRedirect("flash.oneServer");
    await store.connectInbox({ ...input, email: input.email, password: input.password });
    return flashRedirect("flash.inboxConnected", input.email);
  }

  async function updateInbox(form: FormData) {
    const id = text(form, "id");
    if (!UUID_PATTERN.test(id)) return flashRedirect("flash.invalidId");
    const input = inboxInput(form);
    if (!input.imapHost && !input.smtpHost) return flashRedirect("flash.oneServer");
    const inbox = await store.updateInbox(id, input);
    return inbox ? flashRedirect("flash.inboxUpdated", inbox.email_address) : flashRedirect("flash.notFound");
  }

  async function disconnectInbox(form: FormData) {
    const inbox = await store.disconnectInbox(text(form, "id"));
    return inbox ? flashRedirect("flash.inboxDisconnected", inbox.email_address) : flashRedirect("flash.notFound");
  }

  async function createKey(form: FormData) {
    const days = parseInt(text(form, "expires_days"), 10);
    const expiresAt = days > 0 ? new Date(now() + days * 86_400_000).toISOString() : null;
    const input = keyInput(form, expiresAt);
    const key = await store.createKey(input);
    return htmlResponse(keyCreatedPage(ctx, input.name, key, config.appUrl));
  }

  async function updateKey(form: FormData) {
    const id = text(form, "id");
    if (!UUID_PATTERN.test(id)) return flashRedirect("flash.invalidId");
    const on = text(form, "expires_on");
    const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(on) ? new Date(`${on}T23:59:59Z`).toISOString() : null;
    const key = await store.updateKey(id, keyInput(form, expiresAt));
    return key ? flashRedirect("flash.keyUpdated", key.name) : flashRedirect("flash.notFound");
  }

  async function revokeKey(form: FormData) {
    const key = await store.revokeKey(text(form, "id"));
    return key ? flashRedirect("flash.keyRevoked", key.name) : flashRedirect("flash.notFound");
  }

  async function login(req: Request) {
    if (req.method !== "POST") return htmlResponse(loginPage(ctx, null));
    const client = clientAddress(req);
    if (throttle.isLocked(client)) return htmlResponse(loginPage(ctx, t("login.locked")), 429);
    const form = await req.formData();
    if (!checkCredentials(text(form, "username"), String(form.get("password") ?? ""), config.adminPassword)) {
      throttle.fail(client);
      return htmlResponse(loginPage(ctx, t("login.invalid")), 401);
    }
    throttle.succeed(client);
    return redirect(`${base}/`, { "Set-Cookie": sessionCookie(await sessions.issue(), base, SESSION_DAYS * 86400) });
  }

  const pages: Record<string, (url: URL) => Promise<Response>> = {
    "/": home,
    "/activity": activity,
    "/scheduled": () => scheduled(),
    "/inbox/edit": editInbox,
    "/key/edit": editKey,
  };
  const actions: Record<string, (form: FormData) => Promise<Response>> = {
    "/inbox/connect": connectInbox,
    "/inbox/update": updateInbox,
    "/inbox/disconnect": disconnectInbox,
    "/key/create": createKey,
    "/key/update": updateKey,
    "/key/revoke": revokeKey,
  };

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    // Works behind a proxy that strips the base path and behind one that keeps it.
    let path = url.pathname;
    if (base && (path === base || path.startsWith(base + "/"))) path = path.slice(base.length);
    path ||= "/";

    if (path === "/healthz") return new Response("ok");
    if (req.method === "GET" && path.startsWith("/static/")) {
      const asset = await deps.readStatic(path.slice("/static/".length));
      return asset
        ? new Response(asset.body, {
          headers: {
            "Content-Type": asset.type,
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
          },
        })
        : new Response("Not found", { status: 404 });
    }
    if (!config.adminPassword) return new Response(t("login.misconfigured"), { status: 503 });
    if (req.method === "POST" && !isSameOrigin(req)) return new Response("Forbidden", { status: 403 });

    try {
      if (path === "/login") return await login(req);
      if (path === "/logout" && req.method === "POST") {
        return redirect(`${base}/login`, { "Set-Cookie": sessionCookie("", base, 0) });
      }
      if (!(await sessions.verify(readCookie(req, SESSION_COOKIE)))) {
        return req.method === "GET" ? redirect(`${base}/login`) : new Response("Unauthorized", { status: 401 });
      }
      if (req.method === "GET" && pages[path]) return await pages[path](url);
      if (req.method === "POST" && actions[path]) return await actions[path](await req.formData());
      return new Response("Not found", { status: 404 });
    } catch (e) {
      console.error(e);
      if (e instanceof UnreachableError) return flashRedirect("flash.unreachable");
      return flashRedirect("flash.error", (e as Error).message.slice(0, 200));
    }
  };
}
