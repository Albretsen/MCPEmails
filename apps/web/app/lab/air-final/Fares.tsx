'use client';

import { useDisplayCurrency } from '../../../components/marketing/useDisplayCurrency';
import { pricingUpgradeHref } from '@/lib/billing/upgrade-intent.mjs';
import { formatMoneyCents } from '@/lib/stripe/eur-prices';
import { plans } from './guide';
import s from './journey.module.css';

export type Fare = { usd: number; eur: number; minimum?: number };

export default function Fares({ prices, eurEnabled, sandboxSeats }: { prices: Fare[]; eurEnabled: boolean; sandboxSeats: boolean }) {
  const currency = useDisplayCurrency(eurEnabled) === 'eur' ? 'eur' : 'usd';
  return <section id="pricing" className={s.fares}>
    <h2>One inbox is <em>free.</em></h2>
    <p>Every paid plan includes unlimited email actions, subject to fair use.</p>
    <div className={s.manifest}>
      {plans.map(([key, name, limit, benefit], i) => {
        const price = prices[i];
        const previewBusiness = key === 'pro' && sandboxSeats;
        const href = previewBusiness ? '/pricing' : key === 'free' ? '/signup' : pricingUpgradeHref(key, false, false, 'en');
        return <article key={key}>
          <h3>{name}</h3>
          <div><strong>{key === 'pro' && !price.minimum ? 'Unlimited members' : limit}</strong>
            <p>{key === 'pro' && !price.minimum ? 'Start on your own or invite your team. Includes 10 mailboxes.' : benefit}</p></div>
          <div className={s.amount}>
            {formatMoneyCents(price[currency], currency, 'en')}
            {i > 0 && <small>{price.minimum ? ' per person / month' : ' / month'}</small>}
            {price.minimum && price.minimum > 1 && <small>Minimum bill of {formatMoneyCents(price[currency] * price.minimum, currency, 'en')} / month</small>}
          </div>
          <a href={href} aria-label={previewBusiness ? 'View sandbox pricing' : i ? 'Choose ' + name : 'Start free'}>{previewBusiness ? 'Details' : i ? 'Choose' : 'Start free'} <span aria-hidden>→</span></a>
        </article>;
      })}
    </div>
    <p className={s.terms}>Paid plans charge today. Cancel anytime. <a href="mailto:support@mcpemails.com">Email us within 14 days</a> for a full refund of your first charge.</p>
    {sandboxSeats && <small className={s.sandbox}>Staging only · Sandbox checkout tests per-person pricing for Business.</small>}
    {currency === 'eur' && <p>Prices include VAT.</p>}
    <p>Managing several company addresses? <a href="/for/business">See how to handle business email with AI</a>.</p>
    <a href="/pricing">Compare all plans and billing options →</a>
  </section>;
}
