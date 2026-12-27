// ---------------------------------------------------------------------------
// The language a visitor prefers: their own choice, else their browser's.
//
// Run with: npm run test:error-pages
//
// `localStorage` and `navigator` are replaced per test. Both can be missing or
// refuse (server render, blocked storage), and neither may break a page: this
// is read by the pages shown when something else already broke.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCALE_STORAGE_KEY, browserLocale, localeFromPath, storedLocale } from './visitor-locale.mjs';

function withGlobal(t, name, value) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else delete globalThis[name];
  });
}

const storageWith = (value) => ({ getItem: (key) => (key === LOCALE_STORAGE_KEY ? value : null) });

test('the stored choice counts only when it is one of our languages', (t) => {
  assert.equal(LOCALE_STORAGE_KEY, 'mcpe-locale', 'the key customers already have in their browser');
  withGlobal(t, 'localStorage', storageWith('zh'));
  assert.equal(storedLocale(), 'zh');
  for (const value of [null, '', 'sv', 'zh-Hans; DROP', '__proto__']) {
    globalThis.localStorage = storageWith(value);
    assert.equal(storedLocale(), null, String(value));
  }
});

test('storage that is blocked or missing is no choice, never an error', (t) => {
  withGlobal(t, 'localStorage', { getItem() { throw new Error('denied'); } });
  assert.equal(storedLocale(), null);
  globalThis.localStorage = undefined;
  assert.equal(storedLocale(), null);
});

test('the browser language is the first one we have', (t) => {
  withGlobal(t, 'navigator', { languages: ['sv-SE', 'zh-CN', 'en'], language: 'sv-SE' });
  assert.equal(browserLocale(), 'zh');
  globalThis.navigator = { languages: [], language: 'nn-NO' };
  assert.equal(browserLocale(), 'nb', 'an older browser with only navigator.language');
  globalThis.navigator = { languages: ['sv-SE'], language: 'sv-SE' };
  assert.equal(browserLocale(), null, 'the caller decides what "none" means');
  globalThis.navigator = undefined;
  assert.equal(browserLocale(), null);
});

test('the language of a path is its first segment, compared whole', () => {
  assert.equal(localeFromPath('/zh/pricing'), 'zh');
  assert.equal(localeFromPath('/zh'), 'zh');
  assert.equal(localeFromPath('/nb/'), 'nb');
  for (const path of ['/', '/pricing', '/zhou/x', '/dashboard/zh', '', null, undefined]) {
    assert.equal(localeFromPath(path), null, String(path));
  }
});
