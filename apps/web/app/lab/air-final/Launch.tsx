import Meeting from '../../[locale]/Meeting';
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

export default async function Launch({ previewFlat = false }: { previewFlat?: boolean }) {
  const locale = 'en';
  const [standard, eurEnabled] = await Promise.all([fetchStripePrices(), eurDisplayEnabled()]);
  const checkout = await withBusinessSeatPrices(standard);
  // The staging lab previews the flat plan while sandbox checkout tests seat billing.
  const showSandboxNotice = previewFlat && Boolean(checkout.pro?.perPerson);
  const stripePrices = previewFlat ? standard : checkout;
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
    <Meeting locale={locale} />
    <Mail/>
    <Letters/>
    <Permissions/>
    <Fares sandboxSeats={showSandboxNotice} prices={prices} sold={{ personal: stripePrices.personal, solo: stripePrices.solo }} eurEnabled={eurEnabled}>
      {t.rich('hero.businessLine', {
        business: (label) => <a href="/for/business">{label}</a>,
      })}
    </Fares>
    <Answers/>
    <Landing/>
  </div>;
}
