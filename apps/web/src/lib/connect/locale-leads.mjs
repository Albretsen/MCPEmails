/**
 * What a page in one language puts first: mailboxes and AI apps.
 *
 * The provider and client registries are in an order that suits most of the
 * world: Gmail and Outlook, Claude and ChatGPT. A reader in mainland China has
 * a QQ, NetEase, Tencent, Alibaba or Sina mailbox and uses an AI app offered
 * there, so the Chinese pages lead with these lists and leave the rest of the
 * registry order alone. A language with no entry here keeps the registry order.
 *
 * Plain data and pure functions with no imports, so client components and bare
 * `node --test` can both load it. The registry is always passed in.
 */

/** Mailboxes to list first, in this order. Slugs of src/lib/connect/providers.mjs. */
export const LEAD_MAILBOXES = Object.freeze({
  zh: Object.freeze(['qq', 'netease-163', 'netease-126', 'tencent-exmail', 'aliyun', 'sina']),
});

/**
 * Setup guides (/docs/<slug>) to list first, in this order. Slugs of
 * src/lib/clients/clients.mjs. A slug the registry has no page for in the
 * language is skipped, so a guide written elsewhere shows up here by itself on
 * the day it is registered.
 */
export const LEAD_APP_GUIDES = Object.freeze({
  zh: Object.freeze([
    'workbuddy', 'kimi', 'doubao', 'deepseek', 'qwenwork', 'qwen-code', 'trae', 'cherry-studio', 'openclaw', 'hermes',
    'codex',
  ]),
});

/**
 * The apps named in the home page's diagram, in front of the first one of the
 * translated line ("Claude · Cursor · VS Code · ChatGPT · any MCP client").
 * Product names, written as the app writes itself in the language.
 */
const DIAGRAM_APPS = Object.freeze({
  zh: Object.freeze(['WorkBuddy', 'Kimi', '豆包工作']),
});

/** The app names of the diagram line in `locale`: `names` where it has no lead. */
export function diagramApps(names, locale) {
  const lead = DIAGRAM_APPS[locale];
  return lead ? [...lead, names[0]] : names;
}

/** Apps that go by another name in a language, for a name that comes from code. */
const LOCAL_APP_NAMES = Object.freeze({
  zh: Object.freeze({ Doubao: '豆包工作', QwenWork: '千问办公', Qwen: '千问' }),
});

export function localAppName(name, locale) {
  return LOCAL_APP_NAMES[locale]?.[name] ?? name;
}

/** The mailboxes `locale` leads with; empty for a language without a list. */
export function leadMailboxes(locale) {
  return LEAD_MAILBOXES[locale] ?? [];
}

/** True when `slug` is one of the mailboxes `locale` leads with. */
export function isLeadMailbox(slug, locale) {
  return leadMailboxes(locale).includes(slug);
}

/**
 * Posts a lead mailbox page links under its setup steps, instead of the guides
 * every page has (guides.mjs): those walk through Claude and ChatGPT, which are
 * not offered where these readers live. Slugs of src/lib/blog.
 */
const LEAD_POSTS = Object.freeze({
  zh: Object.freeze({
    qq: ['qq-mail-ai-guide', 'email-authorization-code', 'can-doubao-kimi-deepseek-send-email', 'agent-mailbox-explained'],
    'netease-163': ['email-authorization-code', 'can-doubao-kimi-deepseek-send-email', 'email-skill'],
    'netease-126': ['email-authorization-code', 'can-doubao-kimi-deepseek-send-email', 'email-skill'],
    'tencent-exmail': ['email-authorization-code', 'can-doubao-kimi-deepseek-send-email', 'manage-multiple-email-accounts-with-ai'],
    aliyun: ['email-authorization-code', 'can-doubao-kimi-deepseek-send-email', 'manage-multiple-email-accounts-with-ai'],
    sina: ['email-authorization-code', 'can-doubao-kimi-deepseek-send-email', 'email-skill'],
  }),
});

/** The posts a lead mailbox page links; empty on every other page. */
export function leadPosts(slug, locale) {
  return LEAD_POSTS[locale]?.[slug] ?? [];
}

const MICROSOFT = ['outlook', 'office365'];

/**
 * Every list of mailboxes in `locale` starts in this order: the lead mailboxes,
 * then the two Microsoft pages, which their readers use next to them. Empty for
 * a language without lead mailboxes.
 */
export function mailboxOrder(locale) {
  const lead = leadMailboxes(locale);
  return lead.length > 0 ? [...lead, ...MICROSOFT] : [];
}

/**
 * The siblings a mailbox page links first in a language with lead mailboxes, or
 * null where it keeps the ones every language has (PINNED_RELATED in
 * release.mjs). Without this /zh/connect/qq sent its reader to Terra, UOL and
 * BOL. The two Microsoft pages link back.
 */
export function leadSiblings(slug, locale) {
  const order = mailboxOrder(locale);
  if (!order.includes(slug)) return null;
  return MICROSOFT.includes(slug) ? [...MICROSOFT, ...order] : order;
}

/**
 * `list` with the entries named in `lead` first, in the order of `lead`, and
 * everything else after them as it was. Entries `lead` names and the list lacks
 * are simply not there.
 */
export function leadFirst(list, lead, key = (item) => item.slug) {
  if (!lead?.length) return list;
  const rank = new Map(lead.map((slug, i) => [slug, i]));
  const first = list.filter((item) => rank.has(key(item)));
  first.sort((a, b) => rank.get(key(a)) - rank.get(key(b)));
  return [...first, ...list.filter((item) => !rank.has(key(item)))];
}

/**
 * The home page's strip of apps with the ones `locale` leads with in front, in
 * the order of LEAD_APP_GUIDES. The visitor's own assistant (`preferred`, a
 * /docs slug) still comes before them. A brand is matched on its `id`.
 */
export function leadBrands(brands, locale, preferred = null) {
  const lead = LEAD_APP_GUIDES[locale];
  return lead ? leadFirst(brands, [...new Set([preferred, ...lead])].filter(Boolean), (b) => b.id) : brands;
}

/**
 * Links to the guides `locale` leads with, only the ones that exist.
 *
 * @param {string} locale
 * @param {ReadonlyArray<{ slug: string, name: string, shortName?: string }>} clients
 *   the registry entries with a page in `locale` (clientsForLocale)
 */
export function leadAppGuides(locale, clients) {
  const lead = LEAD_APP_GUIDES[locale] ?? [];
  const bySlug = new Map(clients.map((c) => [c.slug, c]));
  return lead.filter((slug) => bySlug.has(slug)).map((slug) => {
    const c = bySlug.get(slug);
    return { slug, name: c.shortName ?? c.name, href: `/docs/${slug}` };
  });
}
