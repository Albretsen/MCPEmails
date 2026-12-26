/**
 * Which way in leads on /signup and /login.
 *
 * Google leads everywhere it works. In mainland China accounts.google.com does
 * not load on an ordinary connection (0 of 12 probes on 2026-12-26, against 12
 * of 12 for our own pages and for Microsoft's sign-in), so a visitor there who
 * pressed the top button was left on a page that never opened. There the email
 * form leads and Google comes last. It is moved, not hidden: people who route
 * only blocked sites through a proxy still reach us from a Chinese address, and
 * for them Google works.
 *
 * Hong Kong, Macau and Taiwan have codes of their own and reach Google.
 */
const GOOGLE_UNREACHABLE = new Set(['CN']);

/** `country`: two letters from countryFromHeaders (acquisition-country.mjs), or null. */
export function emailFormLeads(country) {
  return GOOGLE_UNREACHABLE.has(country);
}
