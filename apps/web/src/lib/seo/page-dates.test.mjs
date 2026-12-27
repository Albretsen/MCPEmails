// The dates of a page, and the form Baidu reads them in.
//
// Run: npm run test:page-dates (from apps/web).
import assert from 'node:assert/strict';
import test from 'node:test';
import { clientsForLocale, CLIENTS } from '../clients/clients.mjs';
import { getProvider, PROVIDERS } from '../connect/providers.mjs';
import { releasedProviders } from '../connect/release.mjs';
import { BAIDU_CONTEXT, baiduDatesJsonLd, chinaTime } from './baidu.mjs';
import { DOCS_UPDATED, clientUpdatedOn, pageDates, providerUpdatedOn, publishedOn, updatedOn } from './page-dates.mjs';

const DAY = /^20\d\d-\d\d-\d\d$/;

test('every Chinese mailbox and docs page has a publish date of its own', () => {
  for (const provider of releasedProviders().filter((p) => p.locales.includes('zh'))) {
    assert.match(publishedOn('zh', `/connect/${provider.slug}`) ?? 'none', DAY, provider.slug);
  }
  for (const path of Object.keys(DOCS_UPDATED)) assert.match(publishedOn('zh', path) ?? 'none', DAY, path);
  // A new Chinese setup guide needs its day in LOCALE_PUBLISHED: without one the
  // page would call its last change the day it was published.
  for (const client of clientsForLocale('zh')) {
    assert.match(publishedOn('zh', `/docs/${client.slug}`) ?? 'none', DAY, client.slug);
  }
});

test('no page was changed before it was published', () => {
  const pages = [
    ...PROVIDERS.map((p) => [`/connect/${p.slug}`, providerUpdatedOn(p)]),
    ...Object.entries(DOCS_UPDATED),
    ...CLIENTS.map((c) => [`/docs/${c.slug}`, clientUpdatedOn(c.slug)]),
  ];
  for (const [path, shared] of pages) {
    const { published, updated } = pageDates('zh', path, shared);
    assert.match(published, DAY, path);
    assert.match(updated, DAY, path);
    assert.ok(published <= updated, `${path}: ${published} is after ${updated}`);
    assert.ok(updated >= shared, path);
  }
});

test('only Chinese pages carry their own dates', () => {
  const qq = providerUpdatedOn(getProvider('qq'));
  assert.deepEqual(pageDates('zh', '/connect/qq', qq), { published: '2026-09-22', updated: '2026-12-27' });
  for (const locale of ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko']) {
    assert.equal(pageDates(locale, '/connect/qq', qq), null, locale);
    assert.equal(updatedOn(locale, '/connect/qq', qq), qq, locale);
    assert.equal(updatedOn(locale, '/docs', DOCS_UPDATED['/docs']), DOCS_UPDATED['/docs'], locale);
  }
});

test('a page published after its text was written dates from its release', () => {
  // Written in September with the rest, released with a later wave.
  assert.equal(publishedOn('zh', '/connect/startmail'), '2026-11-11');
  assert.equal(publishedOn('zh', '/connect/gmail'), '2026-08-31');
  assert.equal(publishedOn('zh', '/connect/no-such-mailbox'), null);
});

test('a page nothing has a publish date for counts its last change as both', () => {
  assert.deepEqual(pageDates('zh', '/docs/no-such-page', '2026-12-22'), { published: '2026-12-22', updated: '2026-12-22' });
  assert.deepEqual(
    pageDates('zh', '/blog/what-is-an-mcp-email-server', '2026-08-01', '2026-05-30'),
    { published: '2026-05-30', updated: '2026-12-27' },
  );
});

test('Baidu gets its own block: its context, both times in China time, no zone', () => {
  assert.equal(chinaTime('2026-12-27'), '2026-12-27T08:00:00');
  assert.equal(chinaTime('2026-12-26T20:15:30.000Z'), '2026-12-27T04:15:30');
  const block = baiduDatesJsonLd({
    url: 'https://mcpemails.com/zh/connect/qq',
    title: '标题',
    description: '说明',
    dates: { published: '2026-09-22', updated: '2026-12-27' },
  });
  assert.deepEqual(block, {
    '@context': BAIDU_CONTEXT,
    '@id': 'https://mcpemails.com/zh/connect/qq',
    title: '标题',
    description: '说明',
    pubDate: '2026-09-22T08:00:00',
    upDate: '2026-12-27T08:00:00',
  });
  assert.equal(BAIDU_CONTEXT, 'https://ziyuan.baidu.com/contexts/cambrian.jsonld');
});
