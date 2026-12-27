'use client';

import { createContext, useCallback, useContext } from 'react';
import { formatPlanMoney, localizeAmounts } from '@/lib/stripe/plan-currency';
import { PERSONAL_PASS_3M } from '@/lib/stripe/plans';
import { useAppLocale } from '../i18n/LocaleCore';

const USD = { currency: 'usd', amounts: null, pass: null };

/**
 * What plan prices are shown in, decided on the server by the dashboard page:
 * `currency`, the local `amounts` for BRL, JPY and INR (plan-currency.ts), and
 * the 3-month `pass` price when it is not sold in dollars. USD without a
 * provider.
 */
const PriceCurrency = createContext(USD);

export function PriceCurrencyProvider({ value, children }) {
  return <PriceCurrency.Provider value={value ?? USD}>{children}</PriceCurrency.Provider>;
}

/**
 * A function that takes a finished sentence or price written in dollars and
 * returns it in the viewer's currency: "Upgrade to Personal, $9/mo" becomes
 * "€9/mo" or "R$ 49/mo". The messages carry the "$" themselves. An amount that
 * is not sold in the viewer's currency (Business in BRL, JPY or INR) stays in
 * dollars.
 *
 * Wrap every plan price on a dashboard surface in it. The 3-month pass has its
 * own price: usePassPrice.
 */
export function usePriceText() {
  const { currency, amounts } = useContext(PriceCurrency);
  const { locale } = useAppLocale();
  return useCallback(
    (text) => localizeAmounts(text, currency, locale || 'en', amounts),
    [currency, amounts, locale],
  );
}

/** True for a viewer who pays in rupees, so UPI can be named. */
export function usePaysInRupees() {
  return useContext(PriceCurrency).currency === 'inr';
}

/** The 3-month pass price, in the currency its checkout will charge. */
export function usePassPrice() {
  const { pass } = useContext(PriceCurrency);
  const { locale } = useAppLocale();
  const price = pass ?? { minor: PERSONAL_PASS_3M.priceCents, currency: 'usd' };
  return formatPlanMoney(price.minor, price.currency, price.currency === 'usd' ? 'en' : locale || 'en');
}
