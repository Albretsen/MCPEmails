import { APP_URL } from '@/i18n/seo';
import { guideResponse } from '@/lib/llms/guide-response';
import { htmlToMarkdown } from '@/lib/llms/html-markdown.mjs';
import { markdownHref } from '@/lib/llms/markdown-pages.mjs';
import { isMarkdownPage, MARKDOWN_HEADERS } from '@/lib/llms/markdown-paths.mjs';

// Served at <page>.md through the rewrites in next.config.js.
export async function GET(request, { params }) {
  const path = `/${(await params).path.join('/')}`;
  if (!isMarkdownPage(path)) {
    const guide = /^\/docs\/([a-z0-9-]+)$/.exec(path)?.[1];
    return guide ? guideResponse('en', guide) : new Response(null, { status: 404 });
  }

  // Convert the page as an anonymous visitor gets it. On Vercel the host is
  // always our own; the request's origin is only for running locally.
  const origin = process.env.VERCEL ? APP_URL : new URL(request.url).origin;
  const page = await fetch(origin + path, {
    // Not text/html: that is what enrols a visitor in the site experiments.
    headers: { 'user-agent': 'MCPEmails-Markdown/1.0 (bot)', accept: '*/*' },
    redirect: 'manual',
    cache: 'no-store',
  });
  if (page.status !== 200) {
    return new Response(null, { status: page.status >= 500 ? 502 : 404 });
  }

  const canonical = APP_URL + path;
  const link = (href) => {
    let url;
    try { url = new URL(href, canonical); } catch { return null; }
    if (href.startsWith('#')) return null;
    if (url.origin !== APP_URL) return url.href;
    const markdown = url.hash || url.search ? null : markdownHref(url.pathname);
    return markdown ? APP_URL + markdown : url.href;
  };
  return new Response(`Web page: ${canonical}\n\n${htmlToMarkdown(await page.text(), { link })}`, {
    headers: {
      ...MARKDOWN_HEADERS,
      'Content-Language': 'en',
      Link: `<${canonical}>; rel="canonical"`,
    },
  });
}
