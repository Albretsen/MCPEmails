/**
 * Use-case pages for one profession at /for/<slug> (law firms, real estate).
 *
 * Same idea as /for/business: copy loaded by the page on the server, never a
 * next-intl namespace, so no other page pays for it. Copy lives in
 * verticals/<locale>/<slug>.json. These pages make claims about data handling
 * that a professional reader will hold us to, so a translation may reword but
 * never add a claim; verticals.test.mjs checks every locale has the same shape.
 * A locale without a file redirects to the English page.
 *
 * Every claim in the JSON files must be backed by the product. Each file
 * starts with a `_rules` note naming what may be claimed. Never add
 * compliance, certification or professional-rule claims (HIPAA, SOC 2,
 * privilege, bar rules); the product makes none.
 *
 * A new slug also needs: MARKETING_PATHS in proxy.ts, MARKETING_PAGES in
 * app/sitemap.ts, and nothing else (the /for/<slug> landing-path shape is
 * already attributed, see src/lib/acquisition-context.mjs).
 */
export const VERTICAL_LOCALES = ['en', 'nb', 'es', 'fr', 'de'];

/** @type {Readonly<Record<string, { lastModified: string }>>} */
export const VERTICALS = Object.freeze({
  'law-firms': { lastModified: '2026-12-07' },
  'real-estate': { lastModified: '2026-12-07' },
});

export const VERTICAL_SLUGS = Object.keys(VERTICALS);

export function verticalPath(slug) {
  return `/for/${slug}`;
}

export async function getVerticalCopy(slug, locale = 'en') {
  if (!VERTICALS[slug]) return null;
  const safe = VERTICAL_LOCALES.includes(locale) ? locale : 'en';
  const mod = await import(`./verticals/${safe}/${slug}.json`);
  return mod.default;
}
