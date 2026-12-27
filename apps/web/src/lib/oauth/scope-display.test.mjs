// ---------------------------------------------------------------------------
// The permission list on the consent screen: every scope we grant has words,
// and the tools those words name are tools a client really shows.
//
// Run with: npm run test:scope-display
//
// The descriptions name tools on purpose: a person approving access can compare
// them with what their AI app lists. A name that is wrong, or that is missing
// in one language, takes that away, and nothing else would notice.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { SCOPE_DISPLAY, scopeTextKey } from './scope-display.mjs';

const WEB = new URL('../../../', import.meta.url);
const SERVER = new URL('../../supabase/functions/mcp-server/', WEB);
const read = (base, path) => readFileSync(new URL(path, base), 'utf8');

const LOCALES = ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko', 'zh'];
const authMessages = (locale) => JSON.parse(read(WEB, `messages/${locale}/auth.json`)).authorize;
const ENGLISH = authMessages('en').scopes;

/** The scopes in a file's own `VALID_SCOPES = new Set([...])`. */
function validScopes(path) {
  const list = read(WEB, path).match(/VALID_SCOPES = new Set\(\[([\s\S]*?)\]\)/)?.[1];
  assert.ok(list, `${path} still has a VALID_SCOPES list`);
  return [...list.matchAll(/'([a-z]+:[a-z]+)'/g)].map((m) => m[1]);
}

/** tool name -> the action names it takes, for every tool `tools/list` shows. */
function advertisedTools() {
  const source = read(SERVER, 'index.ts');
  const registry = source.match(/const TOOL_REGISTRY: ToolDefinition\[\] = \[([\s\S]*?)\n\];/)[1];
  const specs = source.slice(source.indexOf('const CONSOLIDATED_SPECS: Record<string, ConsolidatedSpec> = {'));
  const hidden = read(SERVER, 'advertised-schema.ts').match(/UNADVERTISED_TOOLS: ReadonlySet<string> = new Set\(\[([^\]]*)\]\)/)[1];
  const tools = new Map();
  for (const [, how, name] of registry.matchAll(/^ {2}(LEGACY_BY_NAME\.get|buildConsolidatedTool)\("([a-z_]+)"/gm)) {
    if (hidden.includes(`"${name}"`)) continue;
    const actions = new Set();
    if (how === 'buildConsolidatedTool') {
      const spec = specs.match(new RegExp(`\\n {2}${name}: \\{\\n([\\s\\S]*?)\\n {2}\\},?\\n`))[1];
      const blocks = spec.slice(spec.indexOf('\n    actions: {')).split(/\n {6}(?=[a-z_]+: \{)/).slice(1);
      for (const block of blocks) if (!block.includes('advertised: false')) actions.add(block.match(/^[a-z_]+/)[0]);
    }
    tools.set(name, actions);
  }
  return tools;
}

const TOOLS = advertisedTools();

/** Names written like a tool: with an underscore, or right before a list of actions in brackets. */
const toolNames = (text) =>
  [...text.matchAll(/[a-z]+(?:_[a-z]+)+|[a-z]+(?=\s?[(（][a-z_]+(?:\/[a-z_]+)*[)）])/g)].map((m) => m[0]);
const slashLists = (text) => [...text.matchAll(/[a-z]+(?:\/[a-z]+)+/g)].map((m) => m[0]);

test('the registry was read: the tools and actions this file relies on are there', () => {
  assert.ok(TOOLS.size > 15, `found ${TOOLS.size} tools`);
  assert.equal(TOOLS.get('email_read').has('search'), true);
  assert.equal(TOOLS.has('signature'), false, 'registered, but not in tools/list');
});

test('every scope the page and the API accept has an icon, a title and a description', () => {
  const scopes = Object.keys(SCOPE_DISPLAY);
  assert.deepEqual(validScopes('app/authorize/page.js'), scopes);
  assert.deepEqual(validScopes('app/api/oauth/authorize/route.ts').toSorted(), scopes.toSorted());
  assert.deepEqual(Object.keys(ENGLISH), scopes.map(scopeTextKey), 'one text per scope, and no text without one');
  for (const scope of scopes) {
    const key = scopeTextKey(scope);
    assert.match(key, /^[a-z]+_[a-z]+$/, 'no colon or dot: next-intl reads a dot as a path');
    assert.ok(ENGLISH[key].title.length > 0 && ENGLISH[key].desc.length > 0, key);
    assert.ok(SCOPE_DISPLAY[scope].icon, scope);
  }
});

test('a scope we do not know has no text key, so the screen shows its raw id', () => {
  assert.equal(scopeTextKey('launch:missiles'), null);
  assert.equal(scopeTextKey('constructor'), null);
});

test('the descriptions name only tools a client is shown, with actions they take', () => {
  for (const [key, { desc }] of Object.entries(ENGLISH)) {
    const read = desc.match(/^([a-z_]+) with action ([a-z_]+)/);
    if (read) assert.ok(TOOLS.get(read[1])?.has(read[2]), `${key}: ${read[0]}`);
    for (const name of toolNames(desc)) assert.ok(TOOLS.has(name), `${key} names "${name}", which tools/list does not show`);
    // "email_read (list/read/search)", "email_organize (move, copy, flag)": every
    // word is an action. Anything else in brackets is prose.
    for (const [, name, inside] of desc.matchAll(/([a-z_]+) \(([a-z_]+(?:(?:\/|, )[a-z_]+)*)\)/g)) {
      for (const action of inside.split(/\/|, /)) {
        assert.ok(TOOLS.get(name).has(action), `${key}: ${name} has no action "${action}"`);
      }
    }
    for (const [scope] of desc.matchAll(/[a-z]+:[a-z]+/g)) assert.ok(scope in SCOPE_DISPLAY, `${key} names the scope ${scope}`);
  }
});

test('every translation names the same tools and actions as the English text', () => {
  for (const locale of LOCALES.slice(1)) {
    const { scopes } = authMessages(locale);
    // A missing translation is the parity test's to report (npm run test:i18n-de).
    if (!scopes) continue;
    for (const [key, { desc }] of Object.entries(ENGLISH)) {
      const known = (text) => [...new Set(toolNames(text).filter((name) => TOOLS.has(name)))].sort();
      assert.deepEqual(known(scopes[key].desc), known(desc), `${locale} ${key}: tool names`);
      assert.deepEqual(slashLists(scopes[key].desc), slashLists(desc), `${locale} ${key}: action names`);
      // "email_read with action search": the action stays a name, not a word.
      const action = desc.match(/with action ([a-z_]+)/)?.[1];
      if (action) assert.match(scopes[key].desc.replaceAll('email_read', ''), new RegExp(`(?<![a-z])${action}(?![a-z])`), `${locale} ${key}: ${action}`);
      assert.deepEqual(scopes[key].desc.match(/[a-z]+:[a-z]+/g), desc.match(/[a-z]+:[a-z]+/g), `${locale} ${key}: scope names`);
    }
  }
});

test('every refusal page.js can show has a title and a sentence', () => {
  const { errors } = authMessages('en');
  const page = read(WEB, 'app/authorize/page.js');
  const codes = [...page.matchAll(/<AuthorizeErrorCard code="(\w+)"/g)].map((m) => m[1]);
  assert.ok(codes.length >= 14, `found ${codes.length} refusals`);
  for (const code of codes) assert.ok(errors[code]?.title && errors[code]?.message, code);
  assert.deepEqual([...new Set(codes)].sort(), Object.keys(errors).filter((key) => key !== 'backToDashboard').sort(), 'and none is left over');
  // The value from the address is only ever a message value, in one place.
  assert.equal(page.match(/clientId=\{clientId\}/g).length, 1);
  assert.equal(existsSync(new URL('components/auth/AuthorizeErrorCard.jsx', WEB)), true);
});
