// Page shell, shared components and formatting helpers.

import { type Html, html, raw } from "../html.ts";
import type { Translate } from "../i18n.ts";

export interface ViewContext {
  t: Translate;
  /** Public base path, e.g. "/admin" (no trailing slash). */
  base: string;
  locale: string;
  timeZone: string;
  /** Wordmark SVG markup, inlined so its text uses the page's Geist font. */
  logoSvg: string;
  /** data: URL of the favicon. */
  faviconUrl: string;
}

export type Flash = { kind: "ok" | "err"; message: string } | null;

export function formatDate(ctx: ViewContext, iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString(ctx.locale, { timeZone: ctx.timeZone, dateStyle: "short", timeStyle: "short" });
}

export function pill(label: string, kind: "ok" | "err" | "warn"): Html {
  return html`<span class="pill ${kind}">${label}</span>`;
}

export function sectionHead(title: string, count: number): Html {
  return html`<div class="section-head"><h2>${title}</h2><span class="count">${count}</span></div>`;
}

export function flashBox(flash: Flash): Html {
  return flash ? html`<div class="flash ${flash.kind}" role="status">${flash.message}</div>` : html``;
}

export function brand(ctx: ViewContext, link: boolean): Html {
  const inner = html`${raw(ctx.logoSvg)}<span class="brand-tag">admin</span>`;
  return link ? html`<a class="brand" href="${ctx.base}/">${inner}</a>` : html`<div class="brand">${inner}</div>`;
}

function head(ctx: ViewContext, title: string): Html {
  return html`<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title>
<link rel="icon" type="image/svg+xml" href="${ctx.faviconUrl}">
<link rel="stylesheet" href="${ctx.base}/static/app.css">
<script src="${ctx.base}/static/app.js" defer></script>`;
}

export type Tab = "home" | "activity" | "scheduled" | null;

export function page(ctx: ViewContext, opts: { tab: Tab; flash?: Flash; body: Html }): Html {
  const { t, base } = ctx;
  const tab = (id: Tab, href: string, label: string) =>
    html`<a href="${base}${href}" class="${id === opts.tab ? "active" : ""}">${label}</a>`;
  return html`
    <!doctype html>
    <html lang="${ctx.locale}">
      <head>${head(ctx, t("app.title"))}</head>
      <body>
        <header class="top">
          <div class="top-in">${brand(ctx, true)}
    <nav class="tabs">${tab("home", "/", t("nav.home"))}${tab("activity", "/activity", t("nav.activity"))}${tab(
      "scheduled",
      "/scheduled",
      t("nav.scheduled"),
    )}</nav>
    <form class="inline" method="post" action="${base}/logout"><button class="btn btn-ghost">${t(
      "nav.logout",
    )}</button></form>
          </div>
        </header>
        <main>${flashBox(opts.flash ?? null)}${opts.body}</main>
      </body>
    </html>
  `;
}

export function bareDocument(ctx: ViewContext, title: string, bodyClass: string, body: Html): Html {
  return html`
    <!doctype html>
    <html lang="${ctx.locale}">
      <head>${head(ctx, title)}</head>
      <body class="${bodyClass}">${body}</body>
    </html>
  `;
}
