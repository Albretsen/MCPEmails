// ---------------------------------------------------------------------------
// Two consistency checks, deliberately separate:
//
// 1. SERVER_VERSION must equal the top-level `version` of /server.json, the
//    MCP registry manifest for THIS server. When the initialize handshake
//    reported "1.0.0" against a registry listing of "1.0.4" nothing caught it
//    for months. This test does.
//
// 2. server.json `packages[].version` may trail packages/mcpemails/package.json
//    but never lead it, because the registry only accepts a package version
//    that is actually on npm. A new bridge version is committed before it is
//    published, and server.json follows once it is on npm. That version is the
//    stdio bridge's, not the server's: the bridge is
//    a pure pipe and is republished far less often than the server changes,
//    so it is NOT required to match SERVER_VERSION (see commit 33242bb).
//
// Run: deno test --allow-read supabase/functions/mcp-server/
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { SERVER_VERSION } from "./server-version.ts";

const here = new URL(".", import.meta.url);
const repoRoot = new URL("../../../", here);

function readJson(relative: string): Record<string, unknown> {
  const path = new URL(relative, repoRoot);
  return JSON.parse(Deno.readTextFileSync(path)) as Record<string, unknown>;
}

Deno.test("SERVER_VERSION is a plain semver string", () => {
  assertMatch(SERVER_VERSION, /^\d+\.\d+\.\d+$/);
});

Deno.test("SERVER_VERSION matches server.json's top-level version", () => {
  const manifest = readJson("server.json");
  assertEquals(
    SERVER_VERSION,
    manifest.version,
    "server-version.ts and /server.json disagree; bump both together",
  );
});

/** Numeric comparison of two MAJOR.MINOR.PATCH versions: negative when `a` is
 *  older than `b`. Anything else (a range, a prerelease) throws. */
function compareVersions(a: unknown, b: unknown): number {
  const parse = (version: unknown): number[] => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
    if (!match) throw new Error(`not a MAJOR.MINOR.PATCH version: ${version}`);
    return match.slice(1).map(Number);
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

function assertNotAhead(listed: unknown, packaged: unknown): void {
  assert(
    compareVersions(listed, packaged) <= 0,
    `server.json packages[].version ${listed} is ahead of packages/mcpemails/package.json ${packaged}; the registry requires a version that is on npm`,
  );
}

Deno.test("server.json packages[].version never leads the npm bridge's package.json", () => {
  const manifest = readJson("server.json");
  const bridge = readJson("packages/mcpemails/package.json");
  const packages = manifest.packages as Array<Record<string, unknown>> | undefined;
  for (const pkg of packages ?? []) {
    assertNotAhead(pkg.version, bridge.version);
  }
});

Deno.test("a server.json package version may trail but not lead", () => {
  assertNotAhead("1.0.4", "1.1.0");
  assertNotAhead("1.1.0", "1.1.0");
  assertNotAhead("1.9.0", "1.10.0");
  for (const [listed, packaged] of [["1.1.1", "1.1.0"], ["1.10.0", "1.9.0"], ["2.0.0", "1.9.9"]]) {
    assertThrows(() => assertNotAhead(listed, packaged), Error, "is ahead of");
  }
  assertThrows(() => assertNotAhead("^1.0.0", "1.1.0"), Error, "not a MAJOR.MINOR.PATCH");
});
