/**
 * Posts written for readers of one language, with no English version.
 *
 * Every other post starts in English and may be translated. These start in the
 * language named in `onlyLocales` and exist nowhere else: they answer
 * questions people type in that language, about mailboxes and AI apps that a
 * reader elsewhere has no use for.
 *
 * What `onlyLocales` does, all from this one field:
 *   - the post is a page, a card on the blog index, a "Related guides"
 *     candidate and a sitemap entry in those languages only;
 *   - it has no hreflang for any other language, and x-default points at the
 *     first language in the list;
 *   - asking for it in another language redirects to the first one, the way a
 *     missing translation redirects to the English post.
 *
 * The text lives where translations live, in
 * translations/<slug>/<locale>.js (title, description, coverAlt, content), and
 * has to be registered in translations/index.js. The order here is the order on
 * the blog index, where these posts come before the translated ones.
 *
 * Plain .mjs with no imports, so tests read it without a bundler.
 */

const CHINESE_ONLY = Object.freeze({
  onlyLocales: Object.freeze(['zh']),
  authorId: 'asgeir',
  publishedAt: '2026-12-27T00:00:00.000Z',
  updatedAt: '2026-12-27T00:00:00.000Z',
});

/** @type {ReadonlyArray<{ slug: string, onlyLocales: readonly string[], authorId: string, publishedAt: string, updatedAt: string, cover: string, tags: string[] }>} */
export const LOCALE_ONLY_POSTS = Object.freeze([
  {
    ...CHINESE_ONLY,
    slug: 'qq-mail-ai-guide',
    cover: '/blog/cover-zh-qq-mail-ai-guide.svg',
    tags: ['Tutorial', 'Email providers', 'MCP', 'IMAP'],
  },
  {
    ...CHINESE_ONLY,
    slug: 'email-authorization-code',
    cover: '/blog/cover-zh-email-authorization-code.svg',
    tags: ['Tutorial', 'Email providers', 'Security', 'IMAP'],
  },
  {
    ...CHINESE_ONLY,
    slug: 'can-doubao-kimi-deepseek-send-email',
    cover: '/blog/cover-zh-can-doubao-kimi-deepseek-send-email.svg',
    tags: ['AI agents', 'Email', 'Connectors', 'Comparison'],
  },
  {
    ...CHINESE_ONLY,
    slug: 'agent-mailbox-explained',
    cover: '/blog/cover-zh-agent-mailbox-explained.svg',
    tags: ['AI agents', 'Email', 'Email providers', 'Comparison'],
  },
  {
    ...CHINESE_ONLY,
    slug: 'email-skill',
    cover: '/blog/cover-zh-email-skill.svg',
    tags: ['AI agents', 'MCP', 'Connectors', 'Security'],
  },
]);

/** The language a post is written in first: English, or the first of `onlyLocales`. */
export function postSourceLocale(post) {
  return post?.onlyLocales?.[0] ?? 'en';
}
