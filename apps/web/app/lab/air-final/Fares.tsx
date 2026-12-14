'use client';

import { useDisplayCurrency } from '../../../components/marketing/useDisplayCurrency';
import { pricingUpgradeHref } from '@/lib/billing/upgrade-intent.mjs';
import { formatMoneyCents } from '@/lib/stripe/eur-prices';
import { plans } from './guide';
import s from './journey.module.css';

export type Fare = { usd: number; eur: number; minimum?: number };

export default function Fares({ prices, eurEnabled }: { prices: Fare[]; eurEnabled: boolean }) {
  const currency = useDisplayCurrency(eurEnabled) === 'eur' ? 'eur' : 'usd';
  return <section id="pricing" className={s.fares}>
    <h2>One inbox is <em>free.</em></h2>
    <p>Every paid plan includes unlimited email actions, subject to fair use.</p>
    <div className={s.manifest}>
      {plans.map(([key, name, limit, benefit], i) => {
        const price = prices[i];
        const href = key === 'free' ? '/signup' : pricingUpgradeHref(key, false, false, 'en');
        return <article key={key}>
          <h3>{name}</h3>
          <div><strong>{limit}</strong><p>{benefit}</p></div>
          <div className={s.amount}>
            {formatMoneyCents(price[currency], currency, 'en')}
            {i > 0 && <small>{price.minimum ? ' per person / month' : ' / month'}</small>}
            {price.minimum && <small>{price.minimum} people minimum</small>}
          </div>
          <a href={href} aria-label={i ? 'Choose ' + name : 'Start free'}>{i ? 'Choose' : 'Start free'} <span aria-hidden>→</span></a>
        </article>;
      })}
    </div>
    <p>Paid plans charge today. Cancel anytime. Email us within 14 days for a full refund of your first charge.</p>
    {currency === 'eur' && <p>Prices include VAT.</p>}
    <a href="/pricing">Compare all plans and billing options →</a>
  </section>;
}
