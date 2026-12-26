/**
 * Link rewriting for help content. No JSON imports, so the client-side
 * HelpCenter can use it without pulling the copy of every locale into the
 * browser bundle.
 */

import { FOOTER_PROVIDERS } from '../connect/footer-providers.mjs';
import { LOCALES as INVOICE_LOCALES, PATH as INVOICE_PATH } from '../invoices/landing.mjs';

/**
 * Guides that do not exist in every language, with the languages they do exist
 * in: the provider pages the help articles link, and the setup guides of the
 * apps the onboarding offers (docsPath in ../onboarding/connect-steps.mjs).
 * The registries themselves (providers.mjs, clients.mjs) are too large to send
 * to every browser. help-links.test.mjs compares this list with them and walks
 * every help link in every language, so a page added or translated later fails
 * there instead of leading a reader to a 404.
 */
const PARTIAL_PAGES = new Map([
  ...FOOTER_PROVIDERS.map((p) => [`/connect/${p.slug}`, p.locales]),
  [INVOICE_PATH, INVOICE_LOCALES],
  ...[
    ['en nb es fr', '/connect/bt /connect/sky /connect/virgin-media /connect/talktalk /connect/bouygues'],
    ['en nb es fr ja', '/connect/yahoo-japan /connect/docomo /connect/au /connect/softbank'],
    ['en nb es fr zh', '/connect/qq /connect/netease-163 /connect/netease-126 /connect/orange-fr /connect/sfr /connect/free-fr'],
    ['en nb es fr zh ko', '/connect/naver /connect/daum'],
    ['en nb es fr zh de', '/connect/ionos /connect/gmx /connect/web-de /connect/t-online'],
    ['en nb es fr zh de pt ja it', '/connect/office365'],
    ['en nb es fr de pt ja', '/docs/muse'],
    [
      'en nb es fr zh de pt ja',
      '/docs/claude-code /docs/cursor /docs/vscode /docs/cline /docs/windsurf /docs/gemini-cli /docs/zed /docs/jetbrains /docs/raycast /docs/warp /docs/curl',
    ],
  ].flatMap(([locales, paths]) => paths.split(' ').map((path) => [path, locales.split(' ')])),
]);

/** For the test: every page listed above with its languages. */
export const partialPages = () => [...PARTIAL_PAGES];

/** The address shown as the email way in. */
export const SUPPORT_EMAIL = 'support@mcpemails.com';

/**
 * A marketing path in a locale (`as-needed` prefixing: English has none).
 * Dashboard paths, anchors-only and absolute URLs are left alone: the dashboard
 * is not under app/[locale].
 */
export function helpHref(locale, href) {
  if (typeof href !== 'string' || !href.startsWith('/')) return href;
  if (href === '/dashboard' || href.startsWith('/dashboard/') || href.startsWith('/api/')) return href;
  if (!locale || locale === 'en') return href;
  // A guide missing in this locale (Yandex has no pt or ja page) is linked at
  // its English URL rather than a locale-prefixed 404.
  const locales = PARTIAL_PAGES.get(href.split(/[?#]/)[0]);
  if (locales && !locales.includes(locale)) return href;
  return href === '/' ? `/${locale}` : `/${locale}${href}`;
}

/**
 * Where an article link points from inside the help center. A link to an
 * anchor on /help (`/help#article-x`, `/help#contact`) becomes the in-page
 * anchor, because the help center is the page being read, on /help and in the
 * dashboard alike. Everything else goes through helpHref.
 */
export function articleLinkHref(locale, href) {
  if (typeof href === 'string' && href.startsWith('/help#')) return href.slice('/help'.length);
  return helpHref(locale, href);
}
