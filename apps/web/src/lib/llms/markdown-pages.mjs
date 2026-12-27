import { guidePath } from './guide.mjs';
import { CLIENTS } from '../clients/clients.mjs';
import { isMarkdownPage } from './markdown-paths.mjs';

const GUIDES = new Set(CLIENTS.map((c) => c.slug));

/** The Markdown address of an English page, or null when it has none. */
export function markdownHref(path) {
  if (isMarkdownPage(path)) return `${path}.md`;
  const slug = /^\/docs\/([a-z0-9-]+)$/.exec(path)?.[1];
  return slug && GUIDES.has(slug) ? guidePath('en', slug) : null;
}
