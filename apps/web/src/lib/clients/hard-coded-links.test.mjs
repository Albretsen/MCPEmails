// ---------------------------------------------------------------------------
// The links into Claude, ChatGPT, Gemini and Grok Bot that texts write out.
//
// Run with: npm run test:install-links
//
// Articles, mailbox guides and setup pages are plain text, so each carries its
// own copy of a link that install-links.mjs builds for the buttons. When a link
// changes there, this test names every text that still has the old one.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { CHATGPT_DIRECTORY_LISTING_URL } from '../connect/chatgpt.mjs';
import { claudeInstallHref, geminiInstallHref, getInstallAction } from './install-links.mjs';
import { PRODUCTION_MCP_URL } from './mcp-url.mjs';

const lib = new URL('../', import.meta.url);
const LOCALES = ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko'];

/** How a link starts, and every form of it a text may print. */
const LINKS = {
  'https://claude.ai/customize/connectors?': [claudeInstallHref(PRODUCTION_MCP_URL)],
  'https://chatgpt.com/plugins/plugin_': [CHATGPT_DIRECTORY_LISTING_URL],
  'https://gemini.google.com/customize/connectors?': [
    geminiInstallHref(PRODUCTION_MCP_URL),
    // The pattern for any server, in add-custom-mcp-server-to-gemini-app.
    'https://gemini.google.com/customize/connectors?mcp_url=ENCODED_SERVER_URL',
  ],
  // The message in the link may be in the reader's language or in English.
  'https://cursor.com/grok-bot/link/': LOCALES.map((locale) =>
    getInstallAction('grok-bot', { locale, mcpUrl: PRODUCTION_MCP_URL }).href),
};

const files = (path) => readdirSync(new URL(path, lib)).flatMap((name) => {
  const file = `${path}/${name}`;
  if (statSync(new URL(file, lib)).isDirectory()) return files(file);
  return /(?<!\.test)\.(js|mjs|json)$/.test(name) ? [file] : [];
});

/** What a reader gets: no `_sources` in a page's JSON, no comment lines in a post. */
function published(file) {
  const source = readFileSync(new URL(file, lib), 'utf8');
  if (!file.endsWith('.json')) return source.replace(/^\s*\/\/.*$/gm, '');
  const { _sources, ...page } = JSON.parse(source);
  return JSON.stringify(page);
}

test('every written-out link equals the one install-links.mjs builds', () => {
  const texts = ['blog', 'connect/client-guides', 'clients/content'].flatMap(files).map((file) => [file, published(file)]);
  const wrong = [];
  for (const [start, forms] of Object.entries(LINKS)) {
    const allowed = new Set(forms);
    let found = 0;
    for (const [file, text] of texts) {
      for (const [, tail] of text.matchAll(new RegExp(`${RegExp.escape(start)}([^\\s"'\`)<>\\]\\\\]*)`, 'g'))) {
        found += 1;
        if (!allowed.has(start + tail)) wrong.push(`${file}: ${start}${tail}`);
      }
    }
    assert.ok(found > 0, `no text has a link that starts with ${start}`);
  }
  assert.deepEqual(wrong, []);
});
