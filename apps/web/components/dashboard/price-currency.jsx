'use client';

import { createContext, useCallback, useContext } from 'react';
import { euroizeAmounts } from '@/lib/stripe/eur-prices';
import { useAppLocale } from '../i18n/LocaleCore';

/**
 * The currency plan prices are shown in, 'usd' or 'eur', decided on the
 * server (src/lib/stripe/dashboard-currency.ts). USD without a provider.
 */
const PriceCurrency = createContext('usd');

export const PriceCurrencyProvider = PriceCurrency.Provider;

/**
 * A function that takes a finished sentence or price written in dollars and
 * returns it in the viewer's currency: "Upgrade to Personal, $9/mo" becomes
 * "€9/mo". The messages carry the "$" themselves, and EUR prices are the same
 * digits, so one rewrite covers both, exactly as the pricing page does it.
 *
 * Wrap every plan price on a dashboard surface in it. Not the 3-month pass:
 * that price has no EUR amount and is sold in dollars.
 */
export function usePriceText() {
  const currency = useContext(PriceCurrency);
  const { locale } = useAppLocale();
  return useCallback(
    (text) => (currency === 'eur' ? euroizeAmounts(text, locale || 'en') : text),
    [currency, locale],
  );
}
