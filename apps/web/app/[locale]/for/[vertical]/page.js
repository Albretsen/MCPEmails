import '../../../../styles/air/commercial.css';
import { notFound, permanentRedirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { metaAlternatesFor, localePath, OG_LOCALE, OG_IMAGE, pageJsonLd } from '@/i18n/seo';
import { VERTICAL_LOCALES, VERTICAL_SLUGS, getVerticalCopy, verticalPath } from '@/lib/personas/verticals.mjs';
import VerticalView from '../../../../components/marketing/VerticalView';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';

/**
 * /for/<profession>: one use-case page per profession (src/lib/personas/verticals.mjs).
 * The static siblings /for/business and /for/founders win over this segment.
 * Locales in VERTICAL_LOCALES have their own copy; any other locale redirects
 * to the English page, and hreflang advertises only the real ones.
 */
export function generateStaticParams() {
  return VERTICAL_LOCALES.flatMap((locale) => VERTICAL_SLUGS.map((vertical) => ({ locale, vertical })));
}

export async function generateMetadata({ params }) {
  const { locale, vertical } = await params;
  requireLocale(locale);
  const copy = await getVerticalCopy(vertical, locale);
  if (!copy || !VERTICAL_LOCALES.includes(locale)) return {};
  const path = verticalPath(vertical);
  const { title, description } = copy.meta;
  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternatesFor(locale, path, VERTICAL_LOCALES),
    openGraph: {
      type: 'website',
      url: localePath(locale, path),
      title: `${title} · MCPEmails`,
      description,
      locale: OG_LOCALE[locale],
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} · MCPEmails`,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

export default async function VerticalPage({ params }) {
  const { locale, vertical } = await params;
  requireLocale(locale);
  const copy = await getVerticalCopy(vertical, locale);
  if (!copy) notFound();
  if (!VERTICAL_LOCALES.includes(locale)) permanentRedirect(verticalPath(vertical));
  setRequestLocale(locale);

  const path = verticalPath(vertical);
  const base = pageJsonLd(locale, { path, title: copy.meta.title, description: copy.meta.description });
  const faqNode = {
    '@type': 'FAQPage',
    '@id': `${localePath(locale, path)}#faq`,
    mainEntity: copy.faq.items.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
  const jsonLd = { ...base, '@graph': [...(base['@graph'] ?? []), faqNode] };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <VerticalView copy={copy} locale={locale} />
    </>
  );
}
