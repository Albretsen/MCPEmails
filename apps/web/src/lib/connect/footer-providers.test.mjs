import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { FOOTER_PROVIDERS, FOOTER_GUIDES, footerProviders, footerGuides, footerLeadProviders } from './footer-providers.mjs';
import { LOCALE_ONLY_POSTS } from '../blog/locale-only-posts.mjs';
import { providerLocales } from './providers.mjs';
import { releasedProviders } from './release.mjs';

test('every footer provider lists exactly the locales its page exists in', () => {
  for (const p of FOOTER_PROVIDERS) {
    assert.deepEqual([...p.locales].sort(), [...providerLocales(p.slug)].sort(), p.slug);
  }
});

test('every footer provider is released', () => {
  const released = new Set(releasedProviders().map((p) => p.slug));
  for (const p of FOOTER_PROVIDERS) assert.ok(released.has(p.slug), p.slug);
});

test('pt and ja footers leave out Yandex, which has no page there', () => {
  assert.ok(!footerProviders('pt').some((p) => p.slug === 'yandex'));
  assert.ok(!footerProviders('ja').some((p) => p.slug === 'yandex'));
  assert.ok(footerProviders('de').some((p) => p.slug === 'yandex'));
});

test('every footer guide lists exactly the locales it is translated into', () => {
  for (const g of FOOTER_GUIDES) {
    const dir = new URL(`../blog/translations/${g.slug}/`, import.meta.url);
    const translated = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, ''));
    assert.deepEqual([...g.locales].sort(), ['en', ...translated].sort(), g.slug);
  }
});

test('an untranslated footer guide is not marked localized', () => {
  const pt = footerGuides('pt');
  assert.ok(pt.some((g) => !g.localized));
  for (const g of pt) {
    assert.equal(g.localized, FOOTER_GUIDES.find((f) => f.slug === g.slug).locales.includes('pt'), g.slug);
  }
  assert.ok(footerGuides('en').every((g) => g.localized));
});

test('the Chinese footer leads with the Chinese mailboxes and guides, no other footer has them', () => {
  const lead = footerLeadProviders('zh');
  assert.deepEqual(lead.map((p) => p.slug), ['qq', 'netease-163', 'netease-126', 'tencent-exmail', 'aliyun', 'sina']);
  assert.deepEqual(lead.slice(0, 4).map((p) => p.label), ['连接 QQ邮箱', '连接 163邮箱', '连接 126邮箱', '连接腾讯企业邮箱']);
  const released = new Set(releasedProviders().map((p) => p.slug));
  for (const p of lead) assert.ok(released.has(p.slug) && providerLocales(p.slug).includes('zh'), p.slug);
  assert.ok(footerProviders('zh').every((p) => !lead.some((l) => l.slug === p.slug)), 'a mailbox is linked twice');

  const guides = footerGuides('zh');
  const own = guides.filter((g) => g.label);
  assert.ok(own.length > 0 && guides.slice(0, own.length).every((g) => g.label), 'its own guides come first');
  for (const g of own) assert.deepEqual(LOCALE_ONLY_POSTS.find((p) => p.slug === g.slug)?.onlyLocales, ['zh'], g.slug);
  assert.ok(guides.every((g) => g.localized), 'no link to an English post');

  for (const locale of ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko']) {
    assert.deepEqual(footerLeadProviders(locale), [], locale);
    assert.deepEqual(footerGuides(locale).map((g) => g.slug), FOOTER_GUIDES.map((g) => g.slug), locale);
  }
});

test('help links keep a provider page missing in the locale on its English URL', async () => {
  const { helpHref } = await import('../support/help-links.mjs');
  assert.equal(helpHref('pt', '/connect/yandex'), '/connect/yandex');
  assert.equal(helpHref('de', '/connect/yandex'), '/de/connect/yandex');
  assert.equal(helpHref('pt', '/connect/gmail'), '/pt/connect/gmail');
});
