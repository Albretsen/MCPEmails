#!/usr/bin/env node
// Bundles supabase/functions/mcp-server/skills/<name>/** into
// supabase/functions/mcp-server/skills-bundle.generated.ts, so the edge
// function serves the skills with no file reads at runtime (the same way
// ui/review-card.html.ts carries the draft card). Deploys with --use-api and
// with Docker bundling alike, because the bundle is a plain TypeScript import.
//
// Run after editing any skill file:  node scripts/build-mcp-skills.mjs
// skills-bundle.test.ts fails while the generated file is out of date.

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fnDir = join(root, "supabase/functions/mcp-server");
const skillsDir = join(fnDir, "skills");
const outFile = join(fnDir, "skills-bundle.generated.ts");

function walk(dir) {
  return readdirSync(dir).sort().flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = walk(skillsDir).map((full) => ({
  path: relative(skillsDir, full).split("\\").join("/"),
  text: readFileSync(full, "utf8"),
}));

const body = files
  .map((f) => `  ${JSON.stringify(f.path)}: ${JSON.stringify(f.text)},`)
  .join("\n");

writeFileSync(
  outFile,
  `// GENERATED FILE, DO NOT HAND-EDIT.
// Source:     supabase/functions/mcp-server/skills/
// Regenerate: node scripts/build-mcp-skills.mjs
// Served by skills.ts (MCP Skills extension, io.modelcontextprotocol/skills).

/** Every skill file, keyed by "<skill-name>/<path inside the skill>". */
export const SKILL_FILES: Readonly<Record<string, string>> = {
${body}
};
`,
);
console.log(`wrote ${relative(root, outFile)} (${files.length} files)`);
