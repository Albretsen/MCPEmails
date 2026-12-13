import { localePath } from '@/i18n/seo';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { getClient } from '@/lib/clients/clients.mjs';
import { getClientContent } from '@/lib/clients/content.mjs';
import { guideMarkdown } from '@/lib/llms/guide.mjs';

export async function GET(_request, { params }) {
  const { lang, file } = await params;
  const client = file.endsWith('.md') && getClient(file.slice(0, -3));
  // getClientContent checks the registry's published locales before importing.
  const content = client && await getClientContent(lang, client.slug);
  if (!content) return new Response(null, { status: 404 });

  const canonical = localePath(lang, `/docs/${client.slug}`);
  return new Response(guideMarkdown(lang, client, content, canonical), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Language': languageTag(lang),
      'Cache-Control': 'public, max-age=3600',
      Link: `<${canonical}>; rel="canonical"`,
    },
  });
}
