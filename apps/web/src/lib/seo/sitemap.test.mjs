// The two sitemaps and robots.txt, built by the real routes.
//
// Run: npm run test:sitemap (from apps/web).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import sitemap from '../../../app/sitemap.ts';
import robots from '../../../app/robots.ts';
import { GET, dynamic, revalidate } from '../../../app/sitemap-zh.xml/route.ts';
import { getAllPosts } from '../blog/posts';
import { LOCALE_ONLY_POSTS } from '../blog/locale-only-posts.mjs';
import { CLIENTS, clientsForLocale } from '../clients/clients.mjs';
import { releasedProviders } from '../connect/release.mjs';
import { entriesUnder, plainSitemapXml } from './chinese-sitemap.mjs';
import { DOCS_UPDATED, clientUpdatedOn, pageDates, providerUpdatedOn } from './page-dates.mjs';

const SITE = 'https://mcpemails.com';
const entries = sitemap();
const byUrl = new Map(entries.map((entry) => [entry.url, entry]));
const lastmod = (url) => {
  assert.ok(byUrl.has(url), `${url} is not in the sitemap`);
  return byUrl.get(url).lastModified.toISOString().slice(0, 10);
};

test('no address is listed twice', () => {
  assert.equal(byUrl.size, entries.length);
});

test('a post written for Chinese readers only is listed once, under /zh, and nowhere else', () => {
  for (const { slug } of LOCALE_ONLY_POSTS) {
    const url = `${SITE}/zh/blog/${slug}`;
    assert.deepEqual(byUrl.get(url)?.alternates?.languages, { zh: url, 'x-default': url }, slug);
    const listed = entries.filter((entry) => entry.url.endsWith(`/blog/${slug}`)).map((entry) => entry.url);
    assert.deepEqual(listed, [url], slug);
  }
});

test('a Chinese-only post moves the date of the Chinese blog index, not of the others', () => {
  const day = (date) => new Date(date).toISOString().slice(0, 10);
  const newest = getAllPosts()
    .filter((post) => !post.noindex && !post.onlyLocales)
    .map((post) => day(post.updatedAt ?? post.publishedAt))
    .sort()
    .pop();
  assert.equal(lastmod(`${SITE}/blog`), newest);
  assert.equal(lastmod(`${SITE}/ja/blog`), newest);
  assert.ok(lastmod(`${SITE}/zh/blog`) >= '2026-12-27');
});

test('the date a Chinese page prints is the date the sitemap gives it', () => {
  const pages = [
    ...releasedProviders().filter((p) => p.locales.includes('zh')).map((p) => [`/connect/${p.slug}`, providerUpdatedOn(p)]),
    ...Object.entries(DOCS_UPDATED),
    ...clientsForLocale('zh').map((c) => [`/docs/${c.slug}`, clientUpdatedOn(c.slug)]),
  ];
  assert.ok(pages.length > 100);
  for (const [path, shared] of pages) {
    assert.equal(lastmod(`${SITE}/zh${path}`), pageDates('zh', path, shared).updated, path);
  }
});

test('the other languages keep the date the page changed in all of them', () => {
  for (const p of releasedProviders()) {
    for (const locale of p.locales.filter((l) => l !== 'zh')) {
      const url = `${SITE}${locale === 'en' ? '' : `/${locale}`}/connect/${p.slug}`;
      assert.equal(lastmod(url), providerUpdatedOn(p), url);
    }
  }
  for (const [path, shared] of Object.entries(DOCS_UPDATED)) assert.equal(lastmod(`${SITE}${path}`), shared, path);
  for (const c of CLIENTS) assert.equal(lastmod(`${SITE}/docs/${c.slug}`), clientUpdatedOn(c.slug), c.slug);
});

test('/sitemap-zh.xml holds exactly the Chinese addresses, without a namespace', async () => {
  assert.equal(dynamic, 'force-static');
  assert.equal(revalidate, 3600);
  const response = GET();
  assert.match(response.headers.get('content-type'), /^application\/xml/);
  const xml = await response.text();
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset>\n'));
  assert.ok(xml.trimEnd().endsWith('</urlset>'));
  assert.doesNotMatch(xml, /xmlns|xhtml|hreflang|changefreq|priority/);

  const rows = [...xml.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>(\d{4}-\d\d-\d\d)<\/lastmod><\/url>/g)];
  assert.equal(rows.length, xml.split('<url>').length - 1, 'every entry has an address and a date');
  const chinese = entries.filter(({ url }) => url === `${SITE}/zh` || url.startsWith(`${SITE}/zh/`));
  assert.deepEqual(rows.map((row) => row[1]), chinese.map(({ url }) => url));
  for (const [, url, date] of rows) assert.equal(date, lastmod(url), url);
  // Toutiao's limits per file: 50,000 addresses and 10 MB.
  assert.ok(rows.length > 150 && rows.length < 50_000, String(rows.length));
  assert.ok(Buffer.byteLength(xml) < 10_000_000);
});

test('the plain sitemap escapes addresses and tells /zh from /zhx', () => {
  const list = [
    { url: `${SITE}/zh`, lastModified: new Date('2026-12-27T00:00:00Z') },
    { url: `${SITE}/zh/a?b=1&c=2` },
    { url: `${SITE}/zhx` },
    { url: SITE },
  ];
  const own = entriesUnder(list, `${SITE}/zh`);
  assert.deepEqual(own.map((e) => e.url), [`${SITE}/zh`, `${SITE}/zh/a?b=1&c=2`]);
  assert.equal(
    plainSitemapXml(own),
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset>\n'
      + `<url><loc>${SITE}/zh</loc><lastmod>2026-12-27</lastmod></url>\n`
      + `<url><loc>${SITE}/zh/a?b=1&amp;c=2</loc></url>\n</urlset>\n`,
  );
});

test('robots.txt names both sitemaps, and none on staging', () => {
  assert.deepEqual(robots().sitemap, [`${SITE}/sitemap.xml`, `${SITE}/sitemap-zh.xml`]);
  const before = process.env.APP_ENV;
  process.env.APP_ENV = 'staging';
  try {
    assert.equal(robots().sitemap, undefined);
  } finally {
    if (before === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = before;
  }
});

test('the proxy leaves both sitemaps alone', () => {
  const source = readFileSync(new URL('../../../proxy.ts', import.meta.url), 'utf8');
  const literal = /^\s*('\/\(\(\?!_next\/static.*'),$/m.exec(source)?.[1];
  assert.ok(literal, 'the matcher moved');
  const matcher = new RegExp(`^${JSON.parse(literal.replace(/^'|'$/g, '"'))}$`);
  for (const path of ['/sitemap.xml', '/sitemap-zh.xml']) assert.equal(matcher.test(path), false, path);
  for (const path of ['/zh', '/sitemap-fr.xml', '/zh/sitemap-zh.xmlx']) assert.equal(matcher.test(path), true, path);
});

test('every Chinese page llms.txt names is in the sitemap', () => {
  const text = readFileSync(new URL('../../../public/llms.txt', import.meta.url), 'utf8');
  const named = [...text.matchAll(/\((https:\/\/mcpemails\.com\/zh[^)]*)\)/g)].map(([, url]) => url);
  assert.ok(named.length > 15, `${named.length} Chinese pages named`);
  assert.deepEqual(named.filter((url) => !byUrl.has(url)), []);
});
