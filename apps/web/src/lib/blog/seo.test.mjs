import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blogFallbackLocale,
  blogPostCanonicalLocale,
  blogPostLanguageAlternates,
} from './seo.mjs';

const url = (locale, path) => `https://example.test${locale === 'en' ? '' : `/${locale}`}${path}`;

test('blog hreflang contains only real translations plus x-default', () => {
  assert.deepEqual(
    blogPostLanguageAlternates(['en', 'fr'], '/blog/a-post', url),
    {
      en: 'https://example.test/blog/a-post',
      fr: 'https://example.test/fr/blog/a-post',
      'x-default': 'https://example.test/blog/a-post',
    },
  );
});

test('fallback content canonicalizes structured data to English', () => {
  assert.equal(blogPostCanonicalLocale({ translated: false }, 'fr'), 'en');
  assert.equal(blogPostCanonicalLocale({ translated: true }, 'fr'), 'fr');
});

test('a post with no English version points x-default at the language it is written in', () => {
  assert.deepEqual(blogPostLanguageAlternates(['zh'], '/blog/a-post', url), {
    zh: 'https://example.test/zh/blog/a-post',
    'x-default': 'https://example.test/zh/blog/a-post',
  });
});

test('a post with no English version falls back to the language it is written in', () => {
  assert.equal(blogFallbackLocale(['en', 'fr']), 'en');
  assert.equal(blogFallbackLocale(['fr', 'en']), 'en');
  assert.equal(blogFallbackLocale(['zh']), 'zh');
  assert.equal(blogFallbackLocale(undefined), 'en');
  assert.equal(blogPostCanonicalLocale({ translated: false, locales: ['zh'] }, 'en'), 'zh');
  assert.equal(blogPostCanonicalLocale({ translated: true, locales: ['zh'] }, 'zh'), 'zh');
});
