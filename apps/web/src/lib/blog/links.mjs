import { clientGuideLocales } from '../connect/client-guides.mjs';
import { organizerPaths, organizerLocales } from '../organizer/routes.mjs';
import { VERTICALS } from '../personas/verticals.mjs';
import { providerLocales } from '../connect/providers.mjs';
import { clientLocales, getClient } from '../clients/clients.mjs';
import { PATH as LOOKUP_PATH, LOCALES as LOOKUP_LOCALES } from '../tools/email-settings-lookup.mjs';

/**
 * Locale-aware hrefs for the internal links written inside blog posts.
 *
 * Post bodies are Markdown, and their links are written once as English paths
 * ("/docs", "/blog/connect-claude-to-email"). Rendered as-is on /es/blog/...,
 * every one of them sent a Spanish reader, and the crawler, to the English
 * page: 104 translated post pages did this when it was measured on 2026-10-19.
 * Prefixing blindly would be worse, because some targets do not exist in every
 * locale (a post with no zh translation, an English-only provider page), and a
 * link to /zh/... for those is a redirect or a 404.
 *
 * So a link gets the locale prefix only when its target exists in that locale,
 * and otherwise keeps the English path. A page with no English version (a post
 * or profession page written for one language only) is linked at the language
 * it does exist in, from everywhere.
 */

const LOCALES = ['nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko'];

/** Paths outside the URL-localized marketing site: never prefixed. */
const UNLOCALIZED = /^\/(?:signup|login|dashboard|authorize|auth|api|forgot-password|reset-password|\.well-known)(?:\/|$)/;

/** Marketing pages published in English only. */
const ENGLISH_ONLY = new Set([
  '/best-email-mcp-servers',
  '/email-mcp-servers-compared',
  '/docs/providers/data',
  // Arabic copy, served under the English route only.
  '/docs/claude-email-arabic',
  // The own-domain email hub (app/[locale]/connect/custom-domain).
  '/connect/custom-domain',
]);

/**
 * Guides for AI apps that the Chinese texts link and another branch adds
 * (claude/ai-platform-pages). See isMissingGuide(). Once every one of them is
 * in the client registry, this list and that function can go.
 */
export const EXPECTED_GUIDES = Object.freeze([
  'workbuddy', 'kimi', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'qwen-code', 'trae', 'cherry-studio',
]);

/**
 * True for a link to one of those guides while the client registry has no page
 * for it in any language. The caller renders such a link as plain text, so a
 * post never sends a reader to a 404, and the link appears by itself on the day
 * the guide is registered. `localesOf(slug)` is the registry's answer.
 */
export function isMissingGuide(href, localesOf = clientLocales) {
  const slug = href.match(/^\/docs\/([^/?#]+)(?:[?#]|$)/)?.[1];
  return slug !== undefined && EXPECTED_GUIDES.includes(slug) && localesOf(slug).length === 0;
}

/**
 * Locales a marketing path exists in, or null when the path is not a localized
 * page at all (and so must be left alone). `postLocales(slug)` returns the
 * locales a blog post is translated into; posts.js owns that answer.
 */
export function pathLocales(path, { postLocales }) {
  if (UNLOCALIZED.test(path)) return null;
  // Static files (/llms.txt, /blog/cover-x.svg) are not pages.
  if (/\.[a-z0-9]+$/i.test(path)) return null;
  if (organizerPaths.includes(path)) return organizerLocales;
  if (ENGLISH_ONLY.has(path)) return ['en'];
  const vertical = path.match(/^\/for\/([^/]+)$/);
  if (vertical && Object.hasOwn(VERTICALS, vertical[1])) return VERTICALS[vertical[1]].locales;
  if (path === LOOKUP_PATH) return LOOKUP_LOCALES;
  const blog = path.match(/^\/blog\/([^/]+)$/);
  if (blog) return postLocales(blog[1]);
  const guide = path.match(/^\/connect\/([^/]+)\/([^/]+)$/);
  if (guide) return clientGuideLocales(guide[1], guide[2]);
  const provider = path.match(/^\/connect\/([^/]+)$/);
  if (provider) return providerLocales(provider[1]);
  // /docs/<client> is a dynamic segment beside the static /docs pages.
  const client = path.match(/^\/docs\/([^/]+)$/);
  if (client && getClient(client[1])) return clientLocales(client[1]);
  // Everything else under app/[locale] (home, /docs, /pricing, /connect, ...)
  // is published in every locale.
  return ['en', ...LOCALES];
}

/** `href` as it should appear on a page in `locale`. */
export function localizeHref(href, locale, { postLocales }) {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const cut = href.search(/[?#]/);
  const path = cut === -1 ? href : href.slice(0, cut);
  const suffix = cut === -1 ? '' : href.slice(cut);
  // Already prefixed by the author.
  if (LOCALES.some((l) => path === `/${l}` || path.startsWith(`/${l}/`))) return href;
  const locales = pathLocales(path, { postLocales });
  // Not a localized page, or a path nothing is known about: as written.
  if (!locales?.length) return href;
  const target = locales.includes(locale) ? locale : locales.includes('en') ? 'en' : locales[0];
  return target === 'en' ? href : `/${target}${path === '/' ? '' : path}${suffix}`;
}

/**
 * Where a line of the mailbox block on /docs/chatgpt points (`mailboxes` in
 * src/lib/clients/content/<locale>/chatgpt.json; the hrefs are the same in
 * every language). /connect/<provider>/chatgpt exists in few languages. In the
 * others the provider page has the same steps in its ChatGPT section, so the
 * reader goes there and not to the English guide.
 */
export function mailboxHref(href, locale, options) {
  const local = localizeHref(href, locale, options);
  const page = local === href && locale !== 'en' && /^(\/connect\/[^/]+)\/chatgpt$/.exec(href)?.[1];
  const provider = page && localizeHref(page, locale, options);
  return provider && provider !== page ? `${provider}#chatgpt` : local;
}
