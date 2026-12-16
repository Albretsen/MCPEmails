// ---------------------------------------------------------------------------
// skills.ts - the MCP Skills extension (io.modelcontextprotocol/skills,
// SEP-2640). Short how-tos (SKILL.md) a Claude client loads only when they
// are relevant. Spec: modelcontextprotocol.io/extensions/skills/overview.
//
// Modern (2026-07-28) requests only: index.ts declares the extension in
// server/discover and answers skills/list, skills/get and resources/read on
// skill:// inside routeModernMethod, so a legacy answer never changes.
// `MCP_SKILLS=off` withdraws it without a deploy.
//
// The files are Markdown under skills/<name>/, bundled at build time into
// skills-bundle.generated.ts (node scripts/build-mcp-skills.mjs). Pure apart
// from crypto.subtle: no I/O, no customer data. Rendered per listing, so
// manifests and Markdown are private to the connection.
//
// Result shapes carry no resultType / ttlMs / cacheScope: shapeModernResponse
// adds them from CACHE_HINTS, as for every other modern result.
// ---------------------------------------------------------------------------

import { SKILL_FILES as defaultFiles } from "./skills-bundle.generated.ts";

// Use the same map for the manifest, its digest and resources/read. A cached
// attachment skill must not advertise signed Storage slots to protected workers.
let SKILL_FILES: Readonly<Record<string, string>> = defaultFiles;
export function useLiveAttachmentSkill(): void {
  SKILL_FILES = {
    ...defaultFiles,
    "attachments/SKILL.md": `---
name: attachments
description: Read, download or attach files directly through a mailbox.
---

{{email_extract}} returns text. Check for truncation.
{{email_attachment}} returns the original. Large files may return a short-lived live link.
{{attach_files}} can be copied within this mailbox by source_message_id and attachment_index. For small files use filename, mime_type and base64 data inline.
Serialize large reads. Let other reads finish before retrying a busy request. Stored uploads and cloud export are disabled.
`,
  };
  bundled = null;
}

export const SKILLS_EXTENSION_ID = "io.modelcontextprotocol/skills";
export const SKILL_URI_PREFIX = "skill://";
export const SKILLS_PAGE_SIZE = 50;
const RPC_INVALID_PARAMS = -32602;

type Rec = Record<string, unknown>;

/** Off only when `MCP_SKILLS` is `off` (or `0`): skills follow MCP_MODERN otherwise. */
export function skillsEnabled(env: { get(name: string): string | undefined } = Deno.env): boolean {
  const value = (env.get("MCP_SKILLS") ?? "").trim().toLowerCase();
  return value !== "off" && value !== "0";
}

/** What server/discover advertises. No optional features (no resources/directory/read). */
export function serverSkillsSettings(): Rec {
  return {};
}

// Keep discovery static. The catalog, including its tool spellings, depends on
// the connection. Never suggest a particular skill before checking the list.
export function withSkillsPointer(instructions: string): string {
  return instructions + "\n\nSKILLS: use skills/list, then read the matching skill:// URI before a workflow or to recover from an error.";
}

export interface ListedTool {
  name: string;
  inputSchema?: { properties?: Record<string, { enum?: string[] }> };
}

type Specs = Record<string, { actions: Record<string, { legacy: string; scope: string; altScopes?: string[] }> }>;

// A template line referencing an unavailable operation is omitted. Resolve
// through the advertised enum, not every alias accepted by dispatch.
export function connectionSkills(tools: ListedTool[], specs: Specs, scopes?: string[], files = SKILL_FILES): Record<string, string> {
  const calls = new Map<string, string>();
  for (const { name, inputSchema } of tools) {
    const props = inputSchema?.properties;
    const actions = props?.action?.enum;
    if (specs[name] && actions) {
      for (const action of actions) {
        const entry = specs[name].actions[action];
        // The consolidated tool can be listed for one action only (e.g.
        // folder_list on a read key). Do not infer its other permissions.
        if (!entry || (scopes && ![entry.scope, ...entry.altScopes ?? []].some(s => scopes.includes(s)))) continue;
        const op = entry.legacy;
        if (op) calls.set(op, "`" + name + "` with `action: \"" + action + "\"`");
      }
    } else {
      calls.set(name, "`" + name + "`");
    }
    if (name === "contact_search" && props?.source) calls.set("book_search", "`contact_search`");
    if (props?.attachments && (!actions || ["draft_create", "draft_update", "email_send", "email_reply"].some(op => calls.has(op)))) calls.set("attach_files", "Files");
    if (name === "automation_create" || name === "automation") {
      calls.set("rule_field", props?.rule_action ? "`rule_action`" : "`action`");
    }
  }
  const triggers: Record<string, string[]> = {
    "finding-mail": ["email_search", "email_list", "email_read"],
    "sending-mail": ["email_send", "email_reply", "email_forward", "draft_create", "draft_send", "schedule_create", "schedule_list"],
    "organizing-mail": ["email_move", "email_flag", "email_delete", "email_search_and_move", "folder_create"],
    attachments: ["email_extract", "email_attachment", "attach_files", "email_save_to_cloud"],
    automations: ["automation_list", "automation_preview", "automation_create"],
    contacts: ["contact_search", "address_book_list"],
    calendars: ["calendar_list", "calendar_availability", "calendar_events"],
  };
  const result: Record<string, string> = {};
  for (const [path, template] of Object.entries(files)) {
    if (!triggers[path.split("/")[0]]?.some((op) => calls.has(op))) continue;
    result[path] = template.split("\n").flatMap((line) => {
      let available = true;
      const rendered = line.replace(/\{\{(\w+)\}\}/g, (_, op) => {
        const call = calls.get(op);
        if (!call) available = false;
        return call ?? "";
      });
      return available ? [rendered] : [];
    }).join("\n").replace(/\n{3,}/g, "\n\n");
  }
  return result;
}

export interface SkillResource {
  uri: string;
  digest: string;
  size: number;
}

export interface SkillEntry {
  uri: string;
  frontmatter: Record<string, string>;
  resources: SkillResource[];
}

export interface SkillError {
  code: number;
  message: string;
  data?: unknown;
}

const encoder = new TextEncoder();

/**
 * The YAML frontmatter of a SKILL.md as a flat object. Our skills use plain
 * `key: value` lines only (strings, optionally quoted); anything else is a
 * bundle error, caught by skills-bundle.test.ts before it ships.
 */
export function parseFrontmatter(text: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) throw new Error("SKILL.md must start with YAML frontmatter");
  const out: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    if (line.trim() === "") continue;
    const kv = /^([a-z][a-z0-9-]*):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`unsupported frontmatter line: ${line}`);
    let value = kv[2].trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = JSON.parse(value);
    else if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1).replaceAll("''", "'");
    out[kv[1]] = value;
  }
  return out;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function skillFileUri(name: string, path: string): string {
  return `${SKILL_URI_PREFIX}${name}/${path}`;
}

/**
 * Every skill, sorted by name, with its full manifest (SKILL.md first, then
 * the other files sorted). Built from a file map so the tests can feed their
 * own; the default is the bundled one, computed once per isolate.
 */
export async function buildSkillCatalog(files: Readonly<Record<string, string>>): Promise<SkillEntry[]> {
  const bySkill = new Map<string, string[]>();
  for (const key of Object.keys(files)) {
    const slash = key.indexOf("/");
    if (slash <= 0) throw new Error(`skill file outside a skill folder: ${key}`);
    const name = key.slice(0, slash);
    bySkill.set(name, [...(bySkill.get(name) ?? []), key.slice(slash + 1)]);
  }
  const entries: SkillEntry[] = [];
  for (const name of [...bySkill.keys()].sort()) {
    const paths = bySkill.get(name)!;
    if (!paths.includes("SKILL.md")) throw new Error(`skill ${name} has no SKILL.md`);
    const ordered = ["SKILL.md", ...paths.filter((p) => p !== "SKILL.md").sort()];
    const resources: SkillResource[] = [];
    for (const path of ordered) {
      const bytes = encoder.encode(files[`${name}/${path}`]);
      resources.push({ uri: skillFileUri(name, path), digest: `sha256:${await sha256Hex(bytes)}`, size: bytes.byteLength });
    }
    const frontmatter = parseFrontmatter(files[`${name}/SKILL.md`]);
    if (frontmatter.name !== name) throw new Error(`skill folder ${name} has frontmatter name ${frontmatter.name}`);
    entries.push({ uri: skillFileUri(name, "SKILL.md"), frontmatter, resources });
  }
  return entries;
}

let bundled: Promise<SkillEntry[]> | null = null;
function bundledCatalog(): Promise<SkillEntry[]> {
  bundled ??= buildSkillCatalog(SKILL_FILES);
  return bundled;
}

function invalid(message: string, data?: unknown): { error: SkillError } {
  return { error: data === undefined ? { code: RPC_INVALID_PARAMS, message } : { code: RPC_INVALID_PARAMS, message, data } };
}

function encodeCursor(offset: number): string {
  return btoa(`skills:${offset}`);
}

function decodeCursor(cursor: string): number | null {
  try {
    const match = /^skills:(\d+)$/.exec(atob(cursor));
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

/** `skills/list`: one page of whole entries (a manifest is never split). */
export async function skillsListResult(
  params: unknown,
  catalog?: SkillEntry[],
  pageSize = SKILLS_PAGE_SIZE,
): Promise<{ result: Rec } | { error: SkillError }> {
  const all = catalog ?? await bundledCatalog();
  const cursor = (params as Rec | undefined)?.cursor;
  let offset = 0;
  if (cursor !== undefined && cursor !== null) {
    const decoded = typeof cursor === "string" ? decodeCursor(cursor) : null;
    if (decoded === null || decoded > all.length) return invalid("Invalid params: unknown cursor");
    offset = decoded;
  }
  const page = all.slice(offset, offset + pageSize);
  const next = offset + pageSize < all.length ? { nextCursor: encodeCursor(offset + pageSize) } : {};
  return { result: { skills: page, ...next } };
}

/** `skills/get`: one entry by its SKILL.md URI. */
export async function skillsGetResult(params: unknown, catalog?: SkillEntry[]): Promise<{ result: Rec } | { error: SkillError }> {
  const all = catalog ?? await bundledCatalog();
  const uri = (params as Rec | undefined)?.uri;
  if (typeof uri !== "string" || uri === "") return invalid("Invalid params: skills/get requires params.uri");
  const skill = all.find((s) => s.uri === uri);
  if (!skill) return invalid(`Skill not found: ${uri}`, { uri });
  return { result: { skill } };
}

/**
 * The skills' SKILL.md files as plain resources, for a modern `resources/list`.
 * The extension does not require it (skills/list is the catalog) and does not
 * forbid it; it helps a client that browses resources and never reads the
 * instructions' pointer. Supporting files stay out: they are reached through
 * the manifest.
 */
export async function skillResourceListEntries(catalog?: SkillEntry[]): Promise<Rec[]> {
  const all = catalog ?? await bundledCatalog();
  return all.map((s) => ({
    uri: s.uri,
    name: s.frontmatter.name,
    description: s.frontmatter.description,
    mimeType: "text/markdown",
  }));
}

export function isSkillUri(uri: unknown): uri is string {
  return typeof uri === "string" && uri.startsWith(SKILL_URI_PREFIX);
}

/** `resources/read` on a skill:// URI: the file as Markdown, or -32602. */
export function skillResourceReadResult(
  uri: string,
  files: Readonly<Record<string, string>> = SKILL_FILES,
): { result: Rec } | { error: SkillError } {
  const key = uri.slice(SKILL_URI_PREFIX.length);
  const text = Object.hasOwn(files, key) ? files[key] : undefined;
  if (text === undefined) return invalid(`Resource not found: ${uri}`, { uri });
  return { result: { contents: [{ uri, mimeType: "text/markdown", text }] } };
}
