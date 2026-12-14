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
// from crypto.subtle: no I/O, no customer data. Every key sees the same
// skills, so the results are cacheScope "public".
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

Use email_read with action extract for text or attachment for the file.
Large files may return a short-lived live link. Attach a file from this
mailbox using source_message_id and attachment_index. For small files
provide filename, mime_type and base64 data inline. The draft editor
accepts files directly. Stored uploads and cloud export are disabled.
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

/**
 * A few words after a skill's name in the instructions pointer, only where the
 * name alone does not say what the skill covers. Every key must be a bundled
 * skill (skills.test.ts).
 */
export const SKILL_POINTER_HINTS: Readonly<Record<string, string>> = {
  // Short on purpose: the paragraph shares SERVER_INSTRUCTIONS_MAX_BYTES.
  "organizing-mail": "labels",
  rules: "automations",
};

/**
 * The SKILLS paragraph of the modern server/discover instructions, built from
 * the bundled skill names so it cannot name a skill that does not exist.
 *
 * SEP-2640, "Pointer from Server Instructions": a server MAY direct the agent
 * to skill URIs from its instructions. Without it, the 2026-12-13 blind test
 * found the skills only by guessing skills/list: resources/list does not carry
 * skill:// URIs (the spec does not ask it to), so nothing else names them.
 * Modern requests with the extension on only; a legacy answer never changes.
 */
export function skillsInstructionsParagraph(files: Readonly<Record<string, string>> = SKILL_FILES): string {
  const names = [...new Set(Object.keys(files).map((key) => key.slice(0, key.indexOf("/"))))].sort();
  const listed = names.map((name) => Object.hasOwn(SKILL_POINTER_HINTS, name) ? `${name} (${SKILL_POINTER_HINTS[name]})` : name);
  return `SKILLS: read skill://<name>/SKILL.md before a task: ${listed.join(", ")}.`;
}

/** Instructions with the SKILLS paragraph appended. */
export function withSkillsPointer(instructions: string, files: Readonly<Record<string, string>> = SKILL_FILES): string {
  return `${instructions}\n\n${skillsInstructionsParagraph(files)}`;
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
