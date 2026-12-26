// Run with: npm run test:markdown-pages
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { htmlToMarkdown } from './html-markdown.mjs';
import { markdownHref } from './markdown-pages.mjs';
import { isMarkdownPage, MARKDOWN_HEADERS } from './markdown-paths.mjs';
import { releasedProviders } from '../connect/release.mjs';

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const md = (body) => htmlToMarkdown(`<body>${body}</body>`, { link: (href) => href });

test('Markdown copies stay out of search', () => {
  assert.equal(MARKDOWN_HEADERS['X-Robots-Tag'], 'noindex');
  for (const file of ['app/data/pages/[...path]/route.js', 'src/lib/llms/guide-response.js']) {
    assert.match(read(file), /\.\.\.MARKDOWN_HEADERS/);
    assert.match(read(file), /rel="canonical"/);
  }
  assert.doesNotMatch(read('app/sitemap.ts'), /\.md['"`]|guidePath|markdownHref/);
  // A robots.txt block would hide the noindex from crawlers.
  assert.doesNotMatch(read('app/robots.ts'), /\.md|\/data/);
});

test('covers every provider page and only reference pages', () => {
  for (const p of releasedProviders()) assert.ok(isMarkdownPage(`/connect/${p.slug}`), p.slug);
  for (const path of ['/docs/api', '/help', '/connect/caldav', '/connect/google/calendar']) assert.ok(isMarkdownPage(path), path);
  for (const path of ['/', '/pricing', '/connect', '/connect/yahoo/claude', '/blog/x', '/dashboard', '/connect/../dashboard', '/connect/gmail.md']) {
    assert.ok(!isMarkdownPage(path), path);
  }
  assert.equal(markdownHref('/connect/gmail'), '/connect/gmail.md');
  assert.equal(markdownHref('/docs/claude'), '/data/guides/en/claude.md');
  assert.equal(markdownHref('/pricing'), null);
});

test('converts headings, links, lists, tables and code', () => {
  assert.equal(md('<h2>Set <b>up</b></h2><p>Use <code>a b</code> <a href="/x">here</a>.</p>'), '## Set **up**\n\nUse `a b` [here](/x).\n');
  assert.equal(md('<ol><li>One</li><li><p>Two</p><p>More</p></li></ol>'), '1. One\n2. Two\n\n   More\n');
  assert.equal(md('<table><tr><th>A</th><th>B</th></tr><tr><td>1|2</td><td></td></tr></table>'), '| A | B |\n| --- | --- |\n| 1\\|2 |  |\n');
  assert.equal(md('<pre><code>a:\n<span>  b</span>\n</code></pre>'), '```\na:\n  b\n```\n');
  assert.equal(md('<details><summary><span>Q</span><span>Hint</span></summary><p>A</p></details>'), '### Q\n\nHint\n\nA\n');
  assert.equal(md('<a href="/a">A</a><a href="/b">B</a>'), '[A](/a) [B](/b)\n');
});

test('leaves out navigation, controls and hidden decoration', () => {
  assert.equal(md('<header class="nav">N</header><nav>n</nav><p>Keep</p><button>B</button><span aria-hidden="true">x</span><footer>F</footer><script>s</script>'), 'Keep\n');
});
