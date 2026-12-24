// ---------------------------------------------------------------------------
// Where each server function runs, checked against a written-down decision.
//
// Staging pins all Node.js functions to Stockholm. A separate rewrite
// routes MCP calls to Frankfurt. Global network ingress is out of scope.
//
// HOW THE REGION IS SET, and what this test therefore reads:
//
//   apps/web/vercel.json  `functions: { "<pattern>": { "regions": [...] } }`
//
// That is the ONLY mechanism that reaches a Node.js function on Vercel. The
// Next.js route segment export `preferredRegion` does not: Next writes it to
// .next/server/functions-config-manifest.json, and the Vercel builder
// (@vercel/next, getPageLambdaGroups) destructures `regions` out of that entry
// and throws it away for Node.js functions. It is honoured only for the edge
// runtime, and Next 16.3 deprecates it besides. So an export in a route file
// would look like a pin and do nothing; a check below refuses it.
//
// The builder resolves a function's options with
//
//   for (const [pattern, fn] of Object.entries(config.functions))
//     if (sourceFile === pattern || minimatch(sourceFile, pattern)) return fn
//
// i.e. FIRST match in file order wins, an exact path matches itself even when
// it contains [brackets], and a `**` never matches a path segment that starts
// with a dot (app/.well-known needs its own pattern). resolveRegion() below
// mirrors that for the small subset of glob syntax the config is allowed to
// use, and refuses any syntax outside that subset rather than guess.
//
// Verified against real build output on 2026-10-02 (Vercel CLI 54.6.1,
// @vercel/next 4.17.5): given a vercel.json with per-function regions, an
// offline `vercel build` writes "regions" into .vc-config.json for every one
// of the function sources exactly as this resolver predicts, and minimatch
// 10.1.1, the version that CLI resolves for the builder, agrees with
// compilePattern() on all of them (as does 3.1.5).
//
// Run: node --test src/lib/deploy/function-regions.test.mjs
// ---------------------------------------------------------------------------
import { mailEdgeHeaders } from './mail-edge.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  EVERY_FUNCTION_IS_PINNED,
  PATTERNS_ALLOWED_MAX_DURATION,
  PROJECT_DEFAULT_REGION,
  ROUTE_MAX_DURATIONS,
  ROUTES,
} from './function-regions.expected.mjs';

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const APP_DIR = path.join(WEB_ROOT, 'app');
const VERCEL_JSON = path.join(WEB_ROOT, 'vercel.json');

/** The only regions a function here has a reason to be in. */
const KNOWN_REGIONS = ['arn1'];

/** vercel.json schema: `functions` has maxProperties 50. */
const MAX_FUNCTION_PATTERNS = 50;

/**
 * Files Next.js compiles into a server function: pages, route handlers and the
 * metadata routes. Layouts, loading/error boundaries and components are part
 * of a page's function, not functions of their own.
 */
const FUNCTION_SOURCE =
  /^(page|route|default|opengraph-image|twitter-image|icon|apple-icon|sitemap|robots|manifest)\.(js|jsx|ts|tsx|mjs)$/;

function listFunctionSources() {
  const found = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (FUNCTION_SOURCE.test(name)) found.push(path.relative(WEB_ROOT, full).split(path.sep).join('/'));
    }
  })(APP_DIR);
  return found.sort();
}

function readSource(file) {
  return readFileSync(path.join(WEB_ROOT, file), 'utf8');
}

function isEdgeRuntime(file) {
  return /^export\s+const\s+runtime\s*=\s*['"](edge|experimental-edge)['"]/m.test(readSource(file));
}

/** vercel.json, or null when the file does not exist. */
function readVercelConfig() {
  if (!existsSync(VERCEL_JSON)) return null;
  return JSON.parse(readFileSync(VERCEL_JSON, 'utf8'));
}

/** `functions` as [pattern, options] pairs, in file order (which is match order). */
function functionPatterns(config) {
  return Object.entries(config?.functions ?? {});
}

/**
 * Compile a `functions` pattern to a RegExp, for the subset of minimatch
 * syntax this config may use:
 *
 *   literal path segments    letters, digits, . _ - ( ) and simple [abc] groups
 *   *                        a whole segment: any one segment not starting with "."
 *   **                       a whole segment: zero or more segments, none starting with "."
 *
 * `[abc]` inside a literal segment is a character class to minimatch, so it is
 * compiled as one; a path that contains real brackets (app/[locale]/...) can
 * only be named by its exact path, which the caller checks by equality first.
 * Anything else (?, {}, !, extglobs, backslashes, a * inside a segment, nested
 * or dotted brackets) throws: a pattern this function cannot model must not be
 * guessed at.
 */
const ANY_SEGMENT = '(?!\\.)[^/]+';
const LITERAL_SEGMENT = /^(?:[A-Za-z0-9._()-]|\[[A-Za-z0-9_]+\])+$/;

export function compilePattern(pattern) {
  if (/[?{}!\\+@]/.test(pattern)) throw new Error(`Unsupported glob syntax in "${pattern}"`);
  const segments = pattern.split('/');
  let source = '';
  segments.forEach((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === '**') {
      // Zero or more whole segments. As the final segment it has to consume
      // the rest of the path, which always has at least the file name left.
      source += last ? `${ANY_SEGMENT}(?:/${ANY_SEGMENT})*` : `(?:${ANY_SEGMENT}/)*`;
      return;
    }
    if (segment === '*') source += ANY_SEGMENT;
    else if (!LITERAL_SEGMENT.test(segment)) throw new Error(`Unsupported path segment "${segment}" in "${pattern}"`);
    // Escape the regex metacharacters a literal may contain. [ and ] are left
    // alone on purpose: they stay a character class, as they are to minimatch.
    else source += segment.replace(/[\\.()]/g, '\\$&');
    if (!last) source += '/';
  });
  return new RegExp(`^${source}$`);
}

/** Index of the first pattern that matches `file`, or -1. Mirrors getLambdaOptionsFromFunction. */
function firstMatch(file, patterns) {
  return patterns.findIndex(([pattern]) => file === pattern || compilePattern(pattern).test(file));
}

/**
 * Where `file` runs, and whether a vercel.json pattern put it there.
 * Edge-runtime functions take no region from vercel.json at all.
 */
function resolveRegion(file, patterns) {
  if (isEdgeRuntime(file)) return { region: 'edge', pinned: false, pattern: null };
  const index = firstMatch(file, patterns);
  if (index === -1) return { region: PROJECT_DEFAULT_REGION, pinned: false, pattern: null };
  const [pattern, options] = patterns[index];
  const regions = options?.regions;
  if (!Array.isArray(regions) || regions.length !== 1) {
    throw new Error(`vercel.json functions["${pattern}"] must name exactly one region`);
  }
  return { region: regions[0], pinned: true, pattern };
}

const sources = listFunctionSources();
const config = readVercelConfig();
const patterns = functionPatterns(config);
const expected = new Map(ROUTES.map(([file, region]) => [file, region]));

test('every function source under app/ has a region decision, and every decision has a file', () => {
  const undecided = sources.filter((file) => !expected.has(file));
  const stale = [...expected.keys()].filter((file) => !sources.includes(file));
  assert.deepEqual(
    undecided,
    [],
    `No region decision for: ${undecided.join(', ')}. Add a row to function-regions.expected.mjs ` +
      `saying where it should run and why, and make apps/web/vercel.json agree.`,
  );
  assert.deepEqual(stale, [], `Rows for files that no longer exist: ${stale.join(', ')}`);
});

test('the decision table is well formed', () => {
  assert.ok(sources.length > 100, `expected to find the app's routes, found ${sources.length}`);
  assert.equal(new Set(ROUTES.map(([file]) => file)).size, ROUTES.length, 'duplicate rows');
  for (const row of ROUTES) {
    assert.equal(row.length, 4, `row must be [file, region, database round trips, other calls]: ${row[0]}`);
    const [file, region, database, other] = row;
    assert.ok([...KNOWN_REGIONS, 'edge'].includes(region), `${file}: unknown region "${region}"`);
    assert.ok(typeof database === 'string' && database.length > 0, `${file}: database round trips missing`);
    assert.ok(typeof other === 'string' && other.length > 0, `${file}: other network calls missing ("-" for none)`);
  }
  assert.ok(KNOWN_REGIONS.includes(PROJECT_DEFAULT_REGION));
});

test('every function resolves to the region its decision names', () => {
  const wrong = [];
  for (const file of sources) {
    if (!expected.has(file)) continue; // reported by the first test
    const actual = resolveRegion(file, patterns);
    if (actual.region !== expected.get(file)) {
      wrong.push(`${file}: decided ${expected.get(file)}, resolves to ${actual.region}` +
        (actual.pattern ? ` via "${actual.pattern}"` : ' via the project default'));
    }
  }
  assert.deepEqual(wrong, []);
});

test('functions are pinned by a pattern, or none is: never a mixture', () => {
  const nodeFunctions = sources.filter((file) => !isEdgeRuntime(file));
  const pinned = nodeFunctions.filter((file) => resolveRegion(file, patterns).pinned);
  if (EVERY_FUNCTION_IS_PINNED) {
    const unpinned = nodeFunctions.filter((file) => !pinned.includes(file));
    assert.deepEqual(
      unpinned,
      [],
      `These run wherever the Vercel project default points, and would move if it changed: ${unpinned.join(', ')}`,
    );
  } else {
    assert.deepEqual(pinned, [], 'the table says nothing is pinned, but vercel.json pins these');
  }
});

test('vercel.json region config stays inside what this test can model', () => {
  if (config === null) {
    assert.equal(EVERY_FUNCTION_IS_PINNED, false, 'vercel.json is missing but the table says every function is pinned');
    return;
  }
  // This file exists to set function regions and must do nothing else. Until
  // it was added the project had no vercel.json at all, so ANY other top-level
  // key (trailingSlash, cleanUrls, crons, headers, redirects, rewrites, ...)
  // is new platform behaviour arriving through a file whose only reviewer is
  // this test. Headers and redirects live in next.config.js. One exception
  // is `ignoreCommand` (build skipping, no runtime effect): previews stay
  // skipped, and production skips only when nothing the web build reads
  // changed since the last deployed commit (VERCEL_GIT_PREVIOUS_SHA, when it
  // is an ancestor of HEAD, so a multi-commit staging fast-forward is diffed
  // whole), else since the first parent; a failing diff (no HEAD^) builds.
  //
  // /api/mcp is an external rewrite to the mcp-server edge function
  // (2026-10-20), so no Vercel function runs per MCP call. It lived here until
  // 2026-10-26 and now lives in next.config.js rewrites(), built from
  // MCP_EDGE_URL so a staging project can target its own Supabase. An
  // external rewrite in next.config.js compiles to the same platform route.
  // The response contract it relies on is
  // supabase/functions/mcp-server/web-ingress.ts; the pinned default is
  // checked in the test below.
  // Second exception (2026-12-09): `schedules`, holding exactly the
  // outage-watch probe. Every other job runs from pg_cron, but the outage alert
  // must not depend on the database it watches, so Vercel's scheduler starts it.
  // Pinned here so a new schedule is a reviewed decision, not a drive-by.
  assert.deepEqual(
    Object.keys(config).sort(),
    ['$schema', 'functions', 'ignoreCommand', 'regions', 'schedules'],
    'apps/web/vercel.json may contain only "$schema", "functions", "ignoreCommand", "regions" and "schedules"',
  );
  assert.deepEqual(config.schedules, {
    'outage-watch': { schedule: '* * * * *', path: '/api/internal/outage-watch', requestMethod: 'GET', jitter: 1 },
  });
  // Vercel rejects an ignoreCommand over 256 characters, and the deployment
  // then fails before the step runs: every preview AND production deploy.
  assert.ok(config.ignoreCommand.length <= 256, `ignoreCommand is ${config.ignoreCommand.length} characters; Vercel allows 256`);
  // Catch framework-generated functions with no source pattern too.
  assert.deepEqual(config.regions, [PROJECT_DEFAULT_REGION]);
  assert.equal(config.functionFailoverRegions, undefined);
  assert.ok(patterns.length <= MAX_FUNCTION_PATTERNS, `vercel.json allows at most ${MAX_FUNCTION_PATTERNS} function patterns`);

  patterns.forEach(([pattern, options], index) => {
    assert.ok(pattern.startsWith('app/'), `"${pattern}" must name files under app/`);
    assert.doesNotThrow(() => compilePattern(pattern), `"${pattern}"`);
    // Regions only. maxDuration lives next to the handler as a route segment
    // export (see app/api/stripe/webhook/route.ts); two places to set it is one too many.
    // PATTERNS_ALLOWED_MAX_DURATION is the pinned set of entries that may also
    // carry one, and it is empty.
    const allowedKeys = PATTERNS_ALLOWED_MAX_DURATION.includes(pattern) ? ['maxDuration', 'regions'] : ['regions'];
    for (const key of Object.keys(options)) {
      assert.ok(allowedKeys.includes(key), `functions["${pattern}"] may not set "${key}"`);
    }
    assert.ok('regions' in options, `functions["${pattern}"] must set "regions"`);
    assert.ok(Array.isArray(options.regions) && options.regions.length === 1, `functions["${pattern}"] must name exactly one region`);
    assert.ok(KNOWN_REGIONS.includes(options.regions[0]), `functions["${pattern}"]: unknown region "${options.regions[0]}"`);
    // A pattern that is never the first match for anything is dead, or is
    // shadowed by an earlier one, which usually means the order is wrong.
    const decides = sources.filter((file) => firstMatch(file, patterns) === index);
    assert.ok(decides.length > 0, `functions["${pattern}"] decides no function (dead, or shadowed by an earlier pattern)`);
  });

  // The proxy (proxy.ts, the former middleware) is not under app/ and must not
  // be given a region: it runs before routing, at the edge location nearest
  // the visitor.
  assert.equal(firstMatch('proxy.ts', patterns), -1);
});

test('no route uses the preferredRegion export', () => {
  // It does nothing for a Node.js function on Vercel (see the header) and is
  // deprecated in Next 16.3. A route that exported it would look pinned to a
  // reader and to nothing else.
  const offenders = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(js|jsx|ts|tsx|mjs)$/.test(name) && !/\.test\./.test(name)) {
        if (/^export\s+const\s+preferredRegion\b/m.test(readFileSync(full, 'utf8'))) {
          offenders.push(path.relative(WEB_ROOT, full));
        }
      }
    }
  })(APP_DIR);
  assert.deepEqual(offenders, [], 'set the region in apps/web/vercel.json instead');
});

test('the function durations set next to the handlers are the pinned set', () => {
  // The builder merges a vercel.json entry with the route's own segment config
  // into one function. Region config must never cost a route its duration, so
  // the set that exists today is pinned: a route gaining, losing or changing
  // `export const maxDuration` has to be written down here as well.
  const found = {};
  for (const file of sources) {
    const match = /^export\s+const\s+maxDuration\s*=\s*(\d+)\s*;?\s*$/m.exec(readSource(file));
    if (match) found[file] = Number(match[1]);
  }
  assert.deepEqual(found, ROUTE_MAX_DURATIONS);
  for (const pattern of PATTERNS_ALLOWED_MAX_DURATION) {
    assert.ok(patterns.some(([candidate]) => candidate === pattern), `"${pattern}" is not a vercel.json pattern`);
  }
});

test('there is no second place a server function could come from', () => {
  // This test walks app/ and nothing else. A pages/ directory (API routes,
  // getServerSideProps pages) or a src/app tree would build functions it
  // cannot see, and they would run in the project default region unreviewed.
  for (const dir of ['pages', 'src/pages', 'src/app', 'api']) {
    assert.ok(!existsSync(path.join(WEB_ROOT, dir)), `apps/web/${dir} exists: its functions are invisible to the region test`);
  }
});

test('the pattern matcher behaves like the builder (minimatch) for the syntax in use', () => {
  const matches = (file, pattern) => file === pattern || compilePattern(pattern).test(file);

  // ** spans any depth, including bracketed and parenthesised segments.
  assert.ok(matches('app/api/mcp/route.ts', 'app/api/**'));
  assert.ok(matches('app/api/inboxes/[id]/check/route.ts', 'app/api/**'));
  assert.ok(matches('app/api/[[...unmatched]]/route.ts', 'app/api/**'));
  assert.ok(matches('app/(auth)/login/page.js', 'app/(auth)/**'));
  assert.ok(matches('app/[locale]/page.tsx', 'app/**'));
  assert.ok(matches('app/sitemap.ts', 'app/**'));
  assert.ok(matches('app/a/b/c/page.js', 'app/**/page.js'));
  assert.ok(matches('app/page.js', 'app/**/page.js'));

  // ...but never into a dot-directory: .well-known needs its own pattern.
  assert.ok(!matches('app/.well-known/security.txt/route.ts', 'app/**'));
  assert.ok(matches('app/.well-known/security.txt/route.ts', 'app/.well-known/**'));

  // A pattern is anchored at both ends and does not match a sibling prefix.
  assert.ok(!matches('app/apiary/route.ts', 'app/api/**'));
  assert.ok(!matches('app/api', 'app/api/**'));
  assert.ok(!matches('src/app/api/x/route.ts', 'app/api/**'));
  assert.ok(!matches('proxy.ts', 'app/**'));

  // An exact path matches itself even though [id] is a character class to a
  // glob; as a glob it would only match a one-letter directory.
  assert.ok(matches('app/api/inboxes/[id]/check/route.ts', 'app/api/inboxes/[id]/check/route.ts'));
  assert.ok(matches('app/api/inboxes/d/check/route.ts', 'app/api/inboxes/[id]/check/route.ts'));
  assert.ok(!matches('app/api/inboxes/[id]/route.ts', 'app/api/inboxes/[id]/check/route.ts'));

  // * is one whole segment.
  assert.ok(matches('app/auth/google/route.ts', 'app/auth/*/route.ts'));
  assert.ok(!matches('app/auth/gmail/callback/route.ts', 'app/auth/*/route.ts'));

  // Syntax outside the modelled subset is refused, not guessed at.
  for (const unsupported of ['app/{a,b}/**', 'app/a?/**', 'app/!(x)/**', 'app/api/*.ts', 'app/\\[locale\\]/**']) {
    assert.throws(() => compilePattern(unsupported), unsupported);
  }
});

test('/api/mcp rewrites to the production edge function unless MCP_EDGE_URL says otherwise', async () => {
  const require = createRequire(import.meta.url);
  const configPath = path.join(WEB_ROOT, 'next.config.js');
  const load = async (edgeUrl, env = {}) => {
    const keys = ['MCP_EU_ROUTING', 'CI', 'VERCEL', 'VERCEL_GIT_COMMIT_REF', 'APP_ENV', 'NEXT_PUBLIC_APP_ENV', 'NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'MCP_EDGE_URL', 'EU_SELF_HOSTED', 'EU_DIRECT_STAGING', 'VERCEL_ENV', 'VERCEL_REGION', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'];
    const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    for (const key of keys) delete process.env[key];
    Object.assign(process.env, env);
    process.env.CI = '1';
    delete process.env.VERCEL;
    if (edgeUrl === undefined) delete process.env.MCP_EDGE_URL;
    else process.env.MCP_EDGE_URL = edgeUrl;
    try {
      delete require.cache[require.resolve(configPath)];
      const nextConfig = require(configPath);
      return { rewrites: await nextConfig.rewrites(), headers: await nextConfig.headers(), images: nextConfig.images, output: nextConfig.output };
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };

  const local = {
    APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', EU_SELF_HOSTED: '1',
    NEXT_PUBLIC_APP_URL: 'https://localhost:18443', NEXT_PUBLIC_SUPABASE_URL: 'https://localhost:18443',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-test',
  };
  assert.deepEqual((await load('https://mcpemails.com/api/mcp', local)).rewrites.beforeFiles, []);
  assert.deepEqual((await load(undefined, local)).images.remotePatterns, []);
  for (const override of [
    { VERCEL_REGION: 'arn1' }, { APP_ENV: 'production' }, { NEXT_PUBLIC_APP_ENV: 'production' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://swvaxorwumispmjaaszb.supabase.co' },
    { NEXT_PUBLIC_APP_URL: 'https://localhost:18444' }, { NEXT_PUBLIC_SUPABASE_ANON_KEY: '' },
    { NEXT_PUBLIC_APP_URL: 'https://example.com', NEXT_PUBLIC_SUPABASE_URL: 'https://example.com' },
  ]) await assert.rejects(() => load(undefined, { ...local, ...override }), /Isolated staging/);

  const direct = {
    APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', EU_DIRECT_STAGING: '1',
    NEXT_PUBLIC_APP_URL: 'https://staging.mcpemails.com',
    NEXT_PUBLIC_SUPABASE_URL: 'https://staging.mcpemails.com',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'new-project-test',
  };
  const regional = await load('https://mcpemails.com/api/mcp', direct);
  assert.equal(regional.output, 'standalone');
  assert.deepEqual(regional.rewrites.beforeFiles, []);
  assert.deepEqual(regional.images.remotePatterns, []);
  for (const override of [
    { VERCEL_REGION: 'arn1' }, { VERCEL_ENV: 'preview' }, { EU_SELF_HOSTED: '1' },
    { APP_ENV: 'production' }, { NEXT_PUBLIC_APP_ENV: 'production' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://wwsstwvvkjfqmuuasecu.supabase.co' },
    { NEXT_PUBLIC_APP_URL: 'https://mcpemails.com' }, { NEXT_PUBLIC_SUPABASE_ANON_KEY: '' },
  ]) await assert.rejects(() => load(undefined, { ...direct, ...override }), /Direct staging/);

  const prod = await load(undefined);
  assert.equal(prod.images.remotePatterns[0].hostname, '**.supabase.co');
  assert.deepEqual(prod.rewrites.beforeFiles, [
    {
      source: '/api/mcp',
      destination: 'https://swvaxorwumispmjaaszb.supabase.co/functions/v1/mcp-server/web?forceFunctionRegion=us-east-1',
    },
  ]);
  assert.deepEqual(
    prod.headers.find((h) => h.source === '/api/mcp'),
    { source: '/api/mcp', headers: [{ key: 'x-vercel-enable-rewrite-caching', value: '0' }] },
  );

  const stale = 'https://example.supabase.co/functions/v1/mcp-server/web?forceFunctionRegion=us-east-1';
  assert.equal((await load(stale)).rewrites.beforeFiles[0].destination, stale);
  const env = { APP_ENV: 'staging', NEXT_PUBLIC_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co/' };
  for (const selector of [{ VERCEL_GIT_COMMIT_REF: 'staging' }, { NEXT_PUBLIC_APP_URL: 'https://staging.mcpemails.com/' }]) {
    await assert.rejects(() => load(stale, { ...env, ...selector }), /approved NEXT_PUBLIC_SUPABASE_URL/);
    const approved = 'https://wwsstwvvkjfqmuuasecu.supabase.co';
    const hosted = await load(stale, { ...env, ...selector, NEXT_PUBLIC_SUPABASE_URL: approved + '/' });
    assert.equal(hosted.images.maximumRedirects, 0);
    assert.deepEqual(hosted.images.remotePatterns, [{
      protocol: 'https', hostname: new URL(approved).hostname, port: '', pathname: '/storage/v1/object/public/**',
    }]);
    assert.equal(hosted.rewrites.beforeFiles[0].destination, approved + '/functions/v1/mcp-server/web?forceFunctionRegion=eu-central-1');
  }
  const live = { MCP_EU_ROUTING: '1', NEXT_PUBLIC_APP_URL: 'https://mcpemails.com',
    NEXT_PUBLIC_SUPABASE_URL: 'https://swvaxorwumispmjaaszb.supabase.co' };
  const pinned = (await load(stale, live)).rewrites.beforeFiles;
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].destination, live.NEXT_PUBLIC_SUPABASE_URL + '/functions/v1/mcp-server/web?forceFunctionRegion=eu-central-1');
  assert.deepEqual(pinned[0].missing, [{ type: 'header', key: 'x-region' }, { type: 'query', key: 'forceFunctionRegion' }]);
  await assert.rejects(() => load(stale, { ...live, NEXT_PUBLIC_SUPABASE_URL: 'https://other.invalid' }), /MCP_EU_ROUTING/);
  const staging = await load(stale, env);
  assert.deepEqual(staging.rewrites.beforeFiles, [{
    source: '/api/mcp',
    missing: [{ type: 'header', key: 'x-region' }, { type: 'query', key: 'forceFunctionRegion' }],
    destination: 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/mcp-server/web?forceFunctionRegion=eu-central-1',
  }, {
    source: '/lab/air-final',
    has: [{ type: 'query', key: 'layout', value: 'launch' }],
    destination: '/en/lab/air-final',
  }]);
  assert.deepEqual((await load(undefined, env)).rewrites, staging.rewrites);
  for (const invalid of ['', 'http://abcdefghijklmnopqrst.supabase.co', 'https://swvaxorwumispmjaaszb.supabase.co', 'https://abcdefghijklmnopqrst.supabase.co.example.org']) {
    await assert.rejects(() => load(stale, { ...env, NEXT_PUBLIC_SUPABASE_URL: invalid }), /NEXT_PUBLIC_SUPABASE_URL/);
  }
  await assert.rejects(() => load(stale, { VERCEL_GIT_COMMIT_REF: 'staging' }), /NEXT_PUBLIC_SUPABASE_URL/);
  await assert.rejects(() => load('http://insecure.example/x'), /MCP_EDGE_URL/);
});

test('all web calls to the mail function pin Frankfurt on staging', () => {
  const callers = [...sources, 'src/lib/invoices/engine.ts', 'src/lib/approvals/fetch-original.ts'].filter((file) => readSource(file).includes('/functions/v1/mcp-server/'));
  const headers = mailEdgeHeaders('test', 'staging');
  assert.equal(headers['x-region'], 'eu-central-1');
  assert.equal(headers.Authorization, 'Bearer test');
  assert.equal(mailEdgeHeaders('test', 'production')['x-region'], undefined);
  assert.ok(callers.length >= 4);
  for (const file of callers) {
    assert.match(readSource(file), /headers: mailEdgeHeaders\(/, file);
  }
});

test('production server requests pin Frankfurt on opt-in', () => {
  const old = process.env.MCP_EU_ROUTING;
  try {
    process.env.MCP_EU_ROUTING = '1';
    assert.equal(mailEdgeHeaders('test', 'production')['x-region'], 'eu-central-1');
  } finally {
    if (old === undefined) delete process.env.MCP_EU_ROUTING;
    else process.env.MCP_EU_ROUTING = old;
  }
});
