import { getProvider } from '../connect/providers.mjs';
import { waveReleaseDate } from '../connect/release.mjs';

/**
 * When a page was published and when it last changed.
 *
 * Two readers take their dates from here, so what a visitor is told and what a
 * crawler is told cannot differ:
 *
 *   - app/sitemap.ts, for the lastmod of every page in every language;
 *   - the Chinese mailbox pages, docs pages and posts, which print the date
 *     ("更新于 2026年12月27日") and repeat it in the structured data Baidu reads
 *     (./baidu.mjs). Other languages print no date and carry no such block.
 *
 * A date is the day the text changed, never the day of a build. Everything is
 * YYYY-MM-DD, so plain string comparison is date comparison.
 */

/** Docs pages: the day the page last changed in every language. */
export const DOCS_UPDATED = Object.freeze({
  '/docs': '2026-08-27',
  '/docs/providers': '2026-08-30',
  '/docs/read-only-access': '2026-10-16',
  '/docs/api': '2026-10-24',
  '/docs/microsoft-365-admin-consent': '2026-10-29',
  '/docs/connection-addresses': '2026-12-08',
  '/docs/clients': '2026-12-27',
});

/**
 * /connect/<provider>: the latest of its server probe, its last copy change
 * and the day the setup steps changed on every mailbox that connects.
 */
export function providerUpdatedOn(provider) {
  const setupUpdated = provider.category === 'blocked' ? '' : '2026-12-21';
  return [provider.evidence.verifiedOn, provider.contentUpdatedOn ?? '', setupUpdated].sort().pop();
}

/** When a client page's text last changed, for the pages changed after 2026-12-22. */
const CLIENTS_UPDATED = {
  '2027-01-02': ['gemini'],
  // Four new pages, and corrected steps, links and plan names on the others.
  '2026-12-27': [
    'github-copilot', 'copilot-cli', 'copilot', 'grok-bot', 'copilot-studio',
    'claude', 'claude-code', 'cowork', 'chatgpt', 'codex', 'gemini-cli', 'antigravity',
    'grok', 'perplexity', 'muse', 'cursor', 'vscode',
    'cline', 'windsurf', 'zed', 'jetbrains', 'raycast', 'warp', 'curl',
  ],
  // Nine new pages, two more in Chinese, and connect buttons.
  '2026-12-26': [
    'kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'qwen-code', 'trae', 'cherry-studio',
    'openclaw', 'hermes',
  ],
};
export const clientUpdatedOn = (slug) =>
  Object.keys(CLIENTS_UPDATED).find((date) => CLIENTS_UPDATED[date].includes(slug)) ?? '2026-12-22';

/**
 * Pages whose text in one language changed after the page itself did, by the
 * day that language changed. Only a rewrite counts, not a fixed typo.
 */
const LOCALE_UPDATED = Object.freeze({
  zh: Object.freeze({
    '': '2026-12-27',
    '/connect': '2026-12-27',
    '/connect/qq': '2026-12-27',
    '/connect/netease-163': '2026-12-27',
    '/connect/netease-126': '2026-12-27',
    '/connect/tencent-exmail': '2026-12-27',
    '/connect/aliyun': '2026-12-27',
    '/connect/sina': '2026-12-27',
    '/connect/outlook': '2026-12-27',
    '/docs': '2026-12-26',
    '/docs/providers': '2026-12-26',
    '/docs/read-only-access': '2026-12-26',
    '/docs/api': '2026-12-26',
    '/docs/microsoft-365-admin-consent': '2026-12-26',
    '/docs/connection-addresses': '2026-12-26',
    '/blog/what-is-an-mcp-email-server': '2026-12-27',
    '/blog/build-email-auto-responder-mcp-agent': '2026-12-27',
    '/blog/ai-agent-triage-summarize-inbox': '2026-12-27',
    '/blog/manage-multiple-email-accounts-with-ai': '2026-12-27',
    '/blog/is-it-safe-to-give-ai-agent-email-access': '2026-12-27',
  }),
});

/** The day a page first existed in one language, from the git history of its text. */
const LOCALE_PUBLISHED = Object.freeze({
  zh: Object.freeze({
    '/docs': '2026-05-29',
    '/docs/providers': '2026-05-29',
    '/docs/clients': '2026-09-22',
    '/docs/read-only-access': '2026-10-16',
    '/docs/api': '2026-10-24',
    '/docs/microsoft-365-admin-consent': '2026-12-26',
    '/docs/connection-addresses': '2026-12-26',
    '/invoice-collection': '2026-12-27',
    ...byPath('/docs/', '2026-09-22', [
      'claude', 'chatgpt', 'claude-code', 'cursor', 'vscode', 'cline', 'windsurf',
      'gemini-cli', 'zed', 'jetbrains', 'raycast', 'warp', 'curl',
    ]),
    '/docs/antigravity': '2026-12-07',
    ...byPath('/docs/', '2026-12-27', ['github-copilot', 'copilot-cli']),
    ...byPath('/docs/', '2026-12-26', [
      'kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'qwen-code', 'trae',
      'cherry-studio', 'codex', 'openclaw', 'hermes', 'cowork', 'gemini', 'grok', 'muse', 'perplexity',
    ]),
  }),
});

function byPath(prefix, date, slugs) {
  return Object.fromEntries(slugs.map((slug) => [`${prefix}${slug}`, date]));
}

/** The Chinese mailbox pages came in three batches; every other one is from 2026-09-22. */
const ZH_MAILBOX_BATCHES = Object.freeze({
  '2026-08-31': [
    'imap', 'aol', 'gmail', 'gmx', 'icloud', 'yahoo', 'yandex', 'fastmail', 'migadu', 'zoho', 'ionos',
    'mail-ru', 'web-de', 'rackspace', 'hostinger', 'namecheap', 'ovh', 'cpanel',
  ],
  '2026-09-29': ['google-workspace'],
  '2026-12-02': ['tencent-exmail'],
});

/** The later of its text and its release wave: a page can be written before it goes live. */
function chineseMailboxPublishedOn(slug) {
  const provider = getProvider(slug);
  if (!provider) return null;
  const written = Object.keys(ZH_MAILBOX_BATCHES).find((date) => ZH_MAILBOX_BATCHES[date].includes(slug)) ?? '2026-09-22';
  const released = waveReleaseDate(provider.wave) ?? '';
  return released > written ? released : written;
}

/** The day `path` first existed in `locale`, or null when nothing says so. */
export function publishedOn(locale, path) {
  const listed = LOCALE_PUBLISHED[locale]?.[path];
  if (listed) return listed;
  const mailbox = locale === 'zh' && /^\/connect\/([a-z0-9-]+)$/.exec(path);
  return mailbox ? chineseMailboxPublishedOn(mailbox[1]) : null;
}

/**
 * The day `path` last changed in `locale`. `shared` is the day it changed in
 * every language; the page's own text may be newer, and a page cannot have
 * changed before it was there.
 */
export function updatedOn(locale, path, shared) {
  const own = LOCALE_UPDATED[locale]?.[path] ?? '';
  return [shared, own, publishedOn(locale, path) ?? ''].sort().pop();
}

/** The languages whose pages show their dates. */
export const DATED_LOCALES = Object.freeze(['zh']);

/**
 * What a page that shows its dates needs, or null where it shows none.
 * `published` falls back to the update date for a page nothing has a publish
 * date for, so the pair is always complete and never out of order.
 */
export function pageDates(locale, path, shared, published = publishedOn(locale, path)) {
  if (!DATED_LOCALES.includes(locale)) return null;
  const updated = updatedOn(locale, path, shared);
  return { published: published ?? updated, updated };
}
