import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { requireLocale } from '@/i18n/require-locale';
import { metaAlternatesFor, localePath, OG_LOCALE, OG_IMAGE, pageJsonLd } from '@/i18n/seo';
import { pageTitle } from '@/lib/seo/title.mjs';
import { PATH } from '@/lib/invoices/landing.mjs';
import { copy } from '../content.mjs';
import InvoiceCollection from '../InvoiceCollection';
import { guideFor } from './guides.mjs';

// The marketing layout reads request headers and cookies for client preferences.
// These two locale/provider pairs must not fall back to on-demand static generation.
export const dynamic = 'force-dynamic';

function getGuide(locale, provider) {
  const guide = guideFor(locale);
  if (!guide || guide.provider !== provider) notFound();
  return guide;
}

export async function generateMetadata({ params }) {
  const { locale, provider } = await params;
  requireLocale(locale);
  const { meta: { title, description }, path } = getGuide(locale, provider);
  const social = { title, description };
  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternatesFor(locale, path, [locale]),
    openGraph: {
      ...social, type: 'article', url: localePath(locale, path), locale: OG_LOCALE[locale], images: [OG_IMAGE],
    },
    twitter: { ...social, card: 'summary_large_image', images: [OG_IMAGE.url] },
  };
}

export default async function Page({ params }) {
  const { locale, provider } = await params;
  requireLocale(locale);
  const c = getGuide(locale, provider);
  setRequestLocale(locale);
  const schema = pageJsonLd(locale, { path: c.path, ...c.meta });
  schema['@graph'][1].itemListElement.splice(1, 1,
    { '@type': 'ListItem', position: 2, name: c.backLabel, item: localePath(locale, PATH) },
    { '@type': 'ListItem', position: 3, name: c.meta.title },
  );
  const { document, status, source } = copy[locale];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />
      <InvoiceCollection locale={locale} c={{ ...c, document, status, source }} />
    </>
  );
}
