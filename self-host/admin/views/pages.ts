// One function per page. Each returns a complete HTML document.

import { type Html, html } from "../html.ts";
import type { MaintenanceRun } from "../maintenance.ts";
import type { ActivityFilter, ActivityRow, ApiKey, Inbox, Label, ScheduledSend } from "../store.ts";
import { hinted, inboxFields, keyPickers } from "./forms.ts";
import {
  bareDocument,
  brand,
  type Flash,
  flashBox,
  formatDate,
  page,
  pill,
  sectionHead,
  type ViewContext,
} from "./layout.ts";

// ── sign-in ──────────────────────────────────────────────────────────────────

export function loginPage(ctx: ViewContext, error: string | null): Html {
  const { t, base } = ctx;
  // Plain username/current-password fields with stable ids and names, so
  // password managers recognise the form and offer to save the login.
  return bareDocument(
    ctx,
    `${t("login.title")} · ${t("app.title")}`,
    "login-page",
    html`<form class="login-card" id="login-form" name="login" method="post" action="${base}/login" autocomplete="on">
${brand(ctx, false)}<p class="muted">${t("login.intro")}</p>
${error ? flashBox({ kind: "err", message: error }) : ""}
<label for="username">${t("login.username")}</label>
<input type="text" id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required>
<label for="password">${t("login.password")}</label>
<input type="password" id="password" name="password" autocomplete="current-password" required>
<button type="submit" id="login-submit" class="btn btn-primary btn-lg">${t("login.submit")}</button>
</form>`,
  );
}

// ── inboxes and keys ─────────────────────────────────────────────────────────

export function homePage(ctx: ViewContext, data: { inboxes: Inbox[]; keys: ApiKey[]; flash: Flash }): Html {
  const { t, base } = ctx;
  const { inboxes, keys } = data;
  const inboxEmail = new Map(inboxes.map((i) => [i.id, i.email_address]));

  const inboxRows = inboxes.map((i) =>
    html`
      <tr>
        <td><b>${i.email_address}</b><br><small>${i.display_name}</small></td>
        <td>${i.service}</td>
        <td>${pill(i.status, i.status === "active" ? "ok" : "err")}${i.last_error
          ? html`<br><small>${i.last_error}</small>`
          : ""}</td>
        <td><small>IMAP ${i.imap_host ?? "-"}:${i.imap_port ?? ""}<br>SMTP ${i.smtp_host ?? "-"}:${i.smtp_port ??
          ""}</small></td>
        <td class="nowrap">${formatDate(ctx, i.created_at)}</td>
        <td class="actions"><a class="btn btn-secondary btn-sm" href="${base}/inbox/edit?id=${i.id}">${t(
          "common.edit",
        )}</a>
      <form class="inline" method="post" action="${base}/inbox/disconnect" data-confirm="${t(
        "inboxes.disconnectConfirm",
        { email: i.email_address },
      )}"><input type="hidden" name="id" value="${i.id}"><button class="btn btn-danger">${t(
        "inboxes.disconnect",
      )}</button></form></td>
      </tr>
    `
  );

  const keyRows = keys.map((k) =>
    html`
      <tr>
        <td><b>${k.name}</b><br><small><code>${k.key_prefix}…</code></small></td>
        <td>${(k.scopes ?? []).map((s) => html`<span class="tag">${s}</span>`)}</td>
        <td><small>${k.inbox_ids
          ? k.inbox_ids.map((id, n) => html`${n ? html`<br>` : ""}${inboxEmail.get(id) ?? id}`)
          : t("common.all")}</small></td>
        <td class="nowrap">${k.expires_at ? formatDate(ctx, k.expires_at) : t("common.never")}</td>
        <td class="nowrap">${formatDate(ctx, k.last_used_at)}</td>
        <td class="nowrap">${formatDate(ctx, k.created_at)}</td>
        <td class="actions"><a class="btn btn-secondary btn-sm" href="${base}/key/edit?id=${k.id}">${t(
          "common.edit",
        )}</a>
      <form class="inline" method="post" action="${base}/key/revoke" data-confirm="${t("keys.revokeConfirm", {
        name: k.name,
      })}"><input type="hidden" name="id" value="${k.id}"><button class="btn btn-danger">${t(
        "keys.revoke",
      )}</button></form></td>
      </tr>
    `
  );

  return page(ctx, {
    tab: "home",
    flash: data.flash,
    body: html`
      <h1>${t("home.title")}</h1><p class="muted">${t("home.intro")}</p>
      ${sectionHead(t("inboxes.title"), inboxes.length)}
      <div class="card">
        <table>
      <tr><th>${t("inboxes.col.address")}</th><th>${t("inboxes.col.service")}</th><th>${t(
        "inboxes.col.status",
      )}</th><th>${t("inboxes.col.servers")}</th><th>${t("inboxes.col.added")}</th><th></th></tr>
      ${inboxRows.length ? inboxRows : html`
        <tr>
          <td colspan="6" class="empty">${t("inboxes.empty")}</td>
        </tr>
      `}
        </table>
      </div>
      <details>
        <summary>${t("inboxes.add")}</summary>
        <form method="post" action="${base}/inbox/connect">
          <fieldset>${inboxFields(ctx, null)}
      <button class="btn btn-primary">${t("inboxes.addSubmit")}</button><p class="hint">${t("inboxes.addHint")}</p>
          </fieldset>
        </form>
      </details>

      ${sectionHead(t("keys.title"), keys.length)}
      <div class="card">
        <table>
      <tr><th>${t("keys.col.name")}</th><th>${t("keys.col.scopes")}</th><th>${t("keys.col.inboxes")}</th><th>${t(
        "keys.col.expires",
      )}</th><th>${t("keys.col.lastUsed")}</th><th>${t("keys.col.created")}</th><th></th></tr>
      ${keyRows.length ? keyRows : html`
        <tr>
          <td colspan="7" class="empty">${t("keys.empty")}</td>
        </tr>
      `}
        </table>
      </div>
      <details>
        <summary>${t("keys.create")}</summary>
        <form method="post" action="${base}/key/create">
          <fieldset>
      <div class="grid">
      <label class="c8">${t(
        "field.keyName",
      )}<input type="text" name="name" required placeholder="claude-desktop" autocomplete="off"></label>
      <label class="c4">${hinted(
        t("field.expiresInDays"),
        t("field.expiresHint"),
      )}<input type="number" name="expires_days" min="1"></label>
      </div>
      ${keyPickers(ctx, inboxes, null, null)}
      <button class="btn btn-primary">${t("keys.createSubmit")}</button>
          </fieldset>
        </form>
      </details>
    `,
  });
}

export function keyCreatedPage(ctx: ViewContext, name: string, key: string, appUrl: string): Html {
  const { t, base } = ctx;
  return page(ctx, {
    tab: "home",
    body: html`<h1>${t("keys.createdTitle", { name })}</h1>
<p>${t("keys.createdCopy")}</p>
<code class="key">${key}</code>
<p class="muted">${t("keys.createdUsage", { url: appUrl })}</p>
<p><a class="btn btn-secondary" href="${base}/">${t("nav.back")}</a></p>`,
  });
}

export function editInboxPage(ctx: ViewContext, inbox: Inbox): Html {
  const { t, base } = ctx;
  return page(ctx, {
    tab: "home",
    body: html`
      <h1>${t("inboxes.editTitle")}</h1>
      <p class="muted">${inbox.email_address}</p>
      <form method="post" action="${base}/inbox/update"><input type="hidden" name="id" value="${inbox.id}"><fieldset>
      ${inboxFields(ctx, inbox)}
      <button class="btn btn-primary">${t("common.save")}</button><a class="btn btn-ghost" href="${base}/">${t(
        "common.cancel",
      )}</a>
      <p class="hint">${t("inboxes.editHint")}</p>
      </fieldset></form>
    `,
  });
}

export function editKeyPage(ctx: ViewContext, key: ApiKey, inboxes: Inbox[]): Html {
  const { t, base } = ctx;
  return page(ctx, {
    tab: "home",
    body: html`
      <h1>${t("keys.editTitle")}</h1>
      <p class="muted">${key.name} · <code>${key.key_prefix}…</code></p>
      <form method="post" action="${base}/key/update"><input type="hidden" name="id" value="${key.id}"><fieldset>
      <div class="grid">
      <label class="c8">${t("field.keyName")}<input type="text" name="name" value="${key
        .name}" required autocomplete="off"></label>
      <label class="c4">${hinted(
        t("field.expiresOn"),
        t("field.expiresHint"),
      )}<input type="date" name="expires_on" value="${key.expires_at ? key.expires_at.slice(0, 10) : ""}"></label>
      </div>
      ${keyPickers(ctx, inboxes, key.scopes ?? [], key.inbox_ids)}
      <button class="btn btn-primary">${t("common.save")}</button><a class="btn btn-ghost" href="${base}/">${t(
        "common.cancel",
      )}</a>
      <p class="hint">${t("keys.editHint")}</p>
      </fieldset></form>
    `,
  });
}

// ── activity ─────────────────────────────────────────────────────────────────

export interface ActivityView {
  rows: ActivityRow[];
  total: number;
  page: number;
  pageSize: number;
  filter: ActivityFilter;
  tools: string[];
  inboxes: Label[];
  keys: Label[];
  retentionDays: number;
  lastRun: MaintenanceRun | null;
}

export function activityPage(ctx: ViewContext, v: ActivityView): Html {
  const { t, base } = ctx;
  const pages = Math.max(Math.ceil(v.total / v.pageSize), 1);
  const inboxName = new Map(v.inboxes.map((l) => [l.id, l.label]));
  const keyName = new Map(v.keys.map((l) => [l.id, l.label]));

  const query = (pageNo: number) => {
    const q = new URLSearchParams();
    if (v.filter.inboxId) q.set("inbox", v.filter.inboxId);
    if (v.filter.keyId) q.set("key", v.filter.keyId);
    if (v.filter.tool) q.set("tool", v.filter.tool);
    if (v.filter.status) q.set("status", v.filter.status);
    if (pageNo > 1) q.set("page", String(pageNo));
    const s = q.toString();
    return `${base}/activity${s ? "?" + s : ""}`;
  };
  const option = (value: string, label: string, current: string | undefined) =>
    html`
      <option value="${value}" ${value === (current ?? "")
        ? html`
          selected
        `
        : ""}>${label}</option>
    `;
  const labelOptions = (labels: Label[], current: string | undefined, goneWord: string) =>
    labels.map((l) => option(l.id, l.gone ? `${l.label} (${goneWord})` : l.label, current));
  const filtered = !!(v.filter.inboxId || v.filter.keyId || v.filter.tool || v.filter.status);

  const last = v.lastRun;
  const lastLine = last
    ? last.ok
      ? t("activity.lastRun", {
        when: formatDate(ctx, last.at),
        detail: t("activity.purged", { n: last.purgedActivity }),
      })
      : t("activity.lastRunFailed", { when: formatDate(ctx, last.at), detail: last.error ?? "" })
    : "";

  const rows = v.rows.map((r) =>
    html`
      <tr>
        <td class="nowrap">${formatDate(ctx, r.created_at)}</td>
        <td><code>${r.tool_name}</code></td>
        <td>${pill(r.status, r.status === "success" ? "ok" : "err")}${r.error_code
          ? html`
            <small>${r.error_code}</small>
          `
          : ""}</td>
        <td>${r.inbox_id ? inboxName.get(r.inbox_id) ?? "" : ""}</td>
        <td>${r.api_key_id ? keyName.get(r.api_key_id) ?? "" : ""}</td>
        <td class="muted nowrap">${r.duration_ms ?? ""} ms</td>
      </tr>
    `
  );

  return page(ctx, {
    tab: "activity",
    body: html`
      <h1>${t("activity.title")}</h1>
      <p class="muted">${t("activity.intro", { days: v.retentionDays })} ${lastLine}</p>
      <form method="get" action="${base}/activity" class="filters">
      <select name="inbox">${option("", t("activity.allInboxes"), v.filter.inboxId)}${labelOptions(
        v.inboxes,
        v.filter.inboxId,
        t("activity.disconnected"),
      )}</select>
      <select name="key">${option("", t("activity.allKeys"), v.filter.keyId)}${labelOptions(
        v.keys,
        v.filter.keyId,
        t("activity.revoked"),
      )}</select>
      <select name="tool">${option("", t("activity.allTools"), v.filter.tool)}${v.tools.map((x) =>
        option(x, x, v.filter.tool)
      )}</select>
      <select name="status">${option("", t("activity.allStatuses"), v.filter.status)}${option(
        "success",
        t("activity.success"),
        v.filter.status,
      )}${option("error", t("activity.errors"), v.filter.status)}</select>
      <button class="btn btn-primary">${t("activity.filter")}</button>${filtered
        ? html`<a class="btn btn-ghost" href="${base}/activity">${t("activity.reset")}</a>`
        : ""}
      </form>
      <div class="toolbar"><span class="muted">${t("activity.summary", { total: v.total, page: v.page, pages })}</span>
      <span class="spacer"></span>${v.page > 1
        ? html`<a class="btn btn-secondary" href="${query(v.page - 1)}">← ${t("activity.newer")}</a>`
        : ""}${v.page < pages
        ? html`<a class="btn btn-secondary" href="${query(v.page + 1)}">${t("activity.older")} →</a>`
        : ""}</div>
      <div class="card">
        <table>
      <tr><th>${t("activity.col.date")}</th><th>${t("activity.col.tool")}</th><th>${t(
        "activity.col.status",
      )}</th><th>${t("activity.col.inbox")}</th><th>${t("activity.col.key")}</th><th>${t(
        "activity.col.duration",
      )}</th></tr>
      ${rows.length ? rows : html`
        <tr>
          <td colspan="6" class="empty">${t("activity.empty")}</td>
        </tr>
      `}
        </table>
      </div>
    `,
  });
}

// ── scheduled sends ──────────────────────────────────────────────────────────

function payloadSummary(send: ScheduledSend): { to: string; subject: string } | null {
  if (send.payload_encrypted || !send.payload || typeof send.payload !== "object") return null;
  const p = send.payload as { to?: unknown; subject?: unknown };
  return {
    to: Array.isArray(p.to) ? p.to.map(String).join(", ") : "",
    subject: typeof p.subject === "string" ? p.subject : "",
  };
}

export function scheduledPage(ctx: ViewContext, sends: ScheduledSend[], inboxes: Label[]): Html {
  const { t } = ctx;
  const inboxName = new Map(inboxes.map((l) => [l.id, l.label]));
  const rows = sends.map((s) => {
    const summary = payloadSummary(s);
    const kind = s.status === "sent" ? "ok" : s.status === "failed" ? "err" : "warn";
    return html`
      <tr>
        <td class="nowrap">${formatDate(ctx, s.send_at)}</td>
        <td>${pill(s.status, kind)}</td>
        <td>${inboxName.get(s.inbox_id) ?? ""}</td>
        <td>${summary
          ? html`${summary.to}<br><small>${summary.subject}</small>`
          : html`<small>${t("scheduled.encrypted")}</small>`}</td>
        <td class="nowrap">${formatDate(ctx, s.sent_at)}</td>
        <td><small>${s.error_detail}</small></td>
      </tr>
    `;
  });
  return page(ctx, {
    tab: "scheduled",
    body: html`
      <h1>${t("scheduled.title")}</h1>
      <p class="muted">${t("scheduled.intro")}</p>
      <div class="card">
        <table>
      <tr><th>${t("scheduled.col.sendAt")}</th><th>${t("scheduled.col.status")}</th><th>${t(
        "scheduled.col.inbox",
      )}</th><th>${t("scheduled.col.message")}</th><th>${t("scheduled.col.sentAt")}</th><th>${t(
        "scheduled.col.error",
      )}</th></tr>
      ${rows.length ? rows : html`
        <tr>
          <td colspan="6" class="empty">${t("scheduled.empty")}</td>
        </tr>
      `}
        </table>
      </div>
    `,
  });
}
