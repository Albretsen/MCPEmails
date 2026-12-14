import { getTranslations } from 'next-intl/server';
import { fetchStripePrices } from '@/lib/stripe/getPrices';
import { eurDisplayEnabled } from '@/lib/stripe/eur-launch';
import { homeJsonLd } from '@/i18n/seo';
import { fillListingUrl } from '@/lib/connect/chatgpt.mjs';
import { withBusinessSeatPrices } from '@/lib/stripe/business-seat-display';
import { businessSeatPageCopy } from '@/lib/billing/business-seat-copy';
import ClientMessages from '../../../components/i18n/ClientMessages';
import Sections from './Sections';

export default async function Launch() {
  const locale = 'en';
  const stripePrices = await withBusinessSeatPrices(await fetchStripePrices());
  const businessSeat = businessSeatPageCopy(locale, stripePrices);
  const t = await getTranslations({ locale, namespace: 'home' });
  const items: { q: string; a: string }[] = t.raw('faq.items');
  const graph = homeJsonLd(locale, {
    name: t('meta.title'),
    description: t('meta.description'),
    faq: items.map(({q, a}) => ({ q, a: fillListingUrl(a) })),
    businessPerPerson: businessSeat && stripePrices.pro?.monthlyCents
      ? { monthlyCents: stripePrices.pro.monthlyCents } : null,
  });
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, '\\u003c') }}/>
    <ClientMessages namespaces={['home', 'compare']}>
      <Sections stripePrices={stripePrices} eurEnabled={await eurDisplayEnabled()} businessSeat={businessSeat}/>
    </ClientMessages>
  </>;
}
