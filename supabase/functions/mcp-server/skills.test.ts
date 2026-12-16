// skills.ts: result shapes, digests, pagination, -32602, and the bundled
// skills themselves (in sync with skills/, valid frontmatter, Claude Code's
// size limits, no em dashes).

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { SKILL_FILES } from "./skills-bundle.generated.ts";
import {
  buildSkillCatalog,
  parseFrontmatter,
  skillResourceReadResult,
  skillsEnabled,
  skillsGetResult,
  connectionSkills,
  skillsListResult,

} from "./skills.ts";

const FIXTURE: Record<string, string> = {
  "alpha/SKILL.md": "---\nname: alpha\ndescription: Use when alpha.\n---\n\nBody A\n",
  "alpha/references/notes.md": "notes\n",
  "beta/SKILL.md": "---\nname: beta\ndescription: \"Use when beta: quoted.\"\n---\n\nBody B\n",
  "gamma/SKILL.md": "---\nname: gamma\ndescription: 'It''s gamma.'\n---\nBody C\n",
};

async function sha(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return "sha256:" + Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.test("catalog: atomic entries, SKILL.md first, sha256 hex digests and byte sizes of the served text", async () => {
  const catalog = await buildSkillCatalog(FIXTURE);
  assertEquals(catalog.map((s) => s.uri), ["skill://alpha/SKILL.md", "skill://beta/SKILL.md", "skill://gamma/SKILL.md"]);
  assertEquals(catalog[0], {
    uri: "skill://alpha/SKILL.md",
    frontmatter: { name: "alpha", description: "Use when alpha." },
    resources: [
      { uri: "skill://alpha/SKILL.md", digest: await sha(FIXTURE["alpha/SKILL.md"]), size: FIXTURE["alpha/SKILL.md"].length },
      { uri: "skill://alpha/references/notes.md", digest: await sha("notes\n"), size: 6 },
    ],
  });
  assertEquals(catalog[1].frontmatter.description, "Use when beta: quoted.");
  assertEquals(catalog[2].frontmatter.description, "It's gamma.");
  // The digest is over UTF-8 bytes, so a multi-byte character counts as its bytes.
  const [utf] = await buildSkillCatalog({ "u/SKILL.md": "---\nname: u\ndescription: ø\n---\n" });
  assertEquals(utf.resources[0].size, new TextEncoder().encode("---\nname: u\ndescription: ø\n---\n").byteLength);
});

Deno.test("catalog: refuses a folder/name mismatch, a missing SKILL.md, and frontmatter it cannot read", async () => {
  await assertRejects(() => buildSkillCatalog({ "a/SKILL.md": "---\nname: b\ndescription: x\n---\n" }));
  await assertRejects(() => buildSkillCatalog({ "a/notes.md": "x" }));
  await assertRejects(() => buildSkillCatalog({ "a/SKILL.md": "no frontmatter" }));
  await assertRejects(() => buildSkillCatalog({ "a/SKILL.md": "---\nname: a\n  nested: x\n---\n" }));
});

Deno.test("skills/list: pages of whole entries with an opaque nextCursor; a bad cursor is -32602", async () => {
  const catalog = await buildSkillCatalog(FIXTURE);
  const first = await skillsListResult({}, catalog, 2);
  assert("result" in first);
  assertEquals((first.result.skills as unknown[]).length, 2);
  assertEquals((first.result.skills as Array<{ resources: unknown[] }>)[0].resources.length, 2);
  const cursor = first.result.nextCursor as string;
  assertEquals(typeof cursor, "string");
  const second = await skillsListResult({ cursor }, catalog, 2);
  assert("result" in second);
  assertEquals((second.result.skills as Array<{ uri: string }>).map((s) => s.uri), ["skill://gamma/SKILL.md"]);
  assertEquals("nextCursor" in second.result, false);
  for (const bad of ["nope", 7, btoa("skills:99")]) {
    const out = await skillsListResult({ cursor: bad }, catalog, 2);
    assert("error" in out);
    assertEquals(out.error.code, -32602);
  }
  const whole = await skillsListResult({ cursor: null }, catalog);
  assert("result" in whole);
  assertEquals((whole.result.skills as unknown[]).length, 3);
});

Deno.test("skills/get: the same entry as the list; unknown or missing uri is -32602", async () => {
  const catalog = await buildSkillCatalog(FIXTURE);
  const got = await skillsGetResult({ uri: "skill://beta/SKILL.md" }, catalog);
  assert("result" in got);
  assertEquals(got.result, { skill: catalog[1] });
  for (const params of [{ uri: "skill://nope/SKILL.md" }, { uri: "skill://alpha/references/notes.md" }, {}, undefined]) {
    const out = await skillsGetResult(params, catalog);
    assert("error" in out);
    assertEquals(out.error.code, -32602);
  }
});

Deno.test("resources/read on skill://: Markdown text; an unknown file is -32602", () => {
  const ok = skillResourceReadResult("skill://alpha/references/notes.md", FIXTURE);
  assert("result" in ok);
  assertEquals(ok.result, { contents: [{ uri: "skill://alpha/references/notes.md", mimeType: "text/markdown", text: "notes\n" }] });
  for (const uri of ["skill://alpha/missing.md", "skill://zeta/SKILL.md", "skill://toString", "skill://"]) {
    const out = skillResourceReadResult(uri, FIXTURE);
    assert("error" in out, uri);
    assertEquals(out.error.code, -32602);
  }
});

Deno.test("MCP_SKILLS: on unless off or 0", () => {
  const env = (value?: string) => ({ get: (_: string) => value });
  assertEquals([undefined, "", "1", "on"].map((v) => skillsEnabled(env(v))), [true, true, true, true]);
  assertEquals(["off", "OFF", "0"].map((v) => skillsEnabled(env(v))), [false, false, false]);
});

// ── The bundled skills ─────────────────────────────────────────────────────

Deno.test("bundle: skills-bundle.generated.ts matches skills/ (run node scripts/build-mcp-skills.mjs)", async () => {
  const dir = new URL("./skills/", import.meta.url);
  const onDisk: Record<string, string> = {};
  async function walk(url: URL, prefix: string) {
    for await (const entry of Deno.readDir(url)) {
      if (entry.isDirectory) await walk(new URL(`${entry.name}/`, url), `${prefix}${entry.name}/`);
      else onDisk[`${prefix}${entry.name}`] = await Deno.readTextFile(new URL(entry.name, url));
    }
  }
  await walk(dir, "");
  assertEquals(SKILL_FILES, onDisk);
});

Deno.test("bundle: every skill is valid and within Claude Code's limits", async () => {
  const catalog = await buildSkillCatalog(SKILL_FILES);
  assertEquals(catalog.map((s) => s.frontmatter.name), [
    "attachments",
    "automations",
    "calendars",
    "contacts",
    "finding-mail",
    "organizing-mail",
    "sending-mail",
  ]);
  for (const skill of catalog) {
    const { name, description } = skill.frontmatter;
    // Agent Skills naming: lowercase letters, digits, hyphens, at most 64.
    assert(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && name.length <= 64, name);
    assert(typeof description === "string" && description.length > 0 && description.length <= 1024, name);
    assertEquals(Object.keys(skill.frontmatter).sort(), ["description", "name"], `${name}: no allowed-tools or other keys`);
    // Claude Code: 100 KB per file, 400 KB per skill.
    assert(skill.resources.every((r) => r.size <= 100_000), name);
    assert(skill.resources.reduce((sum, r) => sum + r.size, 0) <= 400_000, name);
  }
  for (const [path, text] of Object.entries(SKILL_FILES)) {
    assert(!text.includes("—"), `${path}: no em dashes`);
    assert(!text.includes("–"), `${path}: no en dashes`);
  }
  // The parser reads every bundled SKILL.md without throwing.
  for (const path of Object.keys(SKILL_FILES).filter((p) => p.endsWith("/SKILL.md"))) parseFrontmatter(SKILL_FILES[path]);
});

Deno.test("calendar and contact skills follow the granted operations", () => {
  const render = (...names: string[]) => connectionSkills(names.map(name => ({ name })), {});
  assertEquals(render("inbox_list"), {});
  const basic = render("calendar_list", "calendar_availability", "contact_search");
  const calendar = basic["calendars/SKILL.md"];
  assert(calendar.includes("calendar_availability"));
  assert(!/calendar_events|calendar_confirm|calendar_prepare|calendar_create/.test(calendar));
  assert(!/contact_confirm|address_book|resolved_email/.test(basic["contacts/SKILL.md"]));
  const full = connectionSkills([
    { name: "contact_search", inputSchema: { properties: { source: {} } } },
    { name: "address_book_list" }, { name: "contact_confirm" },
    { name: "calendar_events" }, { name: "calendar_confirm" },
  ], {});
  assert(full["contacts/SKILL.md"].includes("resolved_email"));
  assert(full["contacts/SKILL.md"].includes("contact_confirm"));
  assert(full["calendars/SKILL.md"].includes("calendar_confirm"));
  assert(!full["calendars/SKILL.md"].includes("calendar_prepare"));
});
