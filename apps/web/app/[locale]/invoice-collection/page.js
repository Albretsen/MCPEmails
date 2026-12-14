import { guideFor } from './[provider]/guides.mjs';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { requireLocale } from '@/i18n/require-locale';
import { metaAlternatesFor, localePath, OG_LOCALE, OG_IMAGE, pageJsonLd } from '@/i18n/seo';
import { pageTitle } from '@/lib/seo/title.mjs';
import { PATH, LOCALES, UPDATED } from '@/lib/invoices/landing.mjs';
import { copy } from './content.mjs';
import InvoiceCollection from './InvoiceCollection';

export function generateStaticParams() {
  return LOCALES.map(locale => ({ locale }));
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  if (!LOCALES.includes(locale)) return {};
  const { title, description } = copy[locale].meta;
  const social = { title: `${title} · MCPEmails`, description };
  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternatesFor(locale, PATH, LOCALES),
    openGraph: {
      ...social, type: 'website', url: localePath(locale, PATH), locale: OG_LOCALE[locale], images: [OG_IMAGE],
    },
    twitter: { ...social, card: 'summary_large_image', images: [OG_IMAGE.url] },
  };
}

export default async function Page({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  if (!LOCALES.includes(locale)) notFound();
  setRequestLocale(locale);
  const c = copy[locale];
  const guide = guideFor(locale);
  const guideLink = guide && { path: guide.path, title: guide.linkTitle, text: guide.linkText };
  const base = pageJsonLd(locale, { path: PATH, ...c.meta });
  const [page, ...rest] = base['@graph'];
  const jsonLd = {
    ...base,
    '@graph': [
      { ...page, dateModified: UPDATED },
      ...rest,
      {
        '@type': 'FAQPage',
        '@id': `${localePath(locale, PATH)}#faq`,
        mainEntity: c.faq.map(([name, text]) => ({
          '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text },
        })),
      },
    ],
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <InvoiceCollection c={c} locale={locale} guide={guideLink} />
    </>
  );
}
