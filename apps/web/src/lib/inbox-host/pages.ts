import { html, page, type Html } from './html.ts';
import { docsBody, docsMeta } from './content/docs.ts';
import { homeBody, homeMeta } from './content/home.ts';
import { privacyBody, privacyMeta } from './content/privacy.ts';
import { supportBody, supportMeta } from './content/support.ts';
import { termsBody, termsMeta } from './content/terms.ts';

/** The pages anyone may read and a crawler may index. */
export const PUBLIC_PAGES = ['/', '/docs', '/privacy', '/terms', '/support'] as const;

const publicPage = (path: string, meta: { title: string; description: string }, body: () => Html) =>
  (): Response => page(body(), { ...meta, index: true, canonical: path });

export const home = publicPage('/', homeMeta, homeBody);
export const docs = publicPage('/docs', docsMeta, docsBody);
export const privacy = publicPage('/privacy', privacyMeta, privacyBody);
export const terms = publicPage('/terms', termsMeta, termsBody);
export const support = publicPage('/support', supportMeta, supportBody);

export function robots(): Response {
  const lines = ['User-agent: *', ...PUBLIC_PAGES.map((path) => `Allow: ${path}$`), 'Disallow: /'];
  return new Response(`${lines.join('\n')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}

/** One sentence and a way home, for a problem the visitor cannot act on further. */
export function failure(message: string, status: number): Response {
  return page(html`<h1>${status === 404 ? 'Page not found' : 'That did not work'}</h1>
<p>${message}</p><p><a href="/">Go to the start page</a></p>`, { title: 'MCPEmails Mailboxes', status });
}

export function notFound(): Response {
  return failure('There is no page at this address.', 404);
}
