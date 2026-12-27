import '../../../../styles/air/commercial.css';
import { notFound, permanentRedirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { metaAlternatesFor, localePath, OG_LOCALE, OG_IMAGE, pageJsonLd } from '@/i18n/seo';
import { VERTICALS, VERTICAL_SLUGS, getVerticalCopy, verticalPath, verticalSourceLocale } from '@/lib/personas/verticals.mjs';
import VerticalView from '../../../../components/marketing/VerticalView';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';

/**
 * /for/<profession>: one use-case page per profession (src/lib/personas/verticals.mjs).
 * The static siblings /for/business and /for/founders win over this segment.
 * Locales listed for each slug have their own copy. Other locales redirect
 * to the English page, or to the language of a page that has no English one,
 * and hreflang advertises only the real ones.
 */
export function generateStaticParams() {
  return VERTICAL_SLUGS.flatMap((vertical) =>
    VERTICALS[vertical].locales.map((locale) => ({ locale, vertical })),
  );
}

export async function generateMetadata({ params }) {
  const { locale, vertical } = await params;
  requireLocale(locale);
  const copy = await getVerticalCopy(vertical, locale);
  if (!copy || !VERTICALS[vertical].locales.includes(locale)) return {};
  const path = verticalPath(vertical);
  const { title, description } = copy.meta;
  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternatesFor(locale, path, VERTICALS[vertical].locales),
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
  if (!VERTICALS[vertical].locales.includes(locale)) {
    const source = verticalSourceLocale(vertical);
    permanentRedirect(`${source === 'en' ? '' : `/${source}`}${verticalPath(vertical)}`);
  }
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
      <VerticalView copy={copy} locale={locale} locales={VERTICALS[vertical].locales} />
    </>
  );
}
