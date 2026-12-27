import { localePath } from '@/i18n/seo';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { getClient } from '@/lib/clients/clients.mjs';
import { getClientContent } from '@/lib/clients/content.mjs';
import { getPost, getPostLocales } from '@/lib/blog/posts';
import { guideMarkdown } from './guide.mjs';
import { MARKDOWN_HEADERS } from './markdown-paths.mjs';

const postLocales = (slug) => {
  const post = getPost(slug);
  return post ? getPostLocales(post) : ['en'];
};

/** One client setup guide as Markdown, or a 404. */
export async function guideResponse(locale, slug) {
  const client = getClient(slug);
  // getClientContent checks the registry's published locales before importing.
  const content = client && await getClientContent(locale, client.slug);
  if (!content) return new Response(null, { status: 404 });

  const canonical = localePath(locale, `/docs/${client.slug}`);
  return new Response(guideMarkdown(locale, client, content, canonical, { postLocales }), {
    headers: {
      ...MARKDOWN_HEADERS,
      'Content-Language': languageTag(locale),
      Link: `<${canonical}>; rel="canonical"`,
    },
  });
}
