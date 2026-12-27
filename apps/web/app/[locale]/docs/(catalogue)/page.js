import '../../../../styles/air/docs.css';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { metaAlternates, localePath, OG_LOCALE, OG_IMAGE, docsJsonLd } from '@/i18n/seo';
import DocsClient from '../../../../components/marketing/DocsClient';
import { BaiduDates } from '../../../../components/marketing/PageDates';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';
import { DOCS_UPDATED, pageDates } from '@/lib/seo/page-dates.mjs';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  const t = await getTranslations({ locale, namespace: 'docs' });
  const title = t.has('meta.title') ? t('meta.title') : 'Docs';
  const description = t.has('meta.description')
    ? t('meta.description')
    : 'Get started with MCPEmails in minutes. Quick-start guide, tool reference, and example responses for Gmail, Outlook and IMAP agents.';
  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternates(locale, '/docs'),
    openGraph: {
      type: 'website',
      url: localePath(locale, '/docs'),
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

export default async function DocsPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'docs' });
  const title = t.has('meta.title') ? t('meta.title') : 'Docs';
  const description = t.has('meta.description')
    ? t('meta.description')
    : 'Get started with MCPEmails in minutes. Quick-start guide, tool reference, and example responses for Gmail, Outlook and IMAP agents.';
  const jsonLd = docsJsonLd(locale, { title, description });
  const dates = pageDates(locale, '/docs', DOCS_UPDATED['/docs']);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <BaiduDates url={localePath(locale, '/docs')} title={title} description={description} dates={dates} />
      <DocsClient dates={dates} />
    </>
  );
}
