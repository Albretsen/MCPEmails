// The invoice page in Chinese: npm run test:chinese-invoices
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderRoute } from '../../scripts/test-pages.mjs';
import { invoiceProviders } from '../../src/lib/invoices/regions.ts';
import { UPDATED } from '../../src/lib/invoices/landing.mjs';
import { updatedOn } from '../../src/lib/seo/page-dates.mjs';

const ROUTE = 'invoice-collection';
const GUIDE = 'invoice-collection/[provider]';
const heading = (page) => page.document.querySelector('h1').textContent;
const picture = (page) => page.document.querySelector('main [aria-hidden="true"]').textContent;
const hrefs = (page, root = 'main') => [...page.document.querySelectorAll(`${root} a[href]`)].map((a) => a.getAttribute('href'));

for (const air of [false, true]) {
  const design = air ? 'Air' : 'classic';

  test(`the Chinese page shows a Chinese mailbox and no Gmail (${design})`, async () => {
    const page = await renderRoute(ROUTE, { locale: 'zh' }, { air });
    assert.match(picture(page), /来自 QQ邮箱/);
    assert.doesNotMatch(picture(page), /Gmail|QuickBooks/);
    assert.doesNotMatch(heading(page), /[\p{Script=Han}，] \p{Script=Han}/u, 'no hole between the halves of the title');
    for (const { hint } of invoiceProviders('zh')) assert.match(hint, /\p{Script=Han}/u);
    assert.ok(hrefs(page).includes('/zh/invoice-collection/kingdee'), hrefs(page).join(' '));
  });

  test(`the other languages keep their example (${design})`, async () => {
    for (const locale of ['en', 'de']) {
      const page = await renderRoute(ROUTE, { locale }, { air });
      const [first] = invoiceProviders(locale);
      assert.match(picture(page), /Gmail/, locale);
      assert.ok(picture(page).includes(first.name), locale);
      assert.match(heading(page), /\S \S+$/, `${locale}: one space before the accent`);
    }
  });
}

test('search engines get the Chinese page, its date and its alternates', async () => {
  const page = await renderRoute(ROUTE, { locale: 'zh' });
  const webPage = page.jsonLd[0]['@graph'][0];
  assert.equal(webPage.dateModified, updatedOn('zh', '/invoice-collection', UPDATED));
  assert.ok(webPage.dateModified > UPDATED, 'the Chinese text is newer than the page');
  assert.equal(page.metadata.alternates.canonical, 'https://mcpemails.com/zh/invoice-collection');
  const { languages } = page.metadata.alternates;
  assert.ok(Object.values(languages).some((url) => url === page.metadata.alternates.canonical));
  assert.ok(!Object.values(languages).some((url) => url.includes('/ja/')), 'a language without the page is not offered');
});

test('the Kingdee guide and the Chinese page point at each other', async () => {
  const guide = await renderRoute(GUIDE, { locale: 'zh', provider: 'kingdee' });
  assert.ok(hrefs(guide).includes('/zh/invoice-collection'), hrefs(guide).join(' '));
  assert.match(picture(guide), /来自 QQ邮箱/);
  assert.match(picture(guide), /金蝶精斗云/);
  const trail = guide.jsonLd[0]['@graph'].find((node) => node['@type'] === 'BreadcrumbList').itemListElement;
  assert.deepEqual(trail.map((item) => item.position), [1, 2, 3]);
  assert.equal(trail[1].item, 'https://mcpemails.com/zh/invoice-collection');
  assert.ok(hrefs(guide, 'footer').includes('/zh/invoice-collection'), 'the footer links the page, not the guide');
});

test('a language without an invoice page still answers 404', async () => {
  await assert.rejects(renderRoute(ROUTE, { locale: 'ja' }), { status: 404 });
});
