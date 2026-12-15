import '../../../../styles/air/editorial.css';
import { notFound, permanentRedirect } from 'next/navigation';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { localePath, OG_LOCALE, APP_URL } from '@/i18n/seo';
import { routing } from '@/i18n/routing';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { getAllPosts, getPost, getPostLocales, getLocalizedPost, getAuthor } from '@/lib/blog/posts';
import { renderMarkdown, readingTime } from '@/lib/blog/markdown';
import { localizeHref } from '@/lib/blog/links.mjs';
import { tagLabelMap } from '@/lib/blog/tag-labels.mjs';
import { relatedPostSlugs } from '@/lib/blog/related.mjs';
import { withReadingLangEscaped } from '@/i18n/reading-lang.mjs';
import BlogPostClient from '../../../../components/marketing/BlogPostClient';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';

const SNIPPET_TEST_FROZEN = new Set(['connect-claude-to-email', 'connect-chatgpt-to-email']);

/**
 * Pre-render each post in the locales it is translated into. Any other locale
 * 308s to the English post (see the page below), so it is not a page to build.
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
 * hreflang + canonical for a post. We only advertise the locales the post is
 * actually translated into; every other locale 308s to the English post, so
 * search engines never index a fake-localized duplicate.
 */
function buildAlternates(post, locale, path) {
  const languages = {};
  for (const l of post.locales) languages[languageTag(l)] = localePath(l, path);
  languages['x-default'] = localePath('en', path);
  const canonicalLocale = post.translated ? locale : 'en';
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
      modifiedTime: post.updatedAt,
      authors: [author.name],
      tags: post.tags,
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
  if (!post.translated) permanentRedirect(`/blog/${slug}`);

  const t = await getTranslations({ locale, namespace: 'blog' });
  const author = getAuthor(post, locale);
  const { html, headings } = renderMarkdown(post.content, {
    // Locale prefix where the target exists in this locale, and ?lang= on
    // signup and login links so the form opens in the language being read.
    hrefFor: (href) => withReadingLangEscaped(localizeHref(href, locale, { postLocales }), locale),
  });
  const readingMinutes = readingTime(post.content);
  const path = `/blog/${slug}`;
  const { canonical, canonicalLocale } = buildAlternates(post, locale, path);
  const pageUrl = localePath(locale, path);

  // Article (BlogPosting) + breadcrumb structured data for rich results.
  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    image: [`${APP_URL}${post.cover}`],
    inLanguage: canonicalLocale,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    url: canonical,
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    keywords: post.tags.join(', '),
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
    readingMinutes,
    html,
    headings,
    author,
    // The locales this post is really translated into, for the language switcher.
    locales: post.locales,
    // "Related guides" (src/lib/blog/related.mjs). `href` is localized only
    // where the post is translated; otherwise the English URL, never a 308.
    related: relatedPostSlugs(post, getAllPosts()).map((relatedSlug) => {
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
      <BlogPostClient post={postData} />
    </>
  );
}
