// ---------------------------------------------------------------------------
// The provider pages the site footer links, with the locales each one exists in.
//
// The footer is a client component, so it cannot import the provider registry
// (providers.mjs is ~2000 lines and would ship to every page). The locale lists
// are copied here instead, and footer-providers.test.mjs fails when one drifts
// from providerLocales(). Before this list, the /pt and /ja footers linked
// /pt/connect/yandex and /ja/connect/yandex on every page: both 404, because
// Yandex has no pt or ja copy. The /docs/providers matrix and the help-center
// links (src/lib/support/help-links.mjs), also client-side, use the same list.
// ---------------------------------------------------------------------------

import { LOCAL_NAMES, fillNames } from './display-name.mjs';
import { leadMailboxes } from './locale-leads.mjs';

const ALL = ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko'];
// Italian (scoped) has no Fastmail or Zoho page.
const NOT_IT = ALL.filter((l) => l !== 'it' && l !== 'ko');
// Korean (scoped) has Gmail, Outlook, generic IMAP, Naver and Daum only.
const NOT_KO = ALL.filter((l) => l !== 'ko');

/** Footer order. `key` is the label key in the `compare` namespace. */
export const FOOTER_PROVIDERS = [
  { slug: 'imap', key: 'links.connectImap', locales: ALL },
  { slug: 'gmail', key: 'links.connectGmail', locales: ALL },
  { slug: 'google-workspace', key: 'links.connectGoogleWorkspace', locales: NOT_KO },
  { slug: 'outlook', key: 'links.connectOutlook', locales: ALL },
  { slug: 'fastmail', key: 'links.connectFastmail', locales: NOT_IT },
  { slug: 'icloud', key: 'links.connectIcloud', locales: NOT_KO },
  { slug: 'yahoo', key: 'links.connectYahoo', locales: NOT_KO },
  { slug: 'zoho', key: 'links.connectZoho', locales: NOT_IT },
  { slug: 'yandex', key: 'links.connectYandex', locales: ['en', 'nb', 'es', 'fr', 'zh', 'de'] },
];

/** The link text for a mailbox a language leads with; the others have a key of their own. */
const LEAD_LINK = { zh: '连接 {provider}' };

/** The mailboxes the footer links before all others in `locale` (locale-leads.mjs), as { slug, label }. */
export function footerLeadProviders(locale) {
  return leadMailboxes(locale).map((slug) => ({
    slug,
    label: fillNames(LEAD_LINK[locale], { provider: LOCAL_NAMES[locale][slug] }),
  }));
}

/** The footer provider links whose page exists in `locale`. */
export function footerProviders(locale) {
  return FOOTER_PROVIDERS.filter((p) => p.locales.includes(locale));
}

/**
 * Blog guides the footer's Resources column links, with the locales each post
 * is translated into (its folder under src/lib/blog/translations, plus en).
 * Both were "discovered, not indexed" in Search Console on 2026-11-24 with
 * almost no internal links. Where a post has no translation the footer links
 * its English URL with a plain <a>: the localized URL is a 308 to it.
 * `key` is the label key in the `home` namespace.
 */
export const FOOTER_GUIDES = [
  { slug: 'what-is-an-mcp-email-server', key: 'footer.linkWhatIsMcp', locales: ['en', 'es', 'fr', 'nb', 'zh'] },
  { slug: 'connect-any-email-to-claude-and-chatgpt', key: 'footer.linkAnyEmail', locales: ['en', 'de', 'es', 'fr', 'nb'] },
  // Added 2026-12-22: absent from page 1 for "multiple gmail accounts claude".
  { slug: 'multiple-email-accounts-in-claude-and-chatgpt', key: 'footer.linkMultipleAccounts', locales: ['en', 'de', 'es', 'fr', 'it', 'ja', 'nb', 'pt', 'zh'] },
];

/**
 * Guides written for one language only (src/lib/blog/locale-only-posts.mjs).
 * They come first in its footer and take the place of the ones above that it
 * has no translation of. `label` is the link text itself.
 */
const OWN_GUIDES = {
  zh: [
    { slug: 'qq-mail-ai-guide', label: '让 AI 读取 QQ邮箱' },
    { slug: 'email-authorization-code', label: '邮箱授权码是什么？' },
  ],
};

/** The footer guides with `localized` set where the post exists in `locale`. */
export function footerGuides(locale) {
  const own = OWN_GUIDES[locale] ?? [];
  return [
    ...own.map((g) => ({ ...g, href: `/blog/${g.slug}`, localized: true })),
    ...FOOTER_GUIDES.map((g) => ({ ...g, href: `/blog/${g.slug}`, localized: g.locales.includes(locale) }))
      .filter((g) => own.length === 0 || g.localized),
  ];
}
