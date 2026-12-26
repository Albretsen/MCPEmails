// ---------------------------------------------------------------------------
// Which English pages also answer at <path>.md.
//
// Reference and setup pages only: what people hand to an AI assistant while
// connecting a mailbox or writing code. Marketing, legal and blog pages have
// none on purpose. The client guides (/docs/claude and so on) have their own
// generator in guide.mjs.
//
// These files are copies for tools, never search pages. Each one is sent with
// X-Robots-Tag: noindex and a canonical link to the HTML page, and none may be
// added to the sitemap. Do not block them in robots.txt: a crawler that cannot
// fetch a URL never sees its noindex.
//
// No imports: src/i18n/seo.ts reads this on every page.
// ---------------------------------------------------------------------------

export const MARKDOWN_HEADERS = {
  'Content-Type': 'text/markdown; charset=utf-8',
  'Cache-Control': 'public, max-age=3600, s-maxage=3600',
  'X-Robots-Tag': 'noindex',
};

export const FIXED_PATHS = [
  '/docs', '/docs/clients', '/docs/providers', '/docs/api', '/developers',
  '/docs/read-only-access', '/docs/connection-addresses',
  '/docs/microsoft-365-admin-consent', '/self-hosting', '/help',
];

// /connect/<provider>, plus its calendar and contacts pages. Not the
// /connect/<provider>/<assistant> pages, which repeat the client guides.
const CONNECT = /^\/connect\/[a-z0-9-]+(?:\/(?:calendar|contacts))?$/;

export function isMarkdownPage(path) {
  return FIXED_PATHS.includes(path) || CONNECT.test(path);
}
