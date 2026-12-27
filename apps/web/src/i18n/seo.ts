import { routing } from './routing';
import { languageTag } from './locale-policy.mjs';
import { isMarkdownPage } from '@/lib/llms/markdown-paths.mjs';
import { BUSINESS_MIN_SEATS, PLANS } from '@/lib/stripe/plans';
import { EU_COUNTRIES } from '@/lib/stripe/eur-prices';
import { REVIEW_SOURCES, publishedReviews, reviewSourceUrl, reviewSummary } from '../../components/marketing/reviews.mjs';
import { CHATGPT_APP_NAME, CHATGPT_DIRECTORY_LISTING_URL } from '@/lib/connect/chatgpt.mjs';

/**
 * Other names the product goes by. "MCP Emails" is the two-word spelling
 * search engines still see; "Any Mailbox" is its name in the ChatGPT plugin
 * directory, listed only while that listing is live (the same constant that
 * turns the directory copy on). Every alternateName in a JSON-LD graph reads
 * this list, so the names cannot disagree between nodes.
 */
export function productAlternateNames(): string[] {
  return [
    'MCP Emails',
    'mcpemails',
    'mcpemails.com',
    ...(CHATGPT_DIRECTORY_LISTING_URL ? [CHATGPT_APP_NAME] : []),
  ];
}

export const APP_URL = (
  process.env.NEXT_PUBLIC_APP_URL ?? 'https://mcpemails.com'
).replace(/\/$/, '');

/** Absolute URL for a marketing path in a given locale (default locale has no prefix). */
export function localePath(locale: string, pathname: string): string {
  const prefix = locale === routing.defaultLocale ? '' : `/${locale}`;
  return `${APP_URL}${prefix}${pathname}`;
}

/** hreflang language map (incl. x-default) for a marketing path. */
export function languageAlternates(pathname: string): Record<string, string> {
  const languages: Record<string, string> = {};
  for (const l of routing.locales) languages[languageTag(l)] = localePath(l, pathname);
  languages['x-default'] = localePath(routing.defaultLocale, pathname);
  return languages;
}

/** Points tools at the page's Markdown copy, where one exists (English only). */
function markdownAlternate(locale: string, pathname: string): { types?: Record<string, string> } {
  if (locale !== routing.defaultLocale || !isMarkdownPage(pathname)) return {};
  return { types: { 'text/markdown': `${APP_URL}${pathname}.md` } };
}

/** Metadata `alternates` block (canonical + hreflang languages) for a marketing path. */
export function metaAlternates(locale: string, pathname: string) {
  return {
    canonical: localePath(locale, pathname),
    languages: languageAlternates(pathname),
    ...markdownAlternate(locale, pathname),
  };
}

/**
 * hreflang for a page that exists in only some locales.
 *
 * Per the locale policy (src/i18n/locale-policy.mjs), en, nb, es and fr have
 * every page, while in the other locales a provider, client page or blog post
 * may ship without one. /best-email-mcp-servers is English-only by design, and
 * a blog post exists only in the locales it is translated into. An hreflang
 * pointing at a locale that does not exist is
 * worse than no hreflang, so the alternates have to be built from the same
 * list that decides which pages get generated. The footer language switcher
 * reads the same list (src/i18n/language-switcher.mjs).
 */
export function languageAlternatesFor(
  pathname: string,
  locales: readonly string[],
): Record<string, string> {
  const languages: Record<string, string> = {};
  for (const l of routing.locales) {
    if (locales.includes(l)) languages[languageTag(l)] = localePath(l, pathname);
  }
  const fallback = locales.includes(routing.defaultLocale)
    ? routing.defaultLocale
    : locales[0];
  if (fallback) languages['x-default'] = localePath(fallback, pathname);
  return languages;
}

/** `alternates` for a page present in only some locales. */
export function metaAlternatesFor(
  locale: string,
  pathname: string,
  locales: readonly string[],
) {
  return {
    canonical: localePath(locale, pathname),
    languages: languageAlternatesFor(pathname, locales),
    ...markdownAlternate(locale, pathname),
  };
}

/**
 * Default social-share image for marketing pages. Served by the
 * `app/opengraph-image.tsx` route handler (1200x630 brand card). Blog posts
 * override this with their own cover image.
 */
export const OG_IMAGE = {
  url: `${APP_URL}/opengraph-image`,
  width: 1200,
  height: 630,
  alt: 'MCPEmails: Connect your AI assistant to your inbox',
} as const;

export const OG_LOCALE: Record<string, string> = {
  en: 'en_US',
  nb: 'nb_NO',
  es: 'es_ES',
  fr: 'fr_FR',
  zh: 'zh_CN',
  de: 'de_DE',
  pt: 'pt_BR',
  ja: 'ja_JP',
  it: 'it_IT',
  ko: 'ko_KR',
};

/**
 * Subscription Offer nodes built straight from the canonical plan catalogue.
 *
 * This is the surface AI assistants read when they answer "what does mcpemails
 * cost", so it must never drift from src/lib/stripe/plans.ts. It used to carry
 * a single hardcoded Offer describing the product as "Unlimited, free forever",
 * which became a false public claim the moment the free tier was capped at one
 * connected inbox.
 *
 * Every offer is a monthly UnitPriceSpecification: the yearly prices are a
 * discount on the same subscription rather than a separate product, and
 * publishing both as sibling Offers reads as two competing prices.
 */
/**
 * `founder` is the Business founder offer while it is open on /pricing: the
 * Business Offer then carries the founder monthly price, valid until its last
 * day, in USD and (same digits, like every EUR price) in EUR. Absent, every
 * price is the catalogue's.
 */
/**
 * `businessPerPerson` is set only while `business_seat_pricing` is on: the
 * Business Offer then carries the per-person monthly price, says so in its
 * description, and names the minimum as an eligible quantity of people.
 */
type BusinessPerPerson = { monthlyCents: number } | null;

const PER_PERSON_DESCRIPTION =
  `Billed per person who connects a mailbox, ${BUSINESS_MIN_SEATS} people minimum. ` +
  'Private mailboxes for each person and company-wide mailboxes for shared addresses.';

function perPersonFields(businessPerPerson: BusinessPerPerson) {
  if (!businessPerPerson) return {};
  return {
    description: PER_PERSON_DESCRIPTION,
    eligibleQuantity: { '@type': 'QuantitativeValue', minValue: BUSINESS_MIN_SEATS, unitText: 'person' },
  };
}

function planOffers(
  url: string,
  {
    eur = false,
    founder = null,
    businessPerPerson = null,
  }: {
    eur?: boolean;
    founder?: { monthlyCents: number; validUntil: string } | null;
    businessPerPerson?: BusinessPerPerson;
  } = {},
) {
  const usd = (['free', 'personal', 'solo', 'pro'] as const).map((id) => {
    const plan = PLANS[id];
    const perPerson = id === 'pro' ? businessPerPerson : null;
    const founderOffer = id === 'pro' && founder && !perPerson ? founder : null;
    const cents = perPerson
      ? perPerson.monthlyCents
      : founderOffer
      ? founderOffer.monthlyCents
      : plan.monthlyPriceCents;
    const price = (cents / 100).toString();
    return {
      ...(founderOffer ? { priceValidUntil: founderOffer.validUntil } : {}),
      '@type': 'Offer',
      name: plan.name,
      description: plan.description,
      ...perPersonFields(perPerson),
      url,
      price,
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price,
        priceCurrency: 'USD',
        unitText: 'MONTH',
        billingDuration: 1,
        billingIncrement: 1,
      },
    };
  });
  if (!eur) return usd;
  // EU visitors pay the same digits in EUR, VAT included
  // (src/lib/stripe/eur-prices.ts). Paid tiers only: Free has no currency.
  // The USD offers above stay exactly as they were.
  const eurOffers = (['personal', 'solo', 'pro'] as const).map((id) => {
    const plan = PLANS[id];
    const perPerson = id === 'pro' ? businessPerPerson : null;
    const founderOffer = id === 'pro' && founder && !perPerson ? founder : null;
    const cents = perPerson
      ? perPerson.monthlyCents
      : founderOffer
      ? founderOffer.monthlyCents
      : plan.monthlyPriceCents;
    const price = (cents / 100).toString();
    return {
      ...(founderOffer ? { priceValidUntil: founderOffer.validUntil } : {}),
      '@type': 'Offer',
      name: plan.name,
      description: plan.description,
      ...perPersonFields(perPerson),
      url,
      price,
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      eligibleRegion: EU_COUNTRIES.map((code) => ({ '@type': 'Country', name: code })),
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price,
        priceCurrency: 'EUR',
        valueAddedTaxIncluded: true,
        unitText: 'MONTH',
        billingDuration: 1,
        billingIncrement: 1,
      },
    };
  });
  return [...usd, ...eurOffers];
}

/**
 * `review` + `aggregateRating` for the home page's SoftwareApplication node,
 * built from the same array the page renders (components/marketing/reviews.mjs).
 *
 * Two constraints shape this, and neither is optional:
 *
 *  - It must describe exactly what a visitor can read on the page. That is why
 *    the count and the average come from `reviewSummary()` and not from the
 *    Google Business Profile's own tally: markup that claims more reviews than
 *    the page shows is the definition of the "inconsistent" review markup
 *    Google's own guidelines call out, and it is also just untrue.
 *  - Every review is a real, named person's words. The surrounding graph
 *    already refuses invented signals (see the note on `homeJsonLd`); this is
 *    the same rule applied to social proof.
 *
 * Note that self-serving reviews on your own Organization / product are not
 * eligible for Google's review rich results. They are emitted anyway, because
 * the assistants and crawlers that read this graph to describe mcpemails are a
 * bigger audience than the star snippet, and honest data is what we want them
 * reading. Returns an empty object when there are no reviews, so the node
 * never carries an empty rating.
 */
function reviewMarkup(locale: string) {
  // `publishedReviews()`, not REVIEWS: while the scroller is hidden behind
  // MIN_LISTED_REVIEWS the only review a visitor can read is the proof bar's
  // excerpt, so that excerpt is the only thing this may claim.
  const published = publishedReviews();
  const { count, average } = reviewSummary(published);
  if (!count) return {};
  return {
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: average.toString(),
      reviewCount: count,
      bestRating: '5',
      worstRating: '1',
    },
    review: published.map((r) => ({
      '@type': 'Review',
      reviewBody: r.body,
      datePublished: r.date,
      author: {
        '@type': 'Person',
        name: r.author,
        ...(r.url ? { url: r.url } : {}),
        ...(r.company ? { worksFor: { '@type': 'Organization', name: r.company } } : {}),
      },
      reviewRating: {
        '@type': 'Rating',
        ratingValue: r.rating.toString(),
        bestRating: '5',
        worstRating: '1',
      },
      ...(REVIEW_SOURCES[r.source]
        ? { publisher: { '@type': 'Organization', name: REVIEW_SOURCES[r.source].label } }
        : {}),
      // The link the page itself has: none on /zh, where Google does not load.
      ...(reviewSourceUrl(r, locale) ? { url: reviewSourceUrl(r, locale) } : {}),
    })),
  };
}

/**
 * Structured-data graph for the home page (Organization + WebSite +
 * SoftwareApplication, plus FAQPage when the visible FAQ is passed in). This is the product's primary acquisition surface:
 * AI assistants and search engines read it to describe and recommend
 * mcpemails. Everything here must be literally true: no aggregateRating or
 * other invented signals. The offers mirror the real plan catalogue.
 */
export function homeJsonLd(
  locale: string,
  {
    description,
    faq = [],
    businessPerPerson = null,
  }: {
    name: string;
    description: string;
    faq?: { q: string; a: string }[];
    businessPerPerson?: BusinessPerPerson;
  }
) {
  const home = localePath(locale, '');
  const orgId = `${APP_URL}/#organization`;
  const siteId = `${APP_URL}/#website`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': orgId,
        name: 'MCPEmails',
        alternateName: productAlternateNames(),
        url: APP_URL,
        logo: `${APP_URL}/favicon.svg`,
        // No `sameAs` entry: @mcpemails does not exist on X. Add the real
        // profile URL here once one exists.
      },
      {
        '@type': 'WebSite',
        '@id': siteId,
        name: 'MCPEmails',
        alternateName: productAlternateNames(),
        url: APP_URL,
        inLanguage: locale,
        publisher: { '@id': orgId },
      },
      {
        '@type': 'SoftwareApplication',
        name: 'MCPEmails',
        alternateName: productAlternateNames(),
        url: home,
        description,
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Email',
        operatingSystem: 'Web',
        publisher: { '@id': orgId },
        // This node carries `offers`, so Google's Merchant listings validator
        // reads it as a product and wants a brand it can name. The Organization
        // node is in this same @graph, so an `@id` reference resolves to a real
        // name here (unlike on /pricing, where it would dangle).
        brand: { '@id': orgId },
        // These are concrete, shipped capabilities rather than a duplicate of
        // the tool catalogue. Keeping this as one product-level list lets
        // search engines and assistants discover important workflows without
        // turning every operation into a separate marketing claim.
        featureList: [
          'Human approval before AI-sent email is dispatched',
          'Transient attachment text extraction',
          'User-invoked MCP workflow prompts',
          'Idempotency keys for safe outbound email retries',
          'Provider compatibility profiles',
          'Original email export as .eml (message/rfc822)',
          'Verified Send As addresses for Gmail and IMAP inboxes',
          'Threaded reply drafts',
          'Outlook / Microsoft 365 via Microsoft Graph',
        ],
        offers: planOffers(localePath(locale, '/pricing'), { businessPerPerson }),
        ...reviewMarkup(locale),
      },
      // The same `home.faq.items` the Faq section renders, so the markup can
      // never claim a question the page does not show. Not here for a rich
      // result (see the note in `connectJsonLd`): the question/answer pairing
      // is what generative results quote.
      ...(faq.length > 0
        ? [
            {
              '@type': 'FAQPage',
              '@id': `${home}#faq`,
              inLanguage: locale,
              mainEntity: faq.map((f) => ({
                '@type': 'Question',
                name: f.q,
                acceptedAnswer: { '@type': 'Answer', text: f.a },
              })),
            },
          ]
        : []),
    ],
  };
}

/**
 * Structured data for /developers: the product as a `SoftwareApplication`
 * described for developers, plus WebPage + BreadcrumbList.
 *
 * The offers are the same catalogue as the home page's (planOffers), so the
 * developer page can never quote a different price. The brand is inline, as on
 * /pricing, because the Organization node exists only in the home page graph.
 */
export function developersJsonLd(
  locale: string,
  { title, description, featureList }: { title: string; description: string; featureList: string[] },
) {
  const url = localePath(locale, '/developers');
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': url,
        url,
        name: title,
        description,
        inLanguage: locale,
        isPartOf: { '@id': `${APP_URL}/#website` },
        breadcrumb: { '@id': `${url}#breadcrumb` },
        mainEntity: { '@id': `${url}#software` },
      },
      {
        '@type': 'SoftwareApplication',
        name: 'MCPEmails',
        '@id': `${url}#software`,
        url,
        description,
        applicationCategory: 'DeveloperApplication',
        applicationSubCategory: 'Email API',
        operatingSystem: 'Web',
        brand: { '@type': 'Brand', name: 'MCPEmails' },
        featureList,
        offers: planOffers(localePath(locale, '/pricing')),
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'MCPEmails', item: localePath(locale, '') },
          { '@type': 'ListItem', position: 2, name: title },
        ],
      },
    ],
  };
}

/**
 * Structured data for /pricing: the plan catalogue as a `Product` with one
 * `Offer` per tier, plus the standard WebPage + BreadcrumbList.
 *
 * Assistants asked "how much is mcpemails" answer from whatever is machine
 * readable, and until now that was a lone free Offer on the home page. Emitting
 * the real four-tier catalogue here is the difference between being described
 * accurately and being described as free-and-unlimited.
 *
 * `Product` also puts this node in front of Google's Merchant listings
 * validator, which is written for physical goods. Two of its complaints are
 * worth answering: `image`, and a `brand` it can actually read. The rest
 * (`shippingDetails`, `hasMerchantReturnPolicy`) describe shipping a box and
 * stay absent on purpose for a monthly subscription.
 *
 * The brand is defined inline rather than referenced by `@id`, because this
 * page's graph is WebPage + BreadcrumbList + Product: the Organization node
 * only exists on the home page, so a bare `{ '@id': ... }` here was a dangling
 * pointer with no name behind it.
 */
export function pricingJsonLd(
  locale: string,
  { title, description }: { title: string; description: string },
  {
    eur = false,
    founder = null,
    businessPerPerson = null,
  }: {
    eur?: boolean;
    founder?: { monthlyCents: number; validUntil: string } | null;
    businessPerPerson?: BusinessPerPerson;
  } = {},
) {
  const url = localePath(locale, '/pricing');
  const graph = pageJsonLd(locale, { path: '/pricing', title, description })['@graph'];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      ...graph,
      {
        '@type': 'Product',
        '@id': `${url}#plans`,
        name: 'MCPEmails',
        description,
        url,
        image: [OG_IMAGE.url],
        brand: {
          '@type': 'Organization',
          '@id': `${APP_URL}/#organization`,
          name: 'MCPEmails',
          url: APP_URL,
        },
        offers: planOffers(url, { eur, founder, businessPerPerson }),
      },
    ],
  };
}

/**
 * Structured data for the public documentation index. The `about` topics map
 * to documented, available behaviours and help search engines distinguish the
 * reference from generic AI-email setup guides.
 */
export function docsJsonLd(
  locale: string,
  { title, description }: { title: string; description: string },
) {
  const path = '/docs';
  const url = localePath(locale, path);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        '@id': url,
        url,
        headline: title,
        description,
        inLanguage: locale,
        isPartOf: { '@id': `${APP_URL}/#website` },
        about: [
          'AI email approval workflows',
          'Email attachment text extraction',
          'MCP prompts',
          'Idempotent email sending',
          'Email provider compatibility',
          'EML email export',
          'Gmail send-as aliases',
          'Threaded email drafts',
        ].map((name) => ({ '@type': 'Thing', name })),
        breadcrumb: { '@id': `${url}#breadcrumb` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'MCPEmails', item: localePath(locale, '') },
          { '@type': 'ListItem', position: 2, name: title, item: url },
        ],
      },
    ],
  };
}

/**
 * Structured-data graph for a provider connect landing page
 * (/connect/<provider>). Emits a `HowTo` built from the real on-page setup
 * steps (eligible for how-to rich results and read by AI assistants answering
 * "how do I connect <provider> to Claude"), plus a `WebPage` + `BreadcrumbList`
 * for site structure. Everything mirrors visible page content — no invented
 * claims. Steps come straight from the `connect.<provider>.steps` bundle.
 *
 * Also used by the per-client setup pages (/docs/<client>), which are the same
 * shape: a HowTo plus an FAQ under a hub. `hubPath` is what differs, and it
 * has to, because a breadcrumb whose second item is a page the page does not
 * sit under is the kind of mismatch that gets the whole block ignored.
 */
export function connectJsonLd(
  locale: string,
  {
    path,
    title,
    description,
    howToName,
    steps,
    faq = [],
    connectLabel = 'Connect',
    hubPath = '/connect',
  }: {
    path: string;
    title: string;
    description: string;
    howToName: string;
    steps: { h: string; p: string }[];
    faq?: { q: string; a: string }[];
    connectLabel?: string;
    hubPath?: string;
  }
) {
  const url = localePath(locale, path);
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'HowTo',
      name: howToName,
      description,
      step: steps.map((s, i) => ({
        '@type': 'HowToStep',
        position: i + 1,
        name: s.h,
        text: s.p,
      })),
    },
    {
      '@type': 'WebPage',
      '@id': url,
      url,
      name: title,
      description,
      inLanguage: locale,
      isPartOf: { '@id': `${APP_URL}/#website` },
      breadcrumb: { '@id': `${url}#breadcrumb` },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'MCPEmails', item: localePath(locale, '') },
        // The hub is a real, crawlable page, so it belongs in the trail. A
        // two-item breadcrumb on a page that sits three levels down is the
        // kind of mismatch that gets the whole block ignored.
        { '@type': 'ListItem', position: 2, name: connectLabel, item: localePath(locale, hubPath) },
        { '@type': 'ListItem', position: 3, name: title },
      ],
    },
  ];
  // FAQPage stopped producing rich results for non-authoritative sites in 2023,
  // so this is not here for the stars. It is here because the question/answer
  // pairing is what generative results quote, and marking it up is the cheapest
  // way to make the pairing unambiguous.
  if (faq.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      mainEntity: faq.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

export function pageJsonLd(
  locale: string,
  { path, title, description }: { path: string; title: string; description: string }
) {
  const url = localePath(locale, path);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': url,
        url,
        name: title,
        description,
        inLanguage: locale,
        isPartOf: { '@id': `${APP_URL}/#website` },
        breadcrumb: { '@id': `${url}#breadcrumb` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'MCPEmails', item: localePath(locale, '') },
          { '@type': 'ListItem', position: 2, name: title },
        ],
      },
    ],
  };
}
