// The texts of the 404 and error pages (app/error-copy.mjs).
// Run: npm run test:error-pages
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_PAGE_COPY as COPY, errorPageCopy } from './error-copy.mjs';
import { APP_LOCALES } from '../src/i18n/reading-lang.mjs';

test('every language has exactly the English texts, none empty', () => {
  assert.deepEqual(Object.keys(COPY).sort(), [...APP_LOCALES].sort());
  const keys = Object.keys(COPY.en);
  for (const locale of APP_LOCALES) {
    assert.deepEqual(Object.keys(COPY[locale]), keys, locale);
    for (const key of keys) assert.ok(COPY[locale][key].trim().length > 0, `${locale}.${key}`);
    if (locale !== 'en') assert.notEqual(COPY[locale].notFoundTitle, COPY.en.notFoundTitle, `${locale} is translated`);
  }
});

test('no em dashes, angle brackets or curly quotes; the support address appears once where it belongs', () => {
  for (const [locale, copy] of Object.entries(COPY)) {
    for (const [key, value] of Object.entries(copy)) {
      const where = `${locale}.${key}`;
      assert.doesNotMatch(value, /[—<>‘’“”]/, where);
      assert.deepEqual(value.match(/\{[^}]*\}/g), COPY.en[key].match(/\{[^}]*\}/g), where);
    }
    assert.equal(copy.errorBody.split('{email}').length, 2, locale);
    assert.equal(copy.criticalBody.split('{email}').length, 2, locale);
  }
});

test('a language we do not have reads English', () => {
  assert.equal(errorPageCopy('sv'), COPY.en);
  assert.equal(errorPageCopy(undefined), COPY.en);
});
