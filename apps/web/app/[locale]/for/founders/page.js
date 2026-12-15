import '../../../../styles/air/commercial.css';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { metaAlternates, localePath, OG_LOCALE, OG_IMAGE, pageJsonLd } from '@/i18n/seo';
import FoundersClient from '../../../../components/marketing/FoundersClient';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';

const PATH = '/for/founders';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  const t = await getTranslations({ locale, namespace: 'forFounders' });
  const title = t.has('meta.title') ? t('meta.title') : 'Email for founders';
  const description = t.has('meta.description')
    ? t('meta.description')
    : 'Founders use MCPEmails to answer customer email straight from Claude or any AI.';
  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternates(locale, PATH),
    openGraph: {
      type: 'website',
      url: localePath(locale, PATH),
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

export default async function FoundersPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: 'forFounders' });
  const jsonLd = pageJsonLd(locale, {
    path: PATH,
    title: t.has('meta.title') ? t('meta.title') : 'Email for founders',
    description: t.has('meta.description') ? t('meta.description') : '',
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <FoundersClient />
    </>
  );
}
