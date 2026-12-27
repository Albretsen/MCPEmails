// ---------------------------------------------------------------------------
// /zh/for/foreign-trade: a profession page that exists in Chinese only.
// Renders the real route. The rules for its text are in
// src/lib/personas/verticals.test.mjs.
//
// Run with: npm run test:foreign-trade
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderRoute } from '../../scripts/test-pages.mjs';
import { languageTag } from '../../src/i18n/locale-policy.mjs';

const route = 'for/[vertical]';
const vertical = 'foreign-trade';
const url = 'https://mcpemails.com/zh/for/foreign-trade';
const copy = JSON.parse(readFileSync(new URL('../../src/lib/personas/verticals/zh/foreign-trade.json', import.meta.url), 'utf8'));

for (const air of [false, true]) {
  test(`the page shows its reply examples as asked for and as written (air ${air})`, async () => {
    const { document } = await renderRoute(route, { locale: 'zh', vertical }, { air });
    const cards = [...document.querySelectorAll('#replies .founder-does-card')];
    assert.equal(cards.length, copy.replies.items.length);
    cards.forEach((card, i) => {
      const [ask, reply] = card.querySelectorAll('p');
      assert.equal(ask.textContent, copy.replies.items[i].ask);
      assert.equal(reply.textContent, copy.replies.items[i].reply);
      assert.equal(reply.getAttribute('lang'), 'en');
      assert.match(reply.getAttribute('style'), /pre-line/);
    });
    const signup = document.querySelector('a.btn-primary').getAttribute('href');
    assert.match(signup, /^\/signup\?.*lang=zh/);
  });
}

test('it is one page in one language', async () => {
  const { metadata, jsonLd, document } = await renderRoute(route, { locale: 'zh', vertical });
  assert.deepEqual(metadata.alternates, { canonical: url, languages: { [languageTag('zh')]: url, 'x-default': url } });
  assert.ok(jsonLd[0]['@graph'].some((node) => node['@type'] === 'FAQPage'));
  // The language menu offers the other languages' home pages, not a redirect back here.
  const menu = [...document.querySelectorAll('.lang-menu-opt')].map((a) => a.getAttribute('href'));
  assert.ok(menu.includes('/') && menu.includes('/de'), menu.join());
  assert.equal(menu.filter((href) => href.length > 3).length, 0, menu.join());
});

test('every other language is sent to it', async () => {
  for (const locale of ['en', 'nb', 'de', 'ko']) {
    await assert.rejects(renderRoute(route, { locale, vertical }), { status: 308, location: '/zh/for/foreign-trade' }, locale);
  }
  await assert.rejects(renderRoute(route, { locale: 'zh', vertical: 'teams' }), { status: 308, location: '/for/teams' });
  await assert.rejects(renderRoute(route, { locale: 'zh', vertical: 'nothing' }), { status: 404 });
});

test('the sitemaps list the Chinese address only', async () => {
  const entries = (await import('../../app/sitemap.ts')).default().filter((entry) => entry.url.includes('foreign-trade'));
  assert.deepEqual(entries.map((entry) => entry.url), [url]);
  assert.deepEqual(entries[0].alternates.languages, { [languageTag('zh')]: url, 'x-default': url });
});

test('the Chinese footer links it, other footers do not', async () => {
  const link = 'a[href$="/for/foreign-trade"]';
  const zh = await renderRoute('connect', { locale: 'zh' });
  assert.equal(zh.document.querySelector(link).textContent, '外贸邮件');
  const en = await renderRoute('connect', { locale: 'en' });
  assert.equal(en.document.querySelector(link), null);
});
