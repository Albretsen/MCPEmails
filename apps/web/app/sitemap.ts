import { paths as organizerPaths, locales as organizerLocales } from '@/lib/organizer/catalog';
import type { MetadataRoute } from 'next';
import { GUIDE_ROUTES, PATH as INVOICE_PATH, LOCALES as INVOICE_LOCALES, UPDATED as INVOICE_UPDATED } from '@/lib/invoices/landing.mjs';
import { localePath, languageAlternates, languageAlternatesFor } from '@/i18n/seo';
import { releasedProviders } from '@/lib/connect/release.mjs';
import { CLIENTS } from '@/lib/clients/clients.mjs';
import {
  CLIENT_GUIDE_PROVIDERS,
  CLIENT_GUIDE_CLIENTS,
  clientGuideUpdated,
  clientGuidePath,
  clientGuideLocales,
} from '@/lib/connect/client-guides.mjs';
import { clientHubLocales } from '@/lib/clients/content.mjs';
import { VERTICALS, VERTICAL_SLUGS, verticalPath } from '@/lib/personas/verticals.mjs';
import { getAllPosts, getPostLocales, getPostsFor } from '@/lib/blog/posts';
import { blogPostLanguageAlternates } from '@/lib/blog/seo.mjs';
import { postSourceLocale } from '@/lib/blog/locale-only-posts.mjs';
import { PATH as COMPARE_PATH, PAGE_UPDATED as COMPARE_UPDATED } from '@/lib/compare/email-mcp-servers.mjs';
import { DATE_MODIFIED as NATIVE_MODIFIED } from '@/lib/compare/native-connectors.mjs';
import { PATH as ARABIC_GUIDE_PATH, DATE_MODIFIED as ARABIC_GUIDE_MODIFIED } from './[locale]/docs/claude-email-arabic/content.mjs';
import { PATH as CUSTOM_DOMAIN_PATH, DATE_MODIFIED as CUSTOM_DOMAIN_MODIFIED, LOCALES as CUSTOM_DOMAIN_LOCALES } from './[locale]/connect/custom-domain/content.mjs';
import { TRUST_LOCALES } from './[locale]/trust/content.mjs';
import { PATH as LOOKUP_PATH, DATE_MODIFIED as LOOKUP_MODIFIED, LOCALES as LOOKUP_LOCALES } from '@/lib/tools/email-settings-lookup.mjs';
import { DOCS_UPDATED, clientUpdatedOn, providerUpdatedOn, updatedOn } from '@/lib/seo/page-dates.mjs';

/**
 * The provider pages are gated by a release schedule (lib/connect/release.mjs)
 * that opens a wave on its date with no deploy. Every provider route renders per
 * request and honours that immediately, but this file prerenders at build time,
 * so without a revalidate window the sitemap would keep advertising the previous
 * set until something else triggered a build. An hour is far finer than any
 * resolution a sitemap needs, and keeps the two from disagreeing.
 */
export const revalidate = 3600;

/**
 * Next.js App Router sitemap generator (renders as /sitemap.xml).
 * Only public marketing pages are included; dashboard, auth, and API routes
 * are private and must not appear in search indexes.
 *
 * Each page is listed once per locale it exists in, and every one of those
 * entries lists the same hreflang alternates (see withLocaleVariants).
 */
const MARKETING_PAGES: {
  path: string;
  /** Date of the last substantive content change — never use generation time. */
  lastModified: string;
  changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
  priority: number;
}[] = [
  { path: '', lastModified: '2026-09-20', changeFrequency: 'weekly', priority: 1.0 },
  { path: '/pricing', lastModified: '2026-12-13', changeFrequency: 'monthly', priority: 0.9 },
  { path: '/docs', lastModified: DOCS_UPDATED['/docs'], changeFrequency: 'weekly', priority: 0.8 },
  // The provider compatibility matrix: the page written to be cited, and the
  // one whose value depends on being re-verified, hence the higher priority
  // and the visible last-verified date on the page itself.
  { path: '/docs/providers', lastModified: DOCS_UPDATED['/docs/providers'], changeFrequency: 'monthly', priority: 0.8 },
  { path: '/docs/read-only-access', lastModified: DOCS_UPDATED['/docs/read-only-access'], changeFrequency: 'monthly', priority: 0.7 },
  { path: '/docs/api', lastModified: DOCS_UPDATED['/docs/api'], changeFrequency: 'monthly', priority: 0.7 },
  { path: '/docs/microsoft-365-admin-consent', lastModified: DOCS_UPDATED['/docs/microsoft-365-admin-consent'], changeFrequency: 'monthly', priority: 0.7 },
  { path: '/docs/connection-addresses', lastModified: DOCS_UPDATED['/docs/connection-addresses'], changeFrequency: 'monthly', priority: 0.6 },
  { path: '/developers', lastModified: '2026-10-24', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/native-connectors-vs-mcp', lastModified: NATIVE_MODIFIED, changeFrequency: 'monthly', priority: 0.7 },
  { path: '/self-hosting', lastModified: '2026-08-27', changeFrequency: 'monthly', priority: 0.7 },
  { path: '/security', lastModified: '2026-12-22', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/about', lastModified: '2026-08-29', changeFrequency: 'yearly', priority: 0.5 },
  { path: '/for/founders', lastModified: '2026-08-27', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/for/business', lastModified: '2026-12-15', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/connect', lastModified: '2026-09-26', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/blog', lastModified: '2026-08-02', changeFrequency: 'weekly', priority: 0.7 },
  // Bump lastModified whenever a changelog entry is added.
  { path: '/changelog', lastModified: '2026-12-27', changeFrequency: 'weekly', priority: 0.6 },
  // The monitor writes a new run every five minutes, so the page's content
  // changes daily even when nothing ships.
  { path: '/status', lastModified: '2026-09-08', changeFrequency: 'daily', priority: 0.6 },
  { path: '/help', lastModified: '2026-12-22', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/privacy', lastModified: '2026-12-13', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/terms', lastModified: '2026-10-20', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/withdrawal', lastModified: '2026-10-20', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/dpa', lastModified: '2026-12-22', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/cancel', lastModified: '2026-10-20', changeFrequency: 'yearly', priority: 0.3 },
];

/** The later of two ISO dates (YYYY-MM-DD...); ISO strings compare as dates. */
const later = (a: string, b: string) => (b > a ? b : a);

/** The day a date or timestamp falls on, as YYYY-MM-DD. */
const day = (date: string | Date) => new Date(date).toISOString().slice(0, 10);

/** The newest post a blog index lists, by its last change in that language. */
function newestPostOn(locale: string): string {
  return getPostsFor(locale)
    .filter((post) => !post.noindex)
    .reduce(
      (acc, post) => later(acc, updatedOn(locale, `/blog/${post.slug}`, day(post.updatedAt ?? post.publishedAt))),
      '1970-01-01',
    );
}

export default function sitemap(): MetadataRoute.Sitemap {
  // The two hubs list their children, so their content changes whenever a
  // child is added: the blog index with each post, the /connect hub with each
  // provider wave. A hand-kept date left /blog at 2026-08-02 with posts
  // published every week since.
  const newestProvider = releasedProviders().reduce((acc, p) => later(acc, providerUpdatedOn(p)), '1970-01-01');
  const derived: Record<string, string> = { '/blog': newestPostOn('en'), '/connect': newestProvider };

  const staticEntries: MetadataRoute.Sitemap = MARKETING_PAGES.map(
    ({ path, lastModified, changeFrequency, priority }) => ({
      url: localePath('en', path),
      lastModified: new Date(`${derived[path] ? later(lastModified, derived[path]) : lastModified}T00:00:00.000Z`),
      changeFrequency,
      priority,
      alternates: { languages: languageAlternates(path) },
    }),
  );

  // Provider landing pages, generated from the same registry that decides
  // which locale/provider pages exist at all. They were hand-listed here while
  // there were six of them; at 106 a hand-maintained list is a list that drifts,
  // and a sitemap that promises a URL the router does not generate is worse
  // than one that omits it. `languageAlternatesFor` keeps the hreflang honest
  // when a provider is missing a locale: the scoped locales
  // (src/i18n/locale-policy.mjs) have only some of the provider pages.
  //
  // Priority follows how much the page can be expected to earn: the generic
  // IMAP page is the largest and best-retaining cohort of connected inboxes,
  // and the pages for providers we cannot connect are last, because they exist
  // to answer a question truthfully rather than to acquire anyone.
  const PROVIDER_PRIORITY: Record<string, number> = {
    generic: 0.9, consumer: 0.8, business: 0.8, hosting: 0.7,
    cpanel: 0.7, privacy: 0.6, regional: 0.6, isp: 0.5,
    selfhost: 0.5, blocked: 0.4,
  };
  const providerEntries: MetadataRoute.Sitemap = releasedProviders().map((p) => {
    const path = `/connect/${p.slug}`;
    // The later of the probe date and the last substantive copy change.
    // Outlook and Microsoft 365 were rewritten for the Graph connector launch
    // long after their IMAP probe.
    const lastModified = providerUpdatedOn(p);
    return {
      url: localePath('en', path),
      lastModified: new Date(`${lastModified}T00:00:00.000Z`),
      changeFrequency: 'monthly' as const,
      priority: PROVIDER_PRIORITY[p.category] ?? 0.5,
      alternates: { languages: languageAlternatesFor(path, p.locales) },
    };
  });

  // Individual blog posts, each with their own hreflang alternates.
  // Posts flagged `noindex` (e.g. previews of not-yet-shipped features) are
  // kept out of the sitemap so search engines don't surface them.
  const postEntries: MetadataRoute.Sitemap = getAllPosts()
    .filter((post) => !post.noindex)
    .map((post) => {
      const path = `/blog/${post.slug}`;
      return {
        // A post written for one language only starts at its own URL.
        url: localePath(postSourceLocale(post), path),
        lastModified: new Date(post.updatedAt),
        changeFrequency: 'monthly',
        priority: 0.6,
        alternates: {
          languages: blogPostLanguageAlternates(
            getPostLocales(post),
            path,
            localePath,
          ),
        },
      };
    });

  // Per-client setup pages and their hub, plus the comparison against the other
  // email MCP servers. Each lists only the locales its page really exists in,
  // through `languageAlternatesFor` rather than the five-locale
  // `languageAlternates` the static map applies: advertising a locale whose
  // route 404s is a worse signal than omitting it. The client pages take their
  // list from the same registry their routes are generated from. The
  // comparison is English-only by design.
  const partialLocaleEntries: MetadataRoute.Sitemap = [
    ...organizerPaths.map(path => ({ path, lastModified: '2026-12-21', priority: 0.8, locales: organizerLocales })),
    { path: '/docs/clients', lastModified: DOCS_UPDATED['/docs/clients'], priority: 0.9, locales: clientHubLocales() },
    ...CLIENTS.map((c) => ({
      path: `/docs/${c.slug}`,
      lastModified: clientUpdatedOn(c.slug),
      priority: 0.8,
      locales: c.locales,
    })),
    // Dated factual claims about named competitors. The date is the page's own
    // PAGE_UPDATED, the same constant behind its visible "Updated" line and its
    // JSON-LD dateModified. The old /email-mcp-servers-compared
    // slug is deliberately absent: it is a 308 to this one, and a redirect in
    // a sitemap is an instruction to crawl a URL we have just said is wrong.
    {
      path: COMPARE_PATH,
      lastModified: COMPARE_UPDATED,
      priority: 0.8,
      locales: ['en'],
    },
    // The open provider dataset, English only. Its rows come from the same
    // probe as the /connect pages; move this date when the probe is re-run.
    { path: '/docs/providers/data', lastModified: '2026-10-20', priority: 0.7, locales: ['en'] },
    ...VERTICAL_SLUGS.map((slug) => ({
      path: verticalPath(slug),
      lastModified: VERTICALS[slug].lastModified,
      priority: 0.7,
      locales: VERTICALS[slug].locales,
    })),
    { path: INVOICE_PATH, lastModified: INVOICE_UPDATED, priority: 0.9, locales: INVOICE_LOCALES },
    // The free IMAP/SMTP settings lookup.
    { path: LOOKUP_PATH, lastModified: LOOKUP_MODIFIED, priority: 0.7, locales: LOOKUP_LOCALES },
    // One guide per assistant under the top provider pages
    // (/connect/yahoo/claude ...), in the locales each one exists in.
    ...CLIENT_GUIDE_PROVIDERS.flatMap((provider) =>
      CLIENT_GUIDE_CLIENTS.map((client) => ({
        path: clientGuidePath(provider, client),
        lastModified: clientGuideUpdated(client),
        priority: 0.8,
        locales: clientGuideLocales(provider, client),
      })),
    ).filter((e) => e.locales.length > 0),
    // Only the languages it is written in; the others show the English text.
    { path: '/trust', lastModified: '2026-12-27', priority: 0.6, locales: TRUST_LOCALES },
    // The German provider identification.
    { path: '/impressum', lastModified: '2026-12-22', priority: 0.3, locales: ['de'] },
    // The own-domain email hub, English only (see its content.mjs).
    { path: CUSTOM_DOMAIN_PATH, lastModified: CUSTOM_DOMAIN_MODIFIED, priority: 0.8, locales: CUSTOM_DOMAIN_LOCALES },
  ].map(({ path, lastModified, priority, locales }) => ({
    // A page without an English version (/de/impressum) starts at its own URL.
    url: localePath((locales as readonly string[]).includes('en') ? 'en' : locales[0], path),
    lastModified: new Date(`${lastModified}T00:00:00.000Z`),
    changeFrequency: 'monthly' as const,
    priority,
    alternates: { languages: languageAlternatesFor(path, locales) },
  }));

  // The provider guides are distinct pages, not translations. Start each
  // with its own canonical URL so Fiken never acquires an English entry.
  const invoiceGuideEntries: MetadataRoute.Sitemap = GUIDE_ROUTES.map(({ locale, path }) => ({
    url: localePath(locale, path),
    lastModified: new Date(INVOICE_UPDATED + 'T00:00:00.000Z'),
    changeFrequency: 'monthly',
    priority: 0.8,
    alternates: { languages: languageAlternatesFor(path, [locale]) },
  }));

  // The Arabic setup guide: one URL under the English route, declared as Arabic.
  const arabicGuideUrl = localePath('en', ARABIC_GUIDE_PATH);
  const arabicGuideEntry: MetadataRoute.Sitemap[number] = {
    url: arabicGuideUrl,
    lastModified: new Date(`${ARABIC_GUIDE_MODIFIED}T00:00:00.000Z`),
    changeFrequency: 'monthly',
    priority: 0.6,
    alternates: { languages: { ar: arabicGuideUrl } },
  };

  return withLocaleVariants([...staticEntries, ...providerEntries, ...postEntries, ...partialLocaleEntries, ...invoiceGuideEntries, arabicGuideEntry]);
}

/**
 * One <url> per language version, each carrying the same full alternate set.
 *
 * Google's hreflang sitemap guidance asks for a <url> element for every
 * language version, not one English <url> whose alternates are the only place
 * the /nb, /es, /fr, /zh and /de URLs appear. The entries above are built with
 * the English URL; this copies each one to every locale URL in its own
 * alternates, so a page that exists only in English (the comparison, the
 * provider dataset) stays English only, and a post translated into two
 * locales gets exactly two more entries.
 */
function withLocaleVariants(entries: MetadataRoute.Sitemap): MetadataRoute.Sitemap {
  const out: MetadataRoute.Sitemap = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const languages = entry.alternates?.languages ?? {};
    const urls = [
      entry.url,
      ...Object.entries(languages)
        .filter(([lang]) => lang !== 'x-default')
        .map(([, url]) => url as string),
    ];
    for (const url of urls) {
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push({ ...entry, url, lastModified: ownLastModified(url, entry.lastModified as Date) });
    }
  }
  return out;
}

/**
 * The date of one language version. A Chinese page may have been written or
 * rewritten after the page it belongs to (src/lib/seo/page-dates.mjs), and it
 * prints that date, so its sitemap entry carries the same one. Every other
 * language keeps the shared date.
 */
function ownLastModified(url: string, shared: Date): Date {
  const home = localePath('zh', '');
  if (url !== home && !url.startsWith(`${home}/`)) return shared;
  const path = url.slice(home.length);
  const own = path === '/blog' ? newestPostOn('zh') : updatedOn('zh', path, day(shared));
  return own > day(shared) ? new Date(`${own}T00:00:00.000Z`) : shared;
}
