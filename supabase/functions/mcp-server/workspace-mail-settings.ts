// ---------------------------------------------------------------------------
// Workspace AI instructions (MCPE-13) and the company signature (MCPE-15):
// the rules. Stored in public.workspace_mail_settings
// (migration 20261201210000), set by a workspace owner or admin.
//
// WHERE THEY APPLY
//   Company-wide mailboxes (inboxes.visibility = 'company'), for every member,
//   whichever AI or the web client. A private mailbox follows the workspace
//   instructions only when its owner opted in
//   (inboxes.workspace_instructions_opt_in), and never takes the company
//   signature: it keeps its owner's own.
//
// INSTRUCTIONS are served exactly where per-inbox instructions are
// (inbox-instructions.ts): inbox_list carries `workspace_instructions` on each
// mailbox they apply to, and the drafting/sending results carry them in the
// same note, workspace first, then the inbox's own (which add to them).
//
// THE SIGNATURE is a template with {name} {title} {phone} {email}, filled in
// for the person sending (the credential's creator). It is used only when the
// mailbox has no signature of its own and signing is not switched off for it:
// a per-mailbox signature overrides it. The filled-in values are escaped for
// the HTML half; the template itself goes through the shared signature
// sanitizer at send time like every stored signature (signature-compose.ts).
//
// Pure, dependency free: the web routes import the input rules from here, so
// the dashboard and the server apply one rule.
// ---------------------------------------------------------------------------

import { INBOX_INSTRUCTIONS_MAX_CHARS, normalizeStoredInboxInstructions } from "./inbox-instructions.ts";

/** The label on the workspace half of the drafting/sending note. */
export const WORKSPACE_INSTRUCTIONS_NOTE_LABEL = "Workspace instructions from the owner or admins:";

/** The inbox_list field. */
export const WORKSPACE_INSTRUCTIONS_LIST_FIELD = "workspace_instructions";

/** Longest workspace instructions, in characters (same as per-inbox). */
export const WORKSPACE_INSTRUCTIONS_MAX_CHARS = INBOX_INSTRUCTIONS_MAX_CHARS;

/** Longest company signature template, per half. Same caps as signature_set. */
export const COMPANY_SIGNATURE_TEXT_MAX_CHARS = 10000;
export const COMPANY_SIGNATURE_HTML_MAX_CHARS = 50000;

/** Longest title / phone a person sets for {title} / {phone}. */
export const SIGNATURE_TITLE_MAX_CHARS = 100;
export const SIGNATURE_PHONE_MAX_CHARS = 40;

/** The placeholders a template may use. */
export const COMPANY_SIGNATURE_PLACEHOLDERS = ["name", "title", "phone", "email"] as const;
export type CompanySignaturePlaceholder = typeof COMPANY_SIGNATURE_PLACEHOLDERS[number];

/** `signature_source` an inbox view reports when the company signature is in use. */
export const COMPANY_SIGNATURE_SOURCE = "company";

/**
 * Dispatch names whose inbox gets the company signature substituted: every
 * path that signs (send, reply, forward, draft create/reply/update) and
 * signature_get, so the model is told what will actually be appended. Reads
 * and searches never pay for the lookup.
 */
export const COMPANY_SIGNATURE_TOOLS: ReadonlySet<string> = new Set([
  "email_send",
  "email_reply",
  "email_forward",
  "draft_create",
  "draft_reply",
  "draft_update",
  "signature_get",
]);

export function companySignatureTool(dispatchName: string | undefined | null): boolean {
  return typeof dispatchName === "string" && COMPANY_SIGNATURE_TOOLS.has(dispatchName);
}

// ── Where they apply ────────────────────────────────────────────────────────

export interface InboxReach {
  visibility?: unknown;
  workspace_instructions_opt_in?: unknown;
}

/** Workspace instructions apply to company-wide mailboxes and opted-in private ones. */
export function workspaceInstructionsApply(inbox: InboxReach): boolean {
  return inbox.visibility === "company" || inbox.workspace_instructions_opt_in === true;
}

/** The company signature applies to company-wide mailboxes only. */
export function companySignatureApplies(inbox: InboxReach): boolean {
  return inbox.visibility === "company";
}

// ── Instructions ────────────────────────────────────────────────────────────

/**
 * The drafting/sending note: workspace instructions first, then the inbox's
 * own, each under its label. Null when neither is set.
 */
export function combinedInstructionsNote(
  workspace: string | null | undefined,
  inbox: string | null | undefined,
  inboxLabel: string,
): string | null {
  const parts: string[] = [];
  if (workspace) parts.push(`${WORKSPACE_INSTRUCTIONS_NOTE_LABEL}\n${workspace}`);
  if (inbox) parts.push(`${inboxLabel}\n${inbox}`);
  return parts.length > 0 ? parts.join("\n\n") : null;
}

/**
 * Rows from `select id, visibility, workspace_instructions_opt_in` plus the
 * workspace's stored text, as a map of inbox id to served text (only the
 * mailboxes the instructions apply to).
 */
export function workspaceInstructionsByInbox(
  stored: unknown,
  rows: ReadonlyArray<{ id?: unknown } & InboxReach> | null | undefined,
): Map<string, string> {
  const map = new Map<string, string>();
  const text = normalizeStoredInboxInstructions(stored);
  if (!text) return map;
  for (const row of rows ?? []) {
    if (typeof row.id !== "string") continue;
    if (workspaceInstructionsApply(row)) map.set(row.id, text);
  }
  return map;
}

/**
 * Add `workspace_instructions` to the inbox_list entries they apply to.
 * Returns the entries untouched when the map is null or empty.
 */
export function withWorkspaceInstructions<T extends { inbox_id: string }>(
  inboxes: T[],
  instructions: ReadonlyMap<string, string> | null,
): Array<T | (T & { workspace_instructions: string })> {
  if (!instructions || instructions.size === 0) return inboxes;
  return inboxes.map((inbox) => {
    const text = instructions.get(inbox.inbox_id);
    return text
      ? { ...inbox, [WORKSPACE_INSTRUCTIONS_LIST_FIELD]: text } as T & { workspace_instructions: string }
      : inbox;
  });
}

// ── Signature ───────────────────────────────────────────────────────────────

export interface SignaturePerson {
  name?: string | null;
  title?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface CompanySignatureTemplate {
  signature_html?: string | null;
  signature_text?: string | null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The text of an HTML fragment with every tag left out, for "is anything
 * visible here?" checks only (never for output). One pass over the
 * characters: from a `<` to the next `>` is skipped, and a `<` with no `>`
 * skips to the end, so no tag can survive by being split across a removal.
 * With `keepImg`, an `<img` tag counts as content and is kept as a marker.
 */
function textWithoutTags(html: string, keepImg = false): string {
  let out = "";
  let i = 0;
  while (i < html.length) {
    const ch = html[i];
    if (ch !== "<") {
      out += ch;
      i++;
      continue;
    }
    const end = html.indexOf(">", i + 1);
    if (keepImg && /^<img[\s>/]/i.test(html.slice(i, i + 5))) out += "\uFFFC";
    if (end === -1) break;
    i = end + 1;
  }
  return out.replace(/&nbsp;/g, " ");
}

const PLACEHOLDER_RE = /\{(name|title|phone|email)\}/gi;

function personValue(person: SignaturePerson, key: string): string {
  const raw = person[key.toLowerCase() as CompanySignaturePlaceholder];
  return typeof raw === "string" ? raw.trim() : "";
}

/**
 * A line (or HTML block) whose only content is placeholders that all came out
 * empty is dropped, so a person without a phone gets no empty "Phone:" gap.
 * A line that also has literal text keeps it.
 */
function lineOnlyPlaceholders(line: string, isHtml: boolean): boolean {
  const stripped = (isHtml ? textWithoutTags(line) : line)
    .replace(PLACEHOLDER_RE, "").trim();
  PLACEHOLDER_RE.lastIndex = 0;
  return stripped === "" && /\{(?:name|title|phone|email)\}/i.test(line);
}

function allPlaceholdersEmpty(line: string, person: SignaturePerson): boolean {
  for (const m of line.matchAll(/\{(name|title|phone|email)\}/gi)) {
    if (personValue(person, m[1]) !== "") return false;
  }
  return true;
}

/** Fill a plain-text template. */
export function renderSignatureText(template: string, person: SignaturePerson): string {
  return template
    .split("\n")
    .filter((line) => !(lineOnlyPlaceholders(line, false) && allPlaceholdersEmpty(line, person)))
    .map((line) => line.replace(PLACEHOLDER_RE, (_m, key: string) => personValue(person, key)))
    .join("\n")
    .trim();
}

/** Fill an HTML template; values are escaped. */
export function renderSignatureHtml(template: string, person: SignaturePerson): string {
  // Drop <p>/<div>/<li> blocks whose only content is empty placeholders.
  const pruned = template.replace(
    /<(p|div|li)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (block: string, _tag: string, inner: string) =>
      /<(?:p|div|li)\b/i.test(inner)
        ? block
        : lineOnlyPlaceholders(inner, true) && allPlaceholdersEmpty(inner, person)
        ? ""
        : block,
  );
  return pruned.replace(PLACEHOLDER_RE, (_m, key: string) => escapeHtml(personValue(person, key)));
}

/**
 * The filled-in company signature, as the inbox signature columns, or null
 * when the template is empty.
 */
export function renderCompanySignature(
  template: CompanySignatureTemplate | null | undefined,
  person: SignaturePerson,
): { signature_html: string | null; signature_text: string | null } | null {
  const html = (template?.signature_html ?? "").trim();
  const text = (template?.signature_text ?? "").trim();
  if (!html && !text) return null;
  return {
    signature_html: html ? renderSignatureHtml(html, person) : null,
    signature_text: text ? renderSignatureText(text, person) : null,
  };
}

/** Whether an inbox has a signature of its own (which overrides the company one). */
export function hasOwnSignature(inbox: { signature_html?: string | null; signature_text?: string | null }): boolean {
  const text = (inbox.signature_text ?? "").trim();
  if (text) return true;
  const html = (inbox.signature_html ?? "").trim();
  if (!html) return false;
  // The dashboard editor stores `<p></p>` for an untouched field.
  return textWithoutTags(html, true).trim() !== "";
}

/**
 * The inbox as it signs for this person: the company signature substituted
 * when the mailbox is company-wide, has none of its own and signing is on.
 * Otherwise the same object back.
 */
export function withCompanySignatureApplied<
  T extends {
    signature_html: string | null;
    signature_text: string | null;
    signature_enabled: boolean;
    signature_source?: string | null;
  },
>(
  inbox: T,
  reach: InboxReach | null,
  template: CompanySignatureTemplate | null,
  person: SignaturePerson,
): T {
  if (!reach || !companySignatureApplies(reach)) return inbox;
  if (inbox.signature_enabled === false || hasOwnSignature(inbox)) return inbox;
  const rendered = renderCompanySignature(template, person);
  if (!rendered) return inbox;
  return { ...inbox, ...rendered, signature_source: COMPANY_SIGNATURE_SOURCE };
}

// ── Input rules (web routes) ────────────────────────────────────────────────

export type ShortFieldInput = { ok: true; value: string | null } | { ok: false; error: "invalid" | "too_long" };

/** A title or phone as stored: trimmed, null when empty, refused when too long. */
export function normalizeSignatureField(raw: unknown, max: number): ShortFieldInput {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: "invalid" };
  const trimmed = raw.replace(/[\r\n\t]+/g, " ").trim();
  if (trimmed === "") return { ok: true, value: null };
  if (trimmed.length > max) return { ok: false, error: "too_long" };
  return { ok: true, value: trimmed };
}

/** Whether a template written in the dashboard field is HTML rather than plain text. */
export function looksLikeHtml(template: string): boolean {
  return /<\/?[a-z][\s\S]*?>/i.test(template);
}
