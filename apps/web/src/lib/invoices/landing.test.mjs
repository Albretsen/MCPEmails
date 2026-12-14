import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guideFor } from '../../../app/[locale]/invoice-collection/[provider]/guides.mjs';
import { copy } from '../../../app/[locale]/invoice-collection/content.mjs';
import { GUIDES, GUIDE_ROUTES, LOCALES, PATH } from './landing.mjs';
import { localizedHref } from '../../i18n/language-switcher.mjs';
import { invoiceCountries, invoiceCountry, invoiceProviders, recognizedDomains } from './regions.ts';
import { TITLE_MAX, DESCRIPTION_MAX } from '../seo/title.mjs';

test('invoice landing page only advertises locales with complete copy and provider guides', () => {
  assert.deepEqual(Object.keys(copy).sort(), [...LOCALES].sort());
  for (const locale of LOCALES) {
    const c = copy[locale];
    assert.deepEqual(Object.keys(c), Object.keys(copy.en), locale);
    assert.ok(c.meta.title.length <= TITLE_MAX, locale);
    assert.ok(c.meta.description.length <= DESCRIPTION_MAX, locale);
    assert.equal(c.steps.length, 3);
    assert.equal(c.faq.length, 3);
    assert.doesNotMatch(JSON.stringify(c), /[<>—]/);
    for (const p of invoiceProviders(locale)) {
      assert.match(p.guide, /^https:\/\//);
      assert.ok(p.hint);
      if (locale !== 'en') assert.notEqual(p.hint, invoiceProviders('en').find(q => q.id === p.id).hint);
    }
  }
  const read = path => readFileSync(new URL('../../../' + path, import.meta.url), 'utf8');
  assert.ok(read('proxy.ts').includes("'" + PATH + "'"));
  assert.match(read('app/sitemap.ts'), /path: INVOICE_PATH,.*locales: INVOICE_LOCALES/);
  assert.match(read('components/marketing/Sections.jsx'), /invoiceLocales.includes\(locale\).*href=\{invoicePath\}/);
});

test('regional suggestions support overrides and never hide other accounting software', () => {
  const providers = invoiceProviders('en');
  for (const [locale, id] of Object.entries({
    'en-US': 'quickbooks', 'en-GB': 'xero', 'en-AU': 'xero', nb: 'fiken', es: 'holded',
    fr: 'pennylane', de: 'lexware', 'en-SE': 'fortnox',
  })) {
    assert.equal(invoiceProviders(locale)[0].id, id, locale);
    assert.ok(invoiceCountries(locale).some(c => c.code === invoiceCountry(locale)));
  }
  assert.deepEqual(invoiceProviders('en', 'NO').slice(0, 2).map(p => p.id), ['fiken', 'tripletex']);
  assert.equal(invoiceProviders('nb', 'US')[0].id, 'quickbooks');
  for (const { code } of invoiceCountries('en')) {
    const list = invoiceProviders('en', code);
    assert.equal(list.length, providers.length);
    assert.ok(list[0].countries.includes(code));
  }
});

test('automatic accounting destination exceptions are limited to dedicated intake domains', () => {
  assert.deepEqual([...recognizedDomains].sort(), [
    'arkivplats.se', 'assist.intuit.com', 'bilag.fiken.no', 'dext.cc', 'ebilag.com',
    'holdedbox.com', 'inbox.lexware.email', 'suppliers.pennylane.com', 'xerofiles.com',
  ]);
});

test('regional invoice guides register only Norwegian Fiken and English Xero URLs', () => {
  assert.deepEqual(GUIDES, { nb: 'fiken', en: 'xero' });
  for (const { locale, path } of GUIDE_ROUTES) {
    const guide = guideFor(locale);
    assert.equal(guide.provider, GUIDES[locale]);
    assert.ok(guide.meta.title.length <= TITLE_MAX);
    assert.ok(guide.meta.description.length <= DESCRIPTION_MAX);
    assert.ok(invoiceProviders(locale).some(p => p.id === guide.provider && p.guide === guide.sourceUrl));
    assert.equal(guide.steps.length, 3);
    assert.ok(guide.faq.length >= 3);
    assert.doesNotMatch(JSON.stringify(guide), /[<>—]/);
    assert.equal(guideFor(locale).path, path);
  }
  for (const locale of ['es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko', 'constructor']) {
    assert.equal(guideFor(locale), null);
  }
  assert.deepEqual(GUIDE_ROUTES.map(({ locale, path }) => localizedHref(locale, path)).sort(), [
    '/invoice-collection/xero', '/nb/invoice-collection/fiken',
  ]);
  const read = path => readFileSync(new URL('../../../' + path, import.meta.url), 'utf8');
  assert.match(read('proxy.ts'), /\.\.\.GUIDE_ROUTES\.map/);
  const sitemap = read('app/sitemap.ts');
  assert.match(sitemap, /GUIDE_ROUTES\.map[^;]*url: localePath\(locale, path\)[^;]*languageAlternatesFor\(path, \[locale\]\)/);
  assert.match(sitemap, /withLocaleVariants\(\[[^\]]*\.\.\.invoiceGuideEntries/);
});
