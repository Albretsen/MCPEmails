/**
 * /sitemap-zh.xml: the Chinese pages on their own, as plain as a sitemap gets.
 *
 * /sitemap.xml holds every language and lists the hreflang alternates of each
 * page, which needs the xhtml namespace. Toutiao's rules refuse a sitemap that
 * declares any namespace, and take at most 50,000 addresses and 10 MB per file.
 * So this one has no xmlns, only <loc> and <lastmod>, and only addresses under
 * /zh. Google and Bing read /sitemap.xml: do not submit this one there, Google
 * reports a sitemap without its namespace as an error.
 *
 * It is a filter over the entries of the main sitemap (app/sitemap.ts), not a
 * list of its own, so the two cannot disagree about which pages exist or when
 * they changed. Both are named in robots.txt.
 */

const escapeXml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The entries of one language: its home page and everything under it. */
export function entriesUnder(entries, home) {
  return entries.filter(({ url }) => url === home || url.startsWith(`${home}/`));
}

/** @param {{ url: string, lastModified?: string | Date }[]} entries */
export function plainSitemapXml(entries) {
  const urls = entries.map(({ url, lastModified }) => {
    const date = lastModified ? `<lastmod>${new Date(lastModified).toISOString().slice(0, 10)}</lastmod>` : '';
    return `<url><loc>${escapeXml(url)}</loc>${date}</url>`;
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset>', ...urls, '</urlset>', ''].join('\n');
}
