import { getTranslations } from 'next-intl/server';
import { fetchStripePrices } from '@/lib/stripe/getPrices';
import { eurDisplayEnabled } from '@/lib/stripe/eur-launch';
import { homeJsonLd } from '@/i18n/seo';
import { fillListingUrl } from '@/lib/connect/chatgpt.mjs';
import { withBusinessSeatPrices } from '@/lib/stripe/business-seat-display';
import { PLANS } from '@/lib/stripe/plans';
import { eurCentsFor } from '@/lib/stripe/eur-prices';
import { Guide, Letters, Answers, Landing } from './Journey';
import Fares from './Fares';
import { plans } from './guide';
import s from './journey.module.css';

export default async function Launch() {
  const locale = 'en';
  const stripePrices = await withBusinessSeatPrices(await fetchStripePrices());
  const prices = plans.map(([key]) => {
    const live = stripePrices[key];
    const usd = live?.monthlyCents || PLANS[key].monthlyPriceCents;
    return { usd, eur: eurCentsFor(live?.eurMonthlyCents, usd) ?? usd, minimum: live?.perPerson?.minPeople };
  });
  const t = await getTranslations({ locale, namespace: 'home' });
  const items: {q: string; a: string}[] = t.raw('faq.items');
  const faq = items.map(({q, a}) => ({
    q,
    a: q === 'Which email providers can I connect?' && stripePrices.pro?.perPerson
      ? 'Connect Gmail, Google Workspace, Outlook, Microsoft 365, Fastmail, iCloud, Yahoo, Zoho, Yandex or another provider that supports IMAP and SMTP. You can keep your existing domain.'
      : fillListingUrl(a),
  }));
  const graph = homeJsonLd(locale, {
    name: t('meta.title'), description: t('meta.description'), faq,
    businessPerPerson: stripePrices.pro?.perPerson && stripePrices.pro.monthlyCents
      ? { monthlyCents: stripePrices.pro.monthlyCents } : null,
  });
  return <div className={s.journey}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, '\\u003c') }}/>
    <Guide/>
    <Letters/>
    <Fares prices={prices} eurEnabled={await eurDisplayEnabled()}/>
    <Answers faq={faq}/>
    <Landing/>
  </div>;
}
