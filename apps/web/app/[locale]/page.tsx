import { airJourney } from '@/lib/experiments/air-journey';
import { isStaging } from '@/lib/env/app-env';
import { homePilot } from '@/lib/experiments/home-pilot';
import HomeExposure from '../../components/marketing/HomeExposure';
import type { Metadata, Viewport } from 'next';
import { cache } from 'react';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { fetchStripePrices } from '@/lib/stripe/getPrices';
import { eurDisplayEnabled } from '@/lib/stripe/eur-launch';
import { routing } from '@/i18n/routing';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';
import { metaAlternates, localePath, OG_LOCALE, OG_IMAGE, homeJsonLd } from '@/i18n/seo';
import Meeting from './Meeting';
import HomeClient from '../../components/marketing/HomeClient';
import { fillListingUrl } from '@/lib/connect/chatgpt.mjs';
import { leadAppGuides } from '@/lib/connect/locale-leads.mjs';
import { clientsForLocale } from '@/lib/clients/clients.mjs';
import { withBusinessSeatPrices } from '@/lib/stripe/business-seat-display';
import { businessSeatPageCopy } from '@/lib/billing/business-seat-copy';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  requireLocale(locale);
  const t = await getTranslations({ locale, namespace: 'home.meta' });

  const title = t('title');
  const description = t('description');

  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternates(locale, ''),
    openGraph: {
      type: 'website',
      url: localePath(locale, ''),
      title,
      description,
      locale: OG_LOCALE[locale],
      alternateLocale: routing.locales
        .filter((l) => l !== locale)
        .map((l) => OG_LOCALE[l]),
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

const homeVariant = cache(async (locale: string) => {
  const pilot = !isStaging() && locale === 'en' && process.env.AIR_HOME_PILOT === 'enabled'
    ? await homePilot() : null;
  const air = pilot?.arm === 'air' || (locale === 'en' && await airJourney());
  return { pilot, air };
});

export async function generateViewport({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Viewport> {
  const { locale } = await params;
  requireLocale(locale);
  const { air } = await homeVariant(locale);
  if (!air) return {};
  return {
    viewportFit: 'cover',
    themeColor: [
      { media: '(max-width: 780px) and (prefers-color-scheme: dark)', color: '#405064' },
      { media: '(max-width: 780px)', color: '#c5e9ff' },
    ],
  };
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const lang = requireLocale(locale);
  setRequestLocale(locale);
  // Keep the production route, alternates and indexability for both arms.
  const { pilot, air } = await homeVariant(locale);
  const exposure = pilot?.subject && <HomeExposure arm={pilot.arm}/>;
  if (air) {
    const { default: AirHome } = await import('../lab/air-final/AirHome');
    return <>{exposure}<AirHome/></>;
  }
  // Business per person while `business_seat_pricing` is on; untouched when
  // it is off (src/lib/stripe/business-seat-display.ts).
  const stripePrices = await withBusinessSeatPrices(await fetchStripePrices());
  const businessSeat = businessSeatPageCopy(locale, stripePrices);

  const t = await getTranslations({ locale, namespace: 'home.meta' });
  // The visible FAQ (components/marketing/Sections.jsx, Faq) reads this same
  // array, which is what keeps the FAQPage node and the page in step.
  const tFaq = await getTranslations({ locale, namespace: 'home.faq' });
  const faqItems = tFaq.raw('items');
  const jsonLd = homeJsonLd(locale, {
    name: t('title'),
    description: t('description'),
    // {listingUrl} in an answer is the Any Mailbox listing in the ChatGPT
    // plugin directory; the visible FAQ renders it as a link, the markup as
    // the URL itself.
    faq: Array.isArray(faqItems)
      ? faqItems.map((f: { q: string; a: string }) => ({ q: f.q, a: fillListingUrl(f.a) }))
      : [],
    businessPerPerson: businessSeat && stripePrices.pro?.monthlyCents
      ? { monthlyCents: stripePrices.pro.monthlyCents }
      : null,
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      {/* EUR on (env switch or the completed launch, eur-launch.ts) as read at
          render; off renders exactly as before. */}
      {exposure}
      <HomeClient meeting={<Meeting locale={lang} />} stripePrices={stripePrices} eurEnabled={await eurDisplayEnabled()} businessSeat={businessSeat} appGuides={leadAppGuides(locale, clientsForLocale(locale))} />
    </>
  );
}
