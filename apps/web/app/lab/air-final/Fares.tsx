'use client';

import type { ReactNode } from 'react';
import { useDisplayCurrency } from '../../../components/marketing/useDisplayCurrency';
import { pricingUpgradeHref } from '@/lib/billing/upgrade-intent.mjs';
import { formatMoneyCents } from '@/lib/stripe/eur-prices';
import { isLocalCurrency, localAmountPairs, localizeAmounts, type LocalOptions } from '@/lib/stripe/plan-currency';
import { plans } from './guide';
import s from './journey.module.css';

export type Fare = { usd: number; eur: number; minimum?: number };
type Sold = { monthlyCents: number | null; yearlyCents: number | null; localMonthly?: LocalOptions; localYearly?: LocalOptions };

export default function Fares({ prices, sold, eurEnabled, sandboxSeats, children }: { children: ReactNode; prices: Fare[]; sold: Record<string, Sold | undefined>; eurEnabled: boolean; sandboxSeats: boolean }) {
  const wanted = useDisplayCurrency(eurEnabled);
  const currency = wanted === 'eur' ? 'eur' : 'usd';
  // Brazil, Japan and India: Personal and Pro are sold in the local currency,
  // Business in dollars.
  const local = isLocalCurrency(wanted) ? { currency: wanted, pairs: localAmountPairs(sold, wanted) } : null;
  const amount = (key: string, price: Fare) => {
    const text = formatMoneyCents(price[currency], currency, 'en');
    return local && key !== 'pro' ? localizeAmounts(text, local.currency, 'en', local.pairs) : text;
  };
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
            {amount(key, price)}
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
    <p>{children}</p>
    <a href="/pricing">Compare all plans and billing options →</a>
  </section>;
}
