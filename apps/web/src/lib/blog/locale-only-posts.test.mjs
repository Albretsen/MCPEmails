// ---------------------------------------------------------------------------
// Posts written for one language only (locale-only-posts.mjs): a page, a card
// and a sitemap entry there, nothing but a redirect everywhere else.
//
// Run with: npm run test:locale-only-posts
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { LOCALE_ONLY_POSTS, postSourceLocale } from './locale-only-posts.mjs';
import { tagLabelMap } from './tag-labels.mjs';
import { languageTag } from '../../i18n/locale-policy.mjs';
import { readingTime } from './markdown.js';
import { renderRoute } from '../../../scripts/test-pages.mjs';
import { getAllPosts, getLocalizedPost, getPostLocales, getPostsFor, getRelatedCandidates } from './posts.js';

const SLUGS = LOCALE_ONLY_POSTS.map((p) => p.slug);
const OTHERS = ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko'];
const HAN = /\p{Script=Han}/u;

test('the five Chinese posts are registered, dated and complete', () => {
  assert.deepEqual([...SLUGS].sort(), [
    'agent-mailbox-explained', 'can-doubao-kimi-deepseek-send-email', 'email-authorization-code', 'email-skill', 'qq-mail-ai-guide',
  ]);
  const known = new Set(getAllPosts().filter((p) => !p.onlyLocales).flatMap((p) => p.tags));
  for (const post of LOCALE_ONLY_POSTS) {
    assert.deepEqual(post.onlyLocales, ['zh'], post.slug);
    assert.match(post.publishedAt, /^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/, post.slug);
    assert.ok(post.publishedAt <= post.updatedAt, post.slug);
    assert.ok(existsSync(new URL(`../../../public${post.cover}`, import.meta.url)), post.cover);
    for (const tag of post.tags) assert.ok(known.has(tag), `${post.slug}: ${tag}`);
    const zh = getLocalizedPost(post.slug, 'zh');
    for (const field of ['title', 'description', 'coverAlt', 'content']) {
      assert.match(zh[field] ?? '', HAN, `${post.slug} ${field}`);
      assert.doesNotMatch(zh[field], /[—–]|QQ Mail|NetEase|邮箱\s*邮箱(?!授权码)/, `${post.slug} ${field}`);
    }
  }
});

test('a slug has either an English post or a language of its own, never both', () => {
  const posts = getAllPosts();
  assert.equal(new Set(posts.map((p) => p.slug)).size, posts.length);
  // A folder of translations with no English post behind it would render nothing.
  const known = new Set(posts.map((p) => p.slug));
  for (const dir of readdirSync(new URL('./translations/', import.meta.url), { withFileTypes: true })) {
    if (dir.isDirectory()) assert.ok(known.has(dir.name), dir.name);
  }
});

test('the post exists in its own language only', () => {
  for (const post of LOCALE_ONLY_POSTS) {
    assert.equal(postSourceLocale(post), 'zh');
    assert.deepEqual(getPostLocales(post), ['zh'], post.slug);
    for (const locale of OTHERS) {
      const other = getLocalizedPost(post.slug, locale);
      assert.equal(other.translated, false, `${post.slug} ${locale}`);
      assert.match(other.title, HAN, `${post.slug} ${locale}`);
    }
  }
});

test('the Chinese blog lists them first, no other language lists them', () => {
  assert.deepEqual(getPostsFor('zh').slice(0, SLUGS.length).map((p) => p.slug), SLUGS);
  const shared = getAllPosts().filter((p) => !p.onlyLocales).map((p) => p.slug);
  assert.deepEqual(getPostsFor('zh').slice(SLUGS.length).map((p) => p.slug), shared);
  for (const locale of OTHERS) assert.deepEqual(getPostsFor(locale).map((p) => p.slug), shared, locale);
});

test('Related guides on a Chinese post are Chinese, elsewhere they are never one of these', () => {
  for (const p of getRelatedCandidates('zh')) assert.ok(getPostLocales(p).includes('zh'), p.slug);
  assert.ok(getRelatedCandidates('zh').length > SLUGS.length + 5);
  for (const locale of OTHERS) assert.ok(!getRelatedCandidates(locale).some((p) => SLUGS.includes(p.slug)), locale);
});

for (const slug of SLUGS) {
  test(`/zh/blog/${slug} is a page, every other language redirects to it`, async () => {
    const url = `https://mcpemails.com/zh/blog/${slug}`;
    const { document, jsonLd, metadata } = await renderRoute('blog/[slug]', { locale: 'zh', slug });
    const title = getLocalizedPost(slug, 'zh').title;
    assert.equal(document.querySelector('h1').textContent, title);
    assert.equal(metadata.alternates.canonical, url);
    assert.deepEqual(metadata.alternates.languages, { [languageTag('zh')]: url, 'x-default': url });
    const article = jsonLd.flatMap((node) => node['@graph'] ?? node).find((node) => node['@type'] === 'BlogPosting');
    assert.equal(article.headline, title);
    assert.match(article.inLanguage, /^zh/);
    // Another of these posts is linked where it is, not through a redirect.
    const links = [...document.querySelectorAll('a[href*="/blog/"]')].map((a) => a.getAttribute('href'));
    for (const other of SLUGS) assert.ok(!links.includes(`/blog/${other}`), other);
    for (const locale of ['en', 'de', 'ja']) {
      await assert.rejects(renderRoute('blog/[slug]', { locale, slug }), { status: 308, location: `/zh/blog/${slug}` }, locale);
    }
  });
}

test('no Chinese post leaves a gap after a mailbox name', async () => {
  const posts = getAllPosts().filter((p) => getPostLocales(p).includes('zh'));
  assert.ok(posts.length > 20, `${posts.length} posts`);
  for (const { slug } of posts) {
    const zh = getLocalizedPost(slug, 'zh');
    for (const field of ['title', 'description', 'coverAlt', 'content']) {
      assert.equal(zh[field].match(/.{0,6}\p{Script=Han} \p{Script=Han}.{0,6}/u)?.[0], undefined, `${slug} ${field}`);
    }
  }
  // The space next to Latin letters stays, and so does every other language.
  assert.match(getLocalizedPost('qq-mail-ai-guide', 'zh').title, /AI 读取 QQ邮箱/);
  const { default: fr } = await import('./translations/what-is-an-mcp-email-server/fr.js');
  assert.equal(getLocalizedPost('what-is-an-mcp-email-server', 'fr').content, fr.content);
});

test('a rewritten Chinese post says when, to readers, Baidu and Google alike', async () => {
  const slug = 'what-is-an-mcp-email-server';
  const { document, jsonLd, metadata } = await renderRoute('blog/[slug]', { locale: 'zh', slug });
  const [published, updated] = [...document.querySelectorAll('.blog-byline-dates time')].map((el) => el.getAttribute('datetime').slice(0, 10));
  assert.equal(published, getLocalizedPost(slug, 'zh').publishedAt.slice(0, 10));
  assert.ok(updated > published, `${updated} is not after ${published}`);
  assert.match(document.querySelector('.blog-byline-dates').textContent, /更新于 \d{4}年\d{1,2}月\d{1,2}日/);
  const modified = `${updated}T00:00:00.000Z`;
  assert.equal(jsonLd.find((node) => node.dateModified).dateModified, modified);
  assert.equal(metadata.openGraph.modifiedTime, modified);
  const baidu = jsonLd.find((node) => node.pubDate);
  assert.ok(baidu.upDate.startsWith(updated) && baidu.pubDate.startsWith(published), JSON.stringify(baidu));

  const en = await renderRoute('blog/[slug]', { locale: 'en', slug });
  assert.equal(en.document.querySelectorAll('.blog-byline-dates time').length, 1);
  assert.ok(en.jsonLd.every((node) => !node.pubDate));
  assert.equal(en.jsonLd.find((node) => node.dateModified).dateModified, getLocalizedPost(slug, 'en').updatedAt);
});

test('reading time counts characters where words are not separated', () => {
  const english = 'word '.repeat(1000);
  assert.equal(readingTime(english), 5);
  assert.equal(readingTime('字'.repeat(2000)), 5);
  assert.equal(readingTime('かな漢字'.repeat(500)), 5);
  assert.equal(readingTime(`${'字'.repeat(400)}，${'word '.repeat(200)}`), 2);
  assert.equal(readingTime('短'), 1);
  for (const slug of SLUGS) assert.ok(readingTime(getLocalizedPost(slug, 'zh').content) >= 3, slug);
});

test('the blog index shows the cards in Chinese and nowhere else', async () => {
  const zh = await renderRoute('blog', { locale: 'zh' });
  for (const slug of SLUGS) assert.ok(zh.html.includes(`/zh/blog/${slug}`), slug);
  for (const locale of ['en', 'fr', 'ja']) {
    const { html } = await renderRoute('blog', { locale });
    for (const slug of SLUGS) assert.ok(!html.includes(`/blog/${slug}`), `${locale} ${slug}`);
  }
});

test('tags have Chinese labels', () => {
  const labels = tagLabelMap([...new Set(LOCALE_ONLY_POSTS.flatMap((p) => p.tags))], 'zh');
  assert.ok(Object.values(labels).some((label) => HAN.test(label)), JSON.stringify(labels));
});
