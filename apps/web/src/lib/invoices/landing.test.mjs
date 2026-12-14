import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { copy } from '../../../app/[locale]/invoice-collection/content.mjs';
import { LOCALES, PATH } from './landing.mjs';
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
  assert.ok(read('middleware.ts').includes("'" + PATH + "'"));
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
