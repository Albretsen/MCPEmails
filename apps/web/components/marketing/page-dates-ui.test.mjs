// ---------------------------------------------------------------------------
// The date on the Chinese docs pages: the line a reader sees and the block
// Baidu reads, from the dates the sitemap uses. No other language has either.
// The mailbox pages have the same check in chinese-mailbox-pages.test.mjs.
//
// Run with: npm run test:page-dates
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { renderRoute } from '../../scripts/test-pages.mjs';
import { clientsForLocale } from '../../src/lib/clients/clients.mjs';
import { DOCS_UPDATED } from '../../src/lib/seo/page-dates.mjs';
import { BaiduDates, UpdatedLine, chineseDate } from './PageDates.jsx';

const sitemap = Object.fromEntries((await import('../../app/sitemap.ts')).default()
  .map((entry) => [entry.url, new Date(entry.lastModified).toISOString().slice(0, 10)]));

const FOLDERS = { '/docs': 'docs/(catalogue)', '/docs/providers': 'docs/(catalogue)/providers' };
const ROUTES = [
  ...Object.keys(DOCS_UPDATED).map((path) => ({ path, route: FOLDERS[path] ?? path.slice(1), params: {} })),
  ...clientsForLocale('zh').map(({ slug }) => ({ path: `/docs/${slug}`, route: 'docs/[client]', params: { client: slug } })),
];

for (const { path, route, params } of ROUTES) {
  test(`${path} is dated in Chinese and in no other language`, async () => {
    const url = `https://mcpemails.com/zh${path}`;
    for (const air of [false, true]) {
      const { document, jsonLd, metadata } = await renderRoute(route, { locale: 'zh', ...params }, { air });
      const lines = [...document.querySelectorAll('.page-updated')];
      assert.equal(lines.length, 1, `air ${air}`);
      assert.match(lines[0].textContent, /^更新于 \d{4}年\d{1,2}月\d{1,2}日$/);
      assert.ok(lines[0].closest('.pricing-page-hero'), 'the line is in the hero');
      const updated = lines[0].querySelector('time').getAttribute('datetime');
      const baidu = jsonLd.filter((node) => node.pubDate);
      assert.equal(baidu.length, 1);
      assert.deepEqual([baidu[0]['@id'], baidu[0].description], [url, metadata.description]);
      assert.ok(baidu[0].upDate.startsWith(updated) && baidu[0].pubDate <= baidu[0].upDate, JSON.stringify(baidu[0]));
      assert.equal(updated, sitemap[url], 'the page and the sitemap name different days');
    }
    const { document, jsonLd } = await renderRoute(route, { locale: 'en', ...params }, { air: true });
    assert.equal(document.querySelector('.page-updated'), null);
    assert.ok(jsonLd.every((node) => !node.pubDate && !node.upDate));
  });
}

test('without dates there is nothing', () => {
  assert.equal(renderToStaticMarkup(createElement(UpdatedLine, { dates: null })), '');
  assert.equal(renderToStaticMarkup(createElement(BaiduDates, { url: 'x', title: 'x', description: 'x', dates: null })), '');
  assert.equal(chineseDate('2026-09-03'), '2026年9月3日');
});
