import { NextResponse } from 'next/server';

/**
 * The Gmail data-use notice as its own page, shown before Google's consent.
 *
 * Google's Workspace API policy wants what we access, what for, and who
 * receives it in the product, immediately before the consent request. The
 * connect dialog shows it for a new connection and says so with `data_use=seen`.
 * Every other way in (Reconnect, the reconnect link an assistant hands out, the
 * phone app) reaches /auth/gmail directly, so the route shows it here.
 */
export const DATA_USE_PARAM = 'data_use';
const SEEN = 'seen';

const LOCALES = ['en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'nb', 'pt', 'zh'] as const;
type Locale = (typeof LOCALES)[number];

export function noticeLocale(acceptLanguage: string | null | undefined): Locale {
  for (const part of (acceptLanguage ?? '').toLowerCase().split(',')) {
    const code = part.trim().split(/[-;]/)[0];
    const locale = code === 'no' || code === 'nn' ? 'nb' : code;
    if ((LOCALES as readonly string[]).includes(locale)) return locale as Locale;
  }
  return 'en';
}

export function dataUseSeen(request: Request): boolean {
  return new URL(request.url).searchParams.get(DATA_USE_PARAM) === SEEN;
}

export interface GmailDataUseCopy {
  title: string;
  body: string;
  privacy: string;
  proceed: string;
  cancel: string;
}

const escape = (text: string) => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function gmailDataUseHtml(requestUrl: string, locale: string, copy: GmailDataUseCopy): string {
  const url = new URL(requestUrl);
  // Same request, marked as seen. The rest of the query (inbox, view,
  // return_to) decides where this connection goes and must survive.
  url.searchParams.set(DATA_USE_PARAM, SEEN);
  const back = url.searchParams.get('view') === 'task' ? '/dashboard/inboxes?view=task' : '/dashboard/inboxes';
  return `<!doctype html><html lang="${locale}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(copy.title)} · MCPEmails</title>
<style>body{max-width:32rem;margin:10vh auto;padding:1.5rem;font:17px/1.55 system-ui;color:#163530;background:#fff}
h1{font-size:1.5rem;line-height:1.25}a{color:inherit}
.go{display:inline-block;background:#134e43;color:#fff;text-decoration:none;border-radius:8px;padding:12px 18px;margin:8px 16px 0 0}
</style><main><p>MCPEmails</p><h1>${escape(copy.title)}</h1><p>${escape(copy.body)}</p>
<p><a href="/privacy" target="_blank" rel="noopener">${escape(copy.privacy)}</a></p>
<p><a class="go" href="${escape(url.pathname + url.search)}">${escape(copy.proceed)}</a> <a href="${back}">${escape(copy.cancel)}</a></p></main></html>`;
}

export async function gmailDataUseNotice(request: Request): Promise<NextResponse> {
  const locale = noticeLocale(request.headers.get('Accept-Language'));
  const { default: messages } = await import(`../../../messages/${locale}/dashboardChrome.json`);
  const c = messages.connect;
  return new NextResponse(gmailDataUseHtml(request.url, locale, {
    title: c.gmailOauthDataTitle,
    body: c.gmailOauthDataBody,
    privacy: c.gmailOauthDataPrivacy,
    proceed: c.connectWithGoogle,
    cancel: c.cancel,
  }), { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
  } });
}
