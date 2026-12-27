// ---------------------------------------------------------------------------
// Chinese is written without spaces between words, and full-width punctuation
// carries its own gap. A name filled into a sentence ("将 通用 IMAP 连接") or a
// lead-in joined to its link ("更多指南： 怎么") leaves a hole that nobody sees in
// the source, so this reads the finished pages.
//
// Run with: npm run test:chinese-gaps
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEAD_MAILBOXES } from '../../src/lib/connect/locale-leads.mjs';
import { LOCALE_ONLY_POSTS } from '../../src/lib/blog/locale-only-posts.mjs';
import { renderRoute } from '../../scripts/test-pages.mjs';

const HOLE = /.{0,10}[\p{Script=Han}、。，：；！？）] \p{Script=Han}.{0,10}/u;
const BLOCKS = 'p, li, h1, h2, h3, h4, dt, dd, th, td, summary, figcaption, blockquote';

/** What a reader sees in one piece, then the title, the description and the JSON-LD. */
function holes({ document, metadata, jsonLd }) {
  const texts = [...document.querySelectorAll(BLOCKS)]
    .filter((el) => !el.querySelector(BLOCKS) && !el.querySelector('div'))
    .map((el) => el.textContent);
  (function walk(node) {
    if (typeof node === 'string') texts.push(node);
    else if (node && typeof node === 'object') Object.values(node).forEach(walk);
  })([metadata.title, metadata.description, jsonLd]);
  return [...new Set(texts.flatMap((text) => text.match(HOLE)?.[0] ?? []))];
}

const REWRITTEN = [
  'ai-agent-triage-summarize-inbox', 'build-email-auto-responder-mcp-agent', 'is-it-safe-to-give-ai-agent-email-access',
  'manage-multiple-email-accounts-with-ai', 'what-is-an-mcp-email-server',
];
const PAGES = [
  ['', {}],
  ['connect', {}],
  ...[...LEAD_MAILBOXES.zh, 'outlook', 'imap'].map((provider) => ['connect/[provider]', { provider }]),
  ...[...LOCALE_ONLY_POSTS.map((post) => post.slug), ...REWRITTEN].map((slug) => ['blog/[slug]', { slug }]),
  ['for/[vertical]', { vertical: 'foreign-trade' }],
  ['invoice-collection', {}],
  ['invoice-collection/[provider]', { provider: 'kingdee' }],
];

for (const [route, params] of PAGES) {
  test(`/zh/${route} ${Object.values(params)} has no hole in its Chinese text`, async () => {
    for (const air of [false, true]) {
      assert.deepEqual(holes(await renderRoute(route, { locale: 'zh', ...params }, { air })), [], `air ${air}`);
    }
  });
}
