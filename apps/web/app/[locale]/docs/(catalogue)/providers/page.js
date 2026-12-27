import '../../../../../styles/air/docs.css';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { metaAlternates, localePath, OG_LOCALE, pageJsonLd } from '@/i18n/seo';
import ProvidersClient from '../../../../../components/marketing/ProvidersClient';
import { BaiduDates } from '../../../../../components/marketing/PageDates';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';
import { DOCS_UPDATED, pageDates } from '@/lib/seo/page-dates.mjs';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  const t = await getTranslations({ locale, namespace: 'docs' });
  const title = t.has('providers.meta.title') ? t('providers.meta.title') : 'Provider Support';
  const description = t.has('providers.meta.description')
    ? t('providers.meta.description')
    : 'See which email providers MCPEmails supports and which features are available per provider: Gmail, Outlook, Fastmail, iCloud, Yahoo, Zoho, Yandex, and Generic IMAP.';
  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternates(locale, '/docs/providers'),
    openGraph: {
      type: 'website',
      url: localePath(locale, '/docs/providers'),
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

export default async function ProvidersPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);

  // WebPage + BreadcrumbList. This page is written to be the thing other
  // people cite rather than re-research, so it has to be machine readable:
  // it had no structured data at all before.
  const t = await getTranslations({ locale, namespace: 'docs' });
  const page = { title: t('providers.meta.title'), description: t('providers.meta.description') };
  const jsonLd = pageJsonLd(locale, { path: '/docs/providers', ...page });
  const dates = pageDates(locale, '/docs/providers', DOCS_UPDATED['/docs/providers']);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <BaiduDates url={localePath(locale, '/docs/providers')} {...page} dates={dates} />
      <ProvidersClient dates={dates} />
    </>
  );
}
