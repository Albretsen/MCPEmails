// ---------------------------------------------------------------------------
// The language of the first paint on the sign-in screens.
//
// Run with: npm run test:reading-lang
//
// The server reads Accept-Language and the browser reads navigator.languages.
// If the two ever picked different languages for one person, the page would
// change language under them, so both go through one table and this checks it.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { localeFromAcceptLanguage, localeFromLanguageTags } from './language-tags.mjs';
import { APP_LOCALES } from './reading-lang.mjs';

test('every language the app speaks is reached by its own tag, and by nothing outside the list', () => {
  for (const locale of APP_LOCALES) {
    assert.equal(localeFromLanguageTags([locale]), locale);
    assert.equal(localeFromLanguageTags([`${locale.toUpperCase()}-XX`]), locale);
  }
  for (const tag of ['no', 'nn', 'nb-NO', 'no-NO', 'zh-CN', 'zh-Hans-CN', 'zh-TW', 'zh-Hant-HK', 'pt-BR']) {
    assert.ok(APP_LOCALES.includes(localeFromLanguageTags([tag])), tag);
  }
});

test('a whole subtag is compared, never a prefix of another language', () => {
  assert.equal(localeFromLanguageTags(['est']), null);
  assert.equal(localeFromLanguageTags(['deu']), null);
  assert.equal(localeFromLanguageTags(['sv-SE', 'fi']), null);
});

test('the first tag we have a language for wins', () => {
  assert.equal(localeFromLanguageTags(['sv-SE', 'zh-CN', 'en']), 'zh');
  assert.equal(localeFromLanguageTags(['', null, undefined, 42, 'ja']), 'ja');
  assert.equal(localeFromLanguageTags([]), null);
  assert.equal(localeFromLanguageTags(null), null);
});

test('Accept-Language headers browsers really send', () => {
  assert.equal(localeFromAcceptLanguage('zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6'), 'zh');
  assert.equal(localeFromAcceptLanguage('zh-CN'), 'zh');
  assert.equal(localeFromAcceptLanguage('zh-TW,zh;q=0.8,en-US;q=0.5,en;q=0.3'), 'zh');
  assert.equal(localeFromAcceptLanguage('en-US,en;q=0.9,zh-CN;q=0.8'), 'en');
  assert.equal(localeFromAcceptLanguage('nb-NO,nb;q=0.9,no;q=0.8,nn;q=0.7,en-US;q=0.6'), 'nb');
  assert.equal(localeFromAcceptLanguage('sv-SE,sv;q=0.9,de;q=0.4'), 'de');
});

test('weight decides, then the order given', () => {
  assert.equal(localeFromAcceptLanguage('en;q=0.3, fr;q=0.9'), 'fr');
  assert.equal(localeFromAcceptLanguage('en ; q=0.5 , ko ; q=0.5'), 'en');
  assert.equal(localeFromAcceptLanguage('fr;q=0, de'), 'de');
});

test('a missing, empty or hostile header is no language, never an error', () => {
  for (const header of [null, undefined, '', '*', ',,,', ';q=1', 'q=1', 'sv', 'zh;q=0', 7, {}]) {
    assert.equal(localeFromAcceptLanguage(header), null, JSON.stringify(header));
  }
  assert.equal(localeFromAcceptLanguage(`${'x-a,'.repeat(200_000)}zh`), null);
});

test('the sign-in screens and the setup flow all render in the request language', () => {
  for (const file of [
    '../../app/signup/layout.js',
    '../../app/(auth)/login/layout.js',
    '../../app/authorize/layout.js',
    '../../app/onboarding/layout.js',
  ]) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(src, /LocaleProvider [^>]*guessLocale=\{await requestLanguage\(\)\}/, file);
  }
  for (const file of ['../../app/signup/page.js', '../../app/(auth)/login/page.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(src, /authPageMetadata\(await searchParams, '(signup|login)', await requestLanguage\(\)\)/, file);
  }
  // The consent screen has no `?lang=`: the address belongs to the app that asks.
  const consent = readFileSync(new URL('../../app/authorize/page.js', import.meta.url), 'utf8');
  assert.match(consent, /authPageMetadata\(undefined, 'authorize', await requestLanguage\(\)\)/);
});
