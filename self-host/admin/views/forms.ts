// Form fields shared by the "connect" and "edit" forms.

import { type Html, html } from "../html.ts";
import { ALL_SCOPES, type Inbox, SERVICES } from "../store.ts";
import type { ViewContext } from "./layout.ts";

export function hinted(label: string, hint: string): Html {
  return html`<span>${label} <small>· ${hint}</small></span>`;
}

/** Inbox fields. With `inbox` set they are prefilled and the address is read-only. */
export function inboxFields(ctx: ViewContext, inbox: Inbox | null): Html {
  const { t } = ctx;
  const service = inbox?.service ?? "generic";
  return html`
    <div class="grid">
      <label class="c6">${t("field.email")}${inbox
        ? html`<input type="text" value="${inbox.email_address}" disabled>`
        : html`<input type="email" name="email" required placeholder="you@example.com" autocomplete="off">`}</label>
      <label class="c4">${t("field.displayName")}<input type="text" name="display_name" value="${inbox?.display_name ??
        ""}"></label>
      <label class="c2">${t("field.service")}<select name="service">${SERVICES.map((s) =>
        html`<option${
          s === service
            ? html`
              selected
            `
            : ""
        }>${s}</option>`
      )}</select></label>
      <label
        class="c4">${t("field.imapHost")}<input type="text" name="imap_host" value="${inbox?.imap_host ??
          ""}" placeholder="imap.example.com"></label>
      <label class="c2">${t(
        "field.imapPort",
      )}<input type="number" name="imap_port" min="1" max="65535" value="${inbox?.imap_port ?? 993}"></label>
      <label
        class="c4">${t("field.smtpHost")}<input type="text" name="smtp_host" value="${inbox?.smtp_host ??
          ""}" placeholder="smtp.example.com"></label>
      <label class="c2">${t(
        "field.smtpPort",
      )}<input type="number" name="smtp_port" min="1" max="65535" value="${inbox?.smtp_port ?? 465}"></label>
      <label class="c6">${hinted(
        t("field.username"),
        t("field.usernameHint"),
      )}<input type="text" name="username" value="${inbox?.imap_username ?? ""}" autocomplete="off"></label>
      <label class="c6">${inbox
        ? html`${
          hinted(t("field.newAppPassword"), t("field.newAppPasswordHint"))
        }<input type="password" name="password" autocomplete="new-password">`
        : html`${
          t("field.appPassword")
        }<input type="password" name="password" required autocomplete="new-password">`}</label>
    </div>
  `;
}

/** Scope and inbox pickers for a key. `scopes` null = all checked (new key). */
export function keyPickers(
  ctx: ViewContext,
  inboxes: Inbox[],
  scopes: string[] | null,
  inboxIds: string[] | null,
): Html {
  const { t } = ctx;
  return html`<div class="group"><b>${t("field.scopes")}</b>${
    ALL_SCOPES.map((s) =>
      html`<label><input type="checkbox" name="scopes" value="${s}"${
        !scopes || scopes.includes(s)
          ? html`
            checked
          `
          : ""
      }> ${s}</label>`
    )
  }<small>${t("field.scopesHint")}</small></div>
<div class="group"><b>${t("field.inboxes")}</b>${
    inboxes.map((i) =>
      html`<label><input type="checkbox" name="inboxes" value="${i.id}"${
        inboxIds?.includes(i.id)
          ? html`
            checked
          `
          : ""
      }> ${i.email_address}</label>`
    )
  }<small>${t("field.inboxesHint")}</small></div>`;
}
