'use client';

import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';

import { eurLaunchDatePassed } from '@/lib/stripe/eur-launch-date';
import {
  asPlanCurrency,
  isLocalCurrency,
  localAmountPairs,
  localizeAmounts,
} from '@/lib/stripe/plan-currency';

/**
 * The currency a marketing page shows its prices in: 'usd', 'eur', 'brl',
 * 'jpy' or 'inr', the one checkout will open in for this visitor.
 *
 * The page is static and CDN-cached, so the server renders USD for everyone
 * and the browser asks /api/geo once per page load (see that route for why it
 * is a route and not a cookie). EUR needs BOTH halves: `eurEnabled`, which the
 * server page serialises from STRIPE_EUR_PRICES, and the route's own answer,
 * which re-reads the switch per request and adds the visitor's country.
 *
 * THE LAUNCH DATE. From 2026-12-07 (EUR_LAUNCH_AT) the hook also asks when
 * the server rendered `eurEnabled` false, because the launch turns itself on
 * that day (src/lib/stripe/eur-launch.ts) and a copy of the page built before
 * it would otherwise show USD to everyone until the next deploy. The route
 * answers from the real launch state, so until the launch has actually
 * completed it says USD and nothing changes on screen.
 *
 * With the switch off and before the date this hook never fetches anything
 * and always returns 'usd', so the page renders exactly as it did before EUR
 * prices existed. A failed or slow request also leaves USD in place: the
 * fallback is the price every visitor saw until now, never a blank.
 */
let geoRequest = null;

function requestGeo() {
  if (!geoRequest) {
    geoRequest = fetch('/api/geo', { cache: 'no-store', credentials: 'omit' })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
  }
  return geoRequest;
}

export function useDisplayCurrency(eurEnabled) {
  const [currency, setCurrency] = useState('usd');
  useEffect(() => {
    if (eurEnabled !== true && !eurLaunchDatePassed()) return undefined;
    let cancelled = false;
    requestGeo().then((geo) => {
      const local = asPlanCurrency(geo?.currency);
      if (!cancelled && local) setCurrency(local);
    });
    return () => {
      cancelled = true;
    };
  }, [eurEnabled]);
  return currency;
}

/**
 * The visitor's currency and a function that rewrites the dollar amounts in a
 * finished text into it. In BRL, JPY and INR only Personal and Pro amounts
 * change (`stripePrices` carries them); Business is sold in dollars there and
 * keeps them. Prices that do not carry the currency are sold in dollars, so
 * then everything stays in dollars.
 */
export function useDisplayMoney(eurEnabled, stripePrices) {
  const locale = useLocale();
  const wanted = useDisplayCurrency(eurEnabled);
  const amounts = isLocalCurrency(wanted) ? localAmountPairs(stripePrices, wanted) : null;
  const currency = isLocalCurrency(wanted) && !amounts ? 'usd' : wanted;
  return { currency, money: (text) => localizeAmounts(text, currency, locale, amounts) };
}
