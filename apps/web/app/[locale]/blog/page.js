import '../../../styles/air/editorial.css';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { metaAlternates, localePath, OG_LOCALE, APP_URL } from '@/i18n/seo';
import { getPostsFor, getAuthor, getLocalizedPost } from '@/lib/blog/posts';
import { tagLabelMap } from '@/lib/blog/tag-labels.mjs';
import { readingTime } from '@/lib/blog/markdown';
import { blogPostCanonicalLocale } from '@/lib/blog/seo.mjs';
import BlogIndexClient from '../../../components/marketing/BlogIndexClient';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  const t = await getTranslations({ locale, namespace: 'blog' });
  const title = t('meta.title');
  const description = t('meta.description');
  return {
    title: pageTitle(title),
    description,
    // The index chrome is localized in every locale, so all locales are
    // legitimate alternates here (unlike individual posts).
    alternates: metaAlternates(locale, '/blog'),
    openGraph: {
      type: 'website',
      url: localePath(locale, '/blog'),
      title: `${title} · MCPEmails`,
      description,
      locale: OG_LOCALE[locale],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} · MCPEmails`,
      description,
    },
  };
}

export default async function BlogIndexPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'blog' });

  // Serialise the minimal data the client list needs, each field resolved for
  // the active locale (falling back to English when not translated). Posts
  // written for another language only are not in the list.
  const posts = getPostsFor(locale).map((raw) => {
    const p = getLocalizedPost(raw.slug, locale);
    const author = getAuthor(p, locale);
    return {
      slug: p.slug,
      title: p.title,
      description: p.description,
      cover: p.cover,
      coverAlt: p.coverAlt,
      tags: p.tags,
      featured: Boolean(p.featured),
      publishedAt: p.publishedAt,
      readingMinutes: readingTime(p.content),
      author: { name: author.name, role: author.role, avatar: author.avatar },
      canonicalLocale: blogPostCanonicalLocale(p, locale),
    };
  });
  // Tags stay English keys (the filter matches on them); the chips show these.
  const tagLabels = tagLabelMap(posts.flatMap((p) => p.tags), locale);

  // Blog + ItemList structured data for rich results / AI discovery.
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: t('blogName'),
    description: t('meta.description'),
    url: localePath(locale, '/blog'),
    inLanguage: locale,
    publisher: {
      '@type': 'Organization',
      name: 'MCPEmails',
      url: APP_URL,
      logo: { '@type': 'ImageObject', url: `${APP_URL}/logo-mark.svg` },
    },
    blogPost: posts.map((p) => ({
      '@type': 'BlogPosting',
      headline: p.title,
      description: p.description,
      datePublished: p.publishedAt,
      url: localePath(p.canonicalLocale, `/blog/${p.slug}`),
      inLanguage: p.canonicalLocale,
      author: { '@type': 'Person', name: p.author.name },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <BlogIndexClient posts={posts} tagLabels={tagLabels} />
    </>
  );
}
