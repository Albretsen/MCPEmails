import { Mail, Permissions } from './Mail';
import { getTranslations } from 'next-intl/server';
import { fetchStripePrices } from '@/lib/stripe/getPrices';
import { eurDisplayEnabled } from '@/lib/stripe/eur-launch';
import { homeJsonLd } from '@/i18n/seo';
import { copy } from './copy';
import { withBusinessSeatPrices } from '@/lib/stripe/business-seat-display';
import { PLANS } from '@/lib/stripe/plans';
import { eurCentsFor } from '@/lib/stripe/eur-prices';
import { Guide, Letters, Answers, Landing } from './Journey';
import Fares from './Fares';
import { plans } from './guide';
import s from './journey.module.css';

export default async function Launch() {
  const locale = 'en';
  const [stripePrices, eurEnabled] = await Promise.all([fetchStripePrices().then(prices => withBusinessSeatPrices(prices)), eurDisplayEnabled()]);
  const prices = plans.map(([key]) => {
    const live = stripePrices[key];
    const usd = live?.monthlyCents || PLANS[key].monthlyPriceCents;
    return { usd, eur: eurCentsFor(live?.eurMonthlyCents, usd) ?? usd, minimum: live?.perPerson?.minPeople };
  });
  const t = await getTranslations({ locale, namespace: 'home' });
  const faq = copy.questions.map(([q, a]) => ({ q, a }));
  const graph = homeJsonLd(locale, {
    name: t('meta.title'), description: t('meta.description'), faq,
    businessPerPerson: stripePrices.pro?.perPerson && stripePrices.pro.monthlyCents
      ? { monthlyCents: stripePrices.pro.monthlyCents } : null,
  });
  return <div className={s.journey}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, '\\u003c') }}/>
    <Guide/>
    <Mail/>
    <Permissions/>
    <Letters/>
    <Fares prices={prices} eurEnabled={eurEnabled}/>
    <Answers/>
    <Landing/>
  </div>;
}
