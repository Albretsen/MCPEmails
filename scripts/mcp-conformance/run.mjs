#!/usr/bin/env node
/**
 * MCP conformance and regression suite for the STAGING server.
 *
 * Setup (once; does not touch the root lockfile):
 *   npm install --prefix scripts/mcp-conformance --no-workspaces --no-package-lock
 *
 * Usage, from the repo root:
 *   node scripts/mcp-conformance/run.mjs <suite...> [options]
 *
 * Suites: legacy, sdk, modern, bridge, web, all (default: all)
 *
 * Before the deploy (take the baseline):
 *   node scripts/mcp-conformance/run.mjs legacy sdk --expect-modern=off --snapshot <file>
 * After the deploy, flag off:
 *   node scripts/mcp-conformance/run.mjs legacy sdk modern bridge web --expect-modern=off --compare <file>
 * After the deploy, MCP_MODERN=all on staging:
 *   node scripts/mcp-conformance/run.mjs all --compare <file>
 *
 * Options:
 *   --expect-modern=on|off  whether this caller may use 2026-07-28 (default on)
 *   --snapshot <file>       write normalised legacy and SDK responses
 *   --compare <file>        fail on any difference from that snapshot. Only two
 *                           contract changes are tolerated and listed: new names
 *                           in Access-Control-Allow-Headers, and
 *                           X-Accel-Buffering on SSE.
 *   --strict                tolerate nothing in --compare
 *   --url <url>             default https://staging.mcpemails.com/api/mcp
 *   --user-agent <ua>       to test one MCP_MODERN client label, e.g. "claude-x/1"
 *   --gated-user-agent <ua> a client NOT on the MCP_MODERN list, expected refused
 *   --bridge <path>         default packages/mcpemails/bin/mcpemails.js
 *   --card-modern           the server card should list 2026-07-28 (MCP_CARD_MODERN=1)
 *   --key-file <file>       keys made by keys.mjs. Without it (and without
 *                           MCP_E2E_KEY / MCP_E2E_NARROW_KEY) two temporary keys
 *                           are created and revoked around the run.
 *   --env-file <file>       staging env (default ~/.config/mcpemails-staging/staging.env)
 *
 * Read-only: no send, move or delete. Refuses any target but staging or localhost.
 * Exit code 0 only when every check passed and the comparison is clean.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_URL,
  DEFAULT_USER_AGENT,
  assertStagingTarget,
  createReporter,
  diff,
  redact,
} from './lib.mjs';
import { createKeys, revokeKeys, stagingRest } from './keys.mjs';
import { runLegacy } from './legacy.mjs';
import { runModern, runModernOff } from './modern.mjs';
import { runSdk } from './sdk.mjs';
import { runBridge } from './bridge.mjs';
import { runWeb } from './web.mjs';

const SUITES = ['legacy', 'sdk', 'modern', 'bridge', 'web'];
const VALUE_OPTIONS = ['--expect-modern', '--snapshot', '--compare', '--url', '--user-agent', '--gated-user-agent', '--bridge', '--key-file', '--env-file'];
const FLAGS = ['--card-modern', '--strict', '--help'];

function parseArgs(argv) {
  const options = {};
  const suites = [];
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].startsWith('--') ? argv[i].split(/=(.*)/s) : [argv[i]];
    if (VALUE_OPTIONS.includes(name)) {
      const value = inline ?? argv[++i];
      if (value === undefined) throw new Error(`${name} needs a value.`);
      options[name.slice(2)] = value;
    } else if (FLAGS.includes(name)) options[name.slice(2)] = true;
    else if (name === 'all') suites.push(...SUITES);
    else if (SUITES.includes(name)) suites.push(name);
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return { options, suites: new Set(suites.length ? suites : SUITES) };
}

async function main() {
  const { options, suites } = parseArgs(process.argv.slice(2));
  if (options.help) {
    const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    console.log(source.slice(source.indexOf('/**'), source.indexOf('*/') + 2));
    return 0;
  }
  const expect = options['expect-modern'] ?? 'on';
  if (!['on', 'off'].includes(expect)) throw new Error('--expect-modern is on or off.');
  const expectModern = expect === 'on';

  const config = {
    url: options.url ?? DEFAULT_URL,
    userAgent: options['user-agent'] ?? DEFAULT_USER_AGENT,
    gatedUserAgent: options['gated-user-agent'],
  };
  await assertStagingTarget(config.url);

  const envFile = options['env-file'];
  let temporary = null;
  const needsKey = [...suites].some((s) => s !== 'web');
  if (needsKey) {
    if (options['key-file']) Object.assign(config, JSON.parse(readFileSync(options['key-file'], 'utf8')));
    else if (process.env.MCP_E2E_KEY) {
      config.key = process.env.MCP_E2E_KEY;
      config.narrowKey = process.env.MCP_E2E_NARROW_KEY;
    } else {
      temporary = await createKeys({ envFile });
      Object.assign(config, temporary);
      console.log('Created temporary staging keys.');
    }
  }
  let db = null;
  try {
    db = stagingRest(envFile);
  } catch {
    // No staging env: the database checks are skipped.
  }

  console.log(`Target ${config.url}, suites: ${[...suites].join(' ')}, expect-modern=${expect}`);
  const reporter = createReporter();
  const cases = {};
  const bridgePath = resolve(options.bridge ?? fileURLToPath(new URL('../../packages/mcpemails/bin/mcpemails.js', import.meta.url)));

  const runners = {
    legacy: () => runLegacy(config, reporter, cases),
    sdk: () => runSdk(config, reporter, cases, { expectModern }),
    modern: () => (expectModern ? runModern(config, reporter, { db }) : runModernOff(config, reporter)),
    bridge: () => runBridge(config, reporter, { bridgePath, expectModern }),
    web: () => runWeb(config, reporter, { cardModern: Boolean(options['card-modern']) }),
  };

  try {
    for (const suite of SUITES.filter((s) => suites.has(s))) {
      await reporter.check(`${suite} suite ran`, runners[suite]);
    }
  } finally {
    if (temporary) {
      const count = await revokeKeys([temporary.keyId, temporary.narrowKeyId], { envFile });
      console.log(`\nRevoked ${count} temporary key(s).`);
    }
  }

  let differences = 0;
  if (options.compare) {
    const baseline = JSON.parse(readFileSync(options.compare, 'utf8'));
    // Only the suites that ran now are compared.
    const inScope = (all) => Object.fromEntries(Object.entries(all).filter(([id]) => suites.has(id.split('/')[0])));
    const result = diff(inScope(baseline.cases), inScope(cases));
    const failures = options.strict ? [...result.failures, ...result.expected] : result.failures;
    differences = failures.length;
    console.log(`\nCOMPARE with ${options.compare} (taken ${baseline.takenAt})`);
    console.log(`  ${Object.keys(inScope(baseline.cases)).length} baseline cases, ${Object.keys(inScope(cases)).length} now`);
    if (!options.strict && result.expected.length) {
      console.log(`  ${result.expected.length} expected contract change(s), e.g.\n      ${result.expected[0]}`);
    }
    for (const line of failures.slice(0, 60)) console.log(`  DIFF  ${line}`);
    if (failures.length > 60) console.log(`  ... and ${failures.length - 60} more`);
    if (!failures.length) console.log('  no unexpected differences');
  }

  if (options.snapshot) {
    const text = `${JSON.stringify({ takenAt: new Date().toISOString(), url: config.url, cases }, null, 1)}\n`;
    const withoutTime = JSON.stringify(cases);
    if (redact(withoutTime).includes('<api-key>') && !withoutTime.includes('<api-key>')) {
      throw new Error('Refusing to write the snapshot: it contains something shaped like an API key.');
    }
    writeFileSync(options.snapshot, text);
    console.log(`\nSnapshot: ${Object.keys(cases).length} cases -> ${options.snapshot}`);
  }

  const failed = reporter.results.filter((r) => !r.ok);
  const skipped = reporter.results.filter((r) => r.skipped).length;
  console.log(`\n${reporter.results.length - failed.length - skipped} passed, ${failed.length} failed, ${skipped} skipped, ${differences} snapshot difference(s)`);
  if (failed.length) console.log(`Failed:\n${failed.map((f) => `  - ${f.name}`).join('\n')}`);
  return failed.length || differences ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(redact(error.message));
    process.exit(1);
  },
);
