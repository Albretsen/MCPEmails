/**
 * Stripe's minor units, in one place.
 *
 * Stripe reports money in a currency's smallest unit, which is not always
 * 1/100: 1480 is 1,480 yen, not 14.80. Every formatter that takes a Stripe
 * amount in an arbitrary currency divides by `minorUnitDivisor`, never by 100.
 *
 * Pure, no imports: safe in client bundles and in tests without the alias.
 */

/** https://docs.stripe.com/currencies#zero-decimal */
const ZERO_DECIMAL = new Set([
  'bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv',
  'xaf', 'xof', 'xpf',
]);
const THREE_DECIMAL = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd']);

export function minorUnitDivisor(currency: string): number {
  const code = currency.toLowerCase();
  if (ZERO_DECIMAL.has(code)) return 1;
  if (THREE_DECIMAL.has(code)) return 1000;
  return 100;
}

/** A Stripe amount as money in the reader's language: "$15.00", "¥1,480". */
export function formatMinorUnits(
  amount: number,
  currency: string | null | undefined,
  locale: string | null | undefined,
): string {
  const code = (currency || 'usd').toUpperCase();
  const major = amount / minorUnitDivisor(code);
  try {
    return new Intl.NumberFormat(locale || 'en', { style: 'currency', currency: code }).format(major);
  } catch {
    // A dialog that cannot render its own number is worse than an unstyled one.
    return `${minorUnitDivisor(code) === 1 ? major : major.toFixed(2)} ${code}`;
  }
}
