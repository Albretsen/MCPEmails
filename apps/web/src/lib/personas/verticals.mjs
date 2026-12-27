/**
 * Use-case pages for a particular audience at /for/<slug>.
 *
 * Same idea as /for/business: copy loaded by the page on the server, never a
 * next-intl namespace, so no other page pays for it. Copy lives in
 * verticals/<locale>/<slug>.json. These pages make claims about data handling
 * that a professional reader will hold us to, so a translation may reword but
 * never add a claim; verticals.test.mjs checks every locale has the same shape.
 * A locale without a file redirects to the English page.
 *
 * A page may also be written for one language only: its `locales` then lack
 * `en`, the first of them is the language it is written in, and every other
 * language redirects there. foreign-trade is for Chinese exporters.
 *
 * Every claim in the JSON files must be backed by the product. Each file
 * starts with a `_rules` note naming what may be claimed. Never add
 * compliance, certification or professional-rule claims (HIPAA, SOC 2,
 * privilege, bar rules); the product makes none.
 *
 * Add new slugs to MARKETING_PATHS in proxy.ts. The sitemap and metadata
 * read the locales declared below (the /for/<slug> landing-path shape is
 * already attributed, see src/lib/acquisition-context.mjs).
 */
const core = ['en', 'nb', 'es', 'fr'];
const translated = [...core, 'de'];

/** @type {Readonly<Record<string, { lastModified: string, locales: string[] }>>} */
export const VERTICALS = Object.freeze({
  'law-firms': { lastModified: '2026-12-07', locales: translated },
  'real-estate': { lastModified: '2026-12-15', locales: translated },
  teams: { lastModified: '2026-12-15', locales: core },
  agencies: { lastModified: '2026-12-15', locales: core },
  'customer-support': { lastModified: '2026-12-15', locales: core },
  ecommerce: { lastModified: '2026-12-15', locales: core },
  accountants: { lastModified: '2026-12-15', locales: core },
  'foreign-trade': { lastModified: '2026-12-27', locales: ['zh'] },
});

export const VERTICAL_SLUGS = Object.keys(VERTICALS);

export function verticalPath(slug) {
  return `/for/${slug}`;
}

/** The language the page is written in first, which the languages without it are sent to. */
export function verticalSourceLocale(slug) {
  const { locales } = VERTICALS[slug];
  return locales.includes('en') ? 'en' : locales[0];
}

export async function getVerticalCopy(slug, locale = 'en') {
  if (!Object.hasOwn(VERTICALS, slug)) return null;
  const safe = VERTICALS[slug].locales.includes(locale) ? locale : verticalSourceLocale(slug);
  const mod = await import(`./verticals/${safe}/${slug}.json`);
  return mod.default;
}
