import { airJourney } from '@/lib/experiments/air-journey';
import { isStaging } from '@/lib/env/app-env';
import { homePilot } from '@/lib/experiments/home-pilot';
import HomeExposure from '../../components/marketing/HomeExposure';
import type { Metadata } from 'next';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { fetchStripePrices } from '@/lib/stripe/getPrices';
import { eurDisplayEnabled } from '@/lib/stripe/eur-launch';
import { routing } from '@/i18n/routing';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';
import { metaAlternates, localePath, OG_LOCALE, OG_IMAGE, homeJsonLd } from '@/i18n/seo';
import HomeClient from '../../components/marketing/HomeClient';
import { fillListingUrl } from '@/lib/connect/chatgpt.mjs';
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

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);
  // Keep the production route, alternates and indexability for both arms.
  const pilot = !isStaging() && locale === 'en' && process.env.AIR_HOME_PILOT === 'enabled'
    ? await homePilot() : null;
  const exposure = pilot?.subject && <HomeExposure arm={pilot.arm}/>;
  if (pilot?.arm === 'air' || (locale === 'en' && await airJourney())) {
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
      <HomeClient stripePrices={stripePrices} eurEnabled={await eurDisplayEnabled()} businessSeat={businessSeat} />
    </>
  );
}
