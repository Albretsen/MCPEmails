/**
 * Use-case pages for one profession at /for/<slug> (law firms, real estate).
 *
 * Same idea as /for/business: copy loaded by the page on the server, never a
 * next-intl namespace, so no other page pays for it. English only for now,
 * the same call the /best-email-mcp-servers page made: these pages make
 * claims about data handling that a professional reader will hold us to,
 * and each translation is one more copy that can drift from what the code
 * does. A localized URL redirects to the English page.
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
export const VERTICAL_LOCALES = ['en'];

/** @type {Readonly<Record<string, { lastModified: string }>>} */
export const VERTICALS = Object.freeze({
  'law-firms': { lastModified: '2026-12-07' },
  'real-estate': { lastModified: '2026-12-07' },
});

export const VERTICAL_SLUGS = Object.keys(VERTICALS);

export function verticalPath(slug) {
  return `/for/${slug}`;
}

export async function getVerticalCopy(slug) {
  if (!VERTICALS[slug]) return null;
  const mod = await import(`./verticals/${slug}.json`);
  return mod.default;
}
