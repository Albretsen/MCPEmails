// ---------------------------------------------------------------------------
// The home page: what /zh leads with, and the app strip's logos.
//
// Run with: npm run test:chinese-home
//
// Renders the real route. The strip gets stand-in brands with the ids and the
// Chinese apps that arrive with other work, and the client registry a stand-in
// with a page for every app in LEAD_APP_GUIDES; both are also run as they are.
// ---------------------------------------------------------------------------

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { LEAD_APP_GUIDES, LEAD_MAILBOXES, diagramApps, leadBrands, localAppName } from '../../src/lib/connect/locale-leads.mjs';
import { LOCAL_NAMES } from '../../src/lib/connect/display-name.mjs';
import { REVIEWS } from './reviews.mjs';

const clientsUrl = new URL('../../src/lib/clients/clients.mjs', import.meta.url).href;
const registry = await import(clientsUrl);
let useStandIn = false;
const standInClients = [...LEAD_APP_GUIDES.zh].reverse()
  .map((slug) => ({ slug, name: slug === 'doubao' ? '豆包工作' : `App ${slug}`, category: 'assistant', locales: ['zh'] }));
mock.module(clientsUrl, {
  namedExports: {
    ...registry,
    clientsForLocale: (locale) => (useStandIn && locale === 'zh' ? standInClients : registry.clientsForLocale(locale)),
  },
});

const logosUrl = new URL('../dashboard/clientLogos.js', import.meta.url).href;
const { CLIENT_LOGOS, MCP_CLIENT_BRANDS } = await import(logosUrl);

const { renderRoute } = await import('../../scripts/test-pages.mjs');
const { agentSubLine } = await import('./Sections.jsx');

const DESIGNS = [false, true];
const cache = new Map();
async function home(locale, { air = false, stand = false } = {}) {
  const key = JSON.stringify([locale, air, stand]);
  if (!cache.has(key)) {
    useStandIn = stand;
    // The Air home page is served in English only and has its own tests.
    cache.set(key, await renderRoute('', { locale }, { air: air && locale !== 'en' }));
    useStandIn = false;
  }
  return cache.get(key);
}
const hrefs = (root, selector) => [...root.querySelectorAll(selector)].map((a) => a.getAttribute('href'));

// ── The app strip ───────────────────────────────────────────────────────────

test('the strip draws every logo once and each copy points at it', async () => {
  for (const [locale, air] of [['en', false], ['zh', false], ['zh', true]]) {
    const { document, html } = await home(locale, { air });
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    assert.equal(new Set(ids).size, ids.length, `${locale}: an id appears twice`);

    const logos = [...document.querySelectorAll('.marquee-item svg')];
    const inUse = new Set();
    for (const svg of logos) {
      assert.equal(svg.childElementCount, 1);
      const id = svg.querySelector('use').getAttribute('href').slice(1);
      const shape = document.getElementById(id);
      const logo = CLIENT_LOGOS[id.replace(/^marquee-/, '')];
      assert.equal(shape.getAttribute('d'), logo.d, id);
      assert.equal(shape.getAttribute('fill-rule'), logo.fillRule ?? null, id);
      // What the logo looked like when it was drawn in place.
      assert.equal(svg.getAttribute('viewBox'), logo.viewBox, id);
      assert.deepEqual(['width', 'height', 'fill'].map((name) => svg.getAttribute(name)), ['17', '17', '#fff'], id);
      assert.equal(shape.hasAttribute('fill'), false, `${id} would ignore the tile's white`);
      inUse.add(id);
    }
    assert.ok(logos.length > inUse.size * 3, `${locale}: the strip repeats its logos`);
    for (const id of inUse) {
      const { d } = document.getElementById(id).attributes;
      assert.equal(html.split(d.value).length, 2, `${locale}: ${id} is drawn more than once`);
    }
    // The definitions take no room and are not read out.
    const sprite = document.querySelector('.marquee > svg');
    assert.deepEqual(['width', 'height', 'aria-hidden'].map((name) => sprite.getAttribute(name)), ['0', '0', 'true']);
    assert.match(sprite.getAttribute('style'), /position:\s*absolute/);
  }
});

test('the strip keeps its order and its length, and loops', async () => {
  const names = [...(await home('en')).document.querySelectorAll('.marquee-item')].map((el) => el.textContent);
  const half = names.slice(0, names.length / 2);
  assert.deepEqual(names.slice(half.length), half, 'the second half is not the first half again');
  assert.ok(half.length >= 39, `${half.length} items do not fill an ultra-wide screen`);
  const round = new Set(names).size;
  assert.equal(half.length % round, 0);
  for (let i = round; i < half.length; i += round) assert.deepEqual(half.slice(i, i + round), half.slice(0, round));
  assert.equal(half[0], MCP_CLIENT_BRANDS[0].name);
});

test('the strip leads with the Chinese apps on /zh, behind the visitor\'s own', () => {
  const brands = ['chatgpt', 'claude', 'cursor', 'deepseek', 'kimi', 'workbuddy', 'codex'].map((id) => ({ id }));
  const ids = (list) => list.map((b) => b.id);
  assert.deepEqual(ids(leadBrands(brands, 'zh')), ['workbuddy', 'kimi', 'deepseek', 'codex', 'chatgpt', 'claude', 'cursor']);
  assert.deepEqual(ids(leadBrands(brands, 'zh', 'claude')), ['claude', 'workbuddy', 'kimi', 'deepseek', 'codex', 'chatgpt', 'cursor']);
  assert.deepEqual(ids(leadBrands(brands, 'zh', 'kimi')).slice(0, 3), ['kimi', 'workbuddy', 'deepseek']);
  for (const locale of ['en', 'ja', 'de']) assert.equal(leadBrands(brands, locale, 'claude'), brands);
  // Brands without an id (the list as it is today) keep their order.
  const today = [{ name: 'Claude' }, { name: 'ChatGPT' }];
  assert.deepEqual(leadBrands(today, 'zh'), today);
});

// ── The diagram, the links and the mockup ───────────────────────────────────

test('the diagram names the Chinese apps first on /zh', async () => {
  const message = 'Claude · Cursor · VS Code · ChatGPT · 任何 MCP 客户端';
  assert.equal(agentSubLine(message, null, 'zh'), 'WorkBuddy · Kimi · 豆包工作 · Claude · 任何 MCP 客户端');
  assert.equal(agentSubLine(message, 'chatgpt', 'zh'), 'ChatGPT · WorkBuddy · Kimi · 豆包工作 · Claude · 任何 MCP 客户端');
  assert.equal(agentSubLine(message, null, 'en'), message);
  assert.deepEqual(diagramApps(['Claude', 'Cursor'], 'nb'), ['Claude', 'Cursor']);
  assert.equal(localAppName('Doubao', 'zh'), '豆包工作');
  assert.equal(localAppName('Doubao', 'en'), 'Doubao');
  for (const air of DESIGNS) {
    const nodes = [...(await home('zh', { air })).document.querySelectorAll('.pipe-node .s')].map((el) => el.textContent);
    assert.match(nodes[0], /^WorkBuddy · Kimi · 豆包工作 · /);
    assert.match(nodes.at(-1), /^QQ邮箱 · /);
  }
});

test('/zh links the Chinese mailboxes and guides first, and app guides once they exist', async () => {
  for (const air of DESIGNS) {
    const rows = [...(await home('zh', { air })).document.querySelectorAll('#email-mcp-server .whatis-links')];
    const mailboxes = LEAD_MAILBOXES.zh.map((slug) => `/zh/connect/${slug}`);
    assert.deepEqual(hrefs(rows[0], 'a'), [...mailboxes, '/zh/connect/imap', '/zh/for/business', '/zh/connect']);
    LEAD_MAILBOXES.zh.forEach((slug, i) => assert.ok(rows[0].querySelectorAll('a')[i].textContent.endsWith(LOCAL_NAMES.zh[slug])));
    const guides = hrefs(rows[1], 'a');
    assert.deepEqual(guides.slice(0, 2), ['/zh/blog/qq-mail-ai-guide', '/zh/blog/email-authorization-code']);
    assert.ok(guides.includes('/zh/blog/connect-claude-to-email'));
  }

  const appRow = (document) => hrefs(document, '#email-mcp-server .whatis-links:nth-of-type(5) a');
  const existing = LEAD_APP_GUIDES.zh.filter((slug) => registry.clientsForLocale('zh').some((c) => c.slug === slug));
  assert.deepEqual(appRow((await home('zh')).document), existing.map((slug) => `/zh/docs/${slug}`));
  const { document } = await home('zh', { stand: true });
  assert.deepEqual(appRow(document), LEAD_APP_GUIDES.zh.map((slug) => `/zh/docs/${slug}`));
  assert.ok([...document.querySelectorAll('.whatis-links a')].some((a) => a.textContent === '豆包工作连接邮箱'));
});

test('the other languages link what they linked before', async () => {
  for (const [locale, prefix] of [['en', ''], ['de', '/de']]) {
    const rows = [...(await home(locale)).document.querySelectorAll('#email-mcp-server .whatis-links')];
    assert.deepEqual(rows.map((row) => hrefs(row, 'a')), [
      ['/connect/imap', '/for/business', '/connect', ...(locale === 'en' ? ['/best-email-mcp-servers'] : [])].map((h) => prefix + h),
      ['/blog/connect-claude-to-email', '/blog/connect-chatgpt-to-email', '/blog/claude-imap-connector'].map((h) => prefix + h),
    ], locale);
  }
});

test('the dashboard mockup shows Chinese mailboxes on /zh', async () => {
  const text = async (locale) => (await home(locale)).document.body.textContent;
  assert.match(await text('zh'), /work-exmail/);
  assert.doesNotMatch(await text('zh'), /work-gmail|ops-fastmail/);
  assert.match(await text('en'), /work-gmail/);
});

// ── The testimonial ─────────────────────────────────────────────────────────

test('/zh shows the testimonial in Chinese with the original under it, and no Google Maps link', async () => {
  const [review] = REVIEWS;
  for (const air of DESIGNS) {
    const { document, html, jsonLd } = await home('zh', { air });
    const [shown, original] = document.querySelectorAll('.proof-quote p');
    assert.ok(shown.textContent.includes(review.translations.zh.pullQuote));
    assert.equal(original.querySelector('q').textContent, review.pullQuote);
    assert.equal(original.querySelector('q').getAttribute('lang'), 'en');
    assert.match(original.textContent, /^英文原文：/);
    assert.equal(document.querySelector('.proof-fig .review-source').tagName, 'SPAN');
    assert.doesNotMatch(html, /google\.com\/maps/);
    const markup = JSON.stringify(jsonLd);
    assert.ok(markup.includes(review.pullQuote), 'the structured data lost the reviewer\'s own words');
  }
});

test('the other languages show the testimonial as written, linked to its source', async () => {
  const [review] = REVIEWS;
  for (const locale of ['en', 'de']) {
    const { document, jsonLd } = await home(locale);
    assert.equal(document.querySelectorAll('.proof-quote p').length, 1);
    assert.ok(document.querySelector('.proof-quote').textContent.includes(review.pullQuote));
    assert.equal(document.querySelector('.proof-fig a.review-source').getAttribute('href'), review.sourceUrl);
    assert.ok(JSON.stringify(jsonLd).includes(review.sourceUrl));
  }
});
