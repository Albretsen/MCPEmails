import '../../../../styles/air/editorial.css';
import { notFound, permanentRedirect } from 'next/navigation';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { localePath, OG_LOCALE, APP_URL } from '@/i18n/seo';
import { routing } from '@/i18n/routing';
import { getAllPosts, getPost, getPostLocales, getLocalizedPost, getAuthor, getRelatedCandidates } from '@/lib/blog/posts';
import { renderMarkdown, readingTime } from '@/lib/blog/markdown';
import { isMissingGuide, localizeHref } from '@/lib/blog/links.mjs';
import { blogFallbackLocale, blogPostCanonicalLocale, blogPostLanguageAlternates } from '@/lib/blog/seo.mjs';
import { tagLabel, tagLabelMap } from '@/lib/blog/tag-labels.mjs';
import { relatedPostSlugs } from '@/lib/blog/related.mjs';
import { withReadingLangEscaped } from '@/i18n/reading-lang.mjs';
import { pageDates } from '@/lib/seo/page-dates.mjs';
import BlogPostClient from '../../../../components/marketing/BlogPostClient';
import { BaiduDates } from '../../../../components/marketing/PageDates';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';

const SNIPPET_TEST_FROZEN = new Set(['connect-claude-to-email', 'connect-chatgpt-to-email']);

/**
 * Pre-render each post in the locales it is translated into. Any other locale
 * 308s to the English post, or for a post with no English version to the
 * language it is written in (see the page below), so it is not a page to build.
 */
export function generateStaticParams() {
  return routing.locales.flatMap((locale) =>
    getAllPosts()
      .filter((p) => getPostLocales(p).includes(locale))
      .map((p) => ({ locale, slug: p.slug })),
  );
}

/** Locales a post slug is translated into, for localizeHref. */
function postLocales(slug) {
  const post = getPost(slug);
  return post ? getPostLocales(post) : [];
}

/**
 * The dates a post shows and carries in Chinese, where a text may have been
 * rewritten after the post itself; null in every other language.
 */
function postDates(post, locale) {
  return pageDates(locale, `/blog/${post.slug}`, post.updatedAt.slice(0, 10), post.publishedAt.slice(0, 10));
}

/** When the text in this language last changed, as the timestamp the metadata uses. */
function modifiedAt(post, locale) {
  const dates = postDates(post, locale);
  return dates ? `${dates.updated}T00:00:00.000Z` : post.updatedAt;
}

/**
 * hreflang + canonical for a post. We only advertise the locales the post is
 * actually translated into; every other locale 308s to the English post (or to
 * the language the post is written in, when it has no English version), so
 * search engines never index a fake-localized duplicate.
 */
function buildAlternates(post, locale, path) {
  const languages = blogPostLanguageAlternates(post.locales, path, localePath);
  const canonicalLocale = blogPostCanonicalLocale(post, locale);
  return { canonical: localePath(canonicalLocale, path), languages, canonicalLocale };
}

export async function generateMetadata({ params }) {
  const { locale, slug } = await params;
  requireLocale(locale);
  const post = getLocalizedPost(slug, locale);
  if (!post) return {};
  const author = getAuthor(post, locale);
  const path = `/blog/${slug}`;
  const { canonical, languages, canonicalLocale } = buildAlternates(post, locale, path);
  return {
    // The two guide posts in the snippet CTR test keep their rendered title
    // (suffix included) until the wave 2 read-out window closes on 2026-11-27.
    title: SNIPPET_TEST_FROZEN.has(slug) ? post.title : pageTitle(post.title),
    description: post.description,
    authors: [{ name: author.name }],
    // Posts flagged `noindex` (e.g. previews of not-yet-shipped features) stay
    // reachable but are kept out of search indexes; links are still followed.
    ...(post.noindex ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical, languages },
    openGraph: {
      type: 'article',
      url: canonical,
      title: `${post.title} · MCPEmails`,
      description: post.description,
      locale: OG_LOCALE[canonicalLocale],
      publishedTime: post.publishedAt,
      modifiedTime: modifiedAt(post, locale),
      authors: [author.name],
      tags: post.tags.map((tag) => tagLabel(tag, locale)),
      images: [{ url: post.cover, width: 1200, height: 630, alt: post.coverAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${post.title} · MCPEmails`,
      description: post.description,
      images: [post.cover],
    },
  };
}

export default async function BlogPostPage({ params }) {
  const { locale, slug } = await params;
  requireLocale(locale);
  setRequestLocale(locale);

  const post = getLocalizedPost(slug, locale);
  if (!post) notFound();
  // A locale the post has no translation in used to serve the English body
  // under lang="es" (or nb, fr, zh), canonicalised to the English URL. Google
  // filed all of them under "Alternate page with proper canonical tag", and the
  // reader got English anyway. Send both to the English post instead. This is
  // generic on purpose: a new post with no zh translation redirects the same way.
  // A post with no English version (src/lib/blog/locale-only-posts.mjs) sends
  // every other language to the one it is written in.
  if (!post.translated) {
    const source = blogFallbackLocale(post.locales);
    permanentRedirect(`${source === 'en' ? '' : `/${source}`}/blog/${slug}`);
  }

  const t = await getTranslations({ locale, namespace: 'blog' });
  const author = getAuthor(post, locale);
  const { html, headings } = renderMarkdown(post.content, {
    headingAliases: post.headingAliases,
    // Locale prefix where the target exists in this locale, and ?lang= on
    // signup and login links so the form opens in the language being read. A
    // guide that is not published yet is plain text until it is.
    hrefFor: (href) => (isMissingGuide(href) ? null : withReadingLangEscaped(localizeHref(href, locale, { postLocales }), locale)),
  });
  const readingMinutes = readingTime(post.content);
  const path = `/blog/${slug}`;
  const { canonical, canonicalLocale } = buildAlternates(post, locale, path);
  const pageUrl = localePath(locale, path);
  const dates = postDates(post, locale);

  // Article (BlogPosting) + breadcrumb structured data for rich results.
  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    image: [`${APP_URL}${post.cover}`],
    inLanguage: canonicalLocale,
    datePublished: post.publishedAt,
    dateModified: modifiedAt(post, locale),
    url: canonical,
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    keywords: post.tags.map((tag) => tagLabel(tag, locale)).join(', '),
    wordCount: post.content.split(/\s+/).filter(Boolean).length,
    author: {
      '@type': 'Person',
      name: author.name,
      description: author.bio,
      url: author.url,
    },
    publisher: {
      '@type': 'Organization',
      name: 'MCPEmails',
      url: APP_URL,
      logo: { '@type': 'ImageObject', url: `${APP_URL}/logo-mark.svg` },
    },
  };

  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t('post.home'), item: localePath(locale, '/') },
      { '@type': 'ListItem', position: 2, name: t('post.blog'), item: localePath(locale, '/blog') },
      { '@type': 'ListItem', position: 3, name: post.title, item: pageUrl },
    ],
  };

  const postData = {
    slug: post.slug,
    title: post.title,
    description: post.description,
    cover: post.cover,
    coverAlt: post.coverAlt,
    tags: post.tags,
    tagLabels: tagLabelMap(post.tags, locale),
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
    dates,
    readingMinutes,
    html,
    headings,
    author,
    // The locales this post is really translated into, for the language switcher.
    locales: post.locales,
    // "Related guides" (src/lib/blog/related.mjs). `href` is localized only
    // where the post is translated; otherwise the English URL, never a 308.
    related: relatedPostSlugs(post, getRelatedCandidates(locale)).map((relatedSlug) => {
      const r = getLocalizedPost(relatedSlug, locale);
      const href = r.translated && locale !== 'en' ? `/${locale}/blog/${relatedSlug}` : `/blog/${relatedSlug}`;
      return { slug: relatedSlug, title: r.title, href };
    }),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
      />
      <BaiduDates url={canonical} title={post.title} description={post.description} dates={dates} />
      <BlogPostClient post={postData} />
    </>
  );
}
