import { localeFromAcceptLanguage } from '@/i18n/language-tags.mjs';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { managedStagingReady } from '@/lib/env/app-env';
import { phonePlatform, storesReach } from '@/lib/store-links.mjs';
import { setupOrigin, setupPaths } from '../../../public/phone/setup-fallback.mjs';
import { fallbackCopy } from '../fallback-copy.mjs';

export const dynamic = 'force-dynamic';

// The OS opens the associated app before any request here. If the browser
// handles the tap instead, keep the original tab and offer a way back.
// No dashboard shell, analytics or third-party code on the fragment page.
export function GET(request) {
  const url = new URL(request.url);
  const host = request.headers.get('host');
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Frame-Options': 'DENY',
  });
  if (!managedStagingReady() || url.origin !== setupOrigin ||
      (host && host.toLowerCase() !== url.host) || url.search || !setupPaths.includes(url.pathname)) {
    return new Response(null, { status: 404, headers });
  }
  const locale = localeFromAcceptLanguage(request.headers.get('accept-language')) ?? 'en';
  const [title, hint, back, installed, launch] = fallbackCopy[locale];
  const platform = storesReach(countryFromHeaders(request.headers))
    ? phonePlatform(request.headers.get('user-agent') ?? '') : 'desktop';
  const header = request.headers.get('x-nonce');
  const nonce = header && /^[A-Za-z0-9+/]{22}==$/.test(header) ? header : '';
  headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(`<!doctype html><html lang="${languageTag(locale)}">
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>MCPEmails</title>
    <style nonce="${nonce}">
      body { font: 17px/1.5 system-ui, sans-serif; color: #132640; margin: 9vh auto; max-width: 24rem; padding: 24px }
      h1 { font-size: 26px; line-height: 1.2; margin: 18px 0 12px; text-wrap: balance }
      p { color: #43556c; margin: 0 0 24px }
      a, summary { display: block; padding: 13px 0; cursor: pointer; color: #1351ac; text-underline-offset: 3px }
      summary { display: list-item; font-size: 15px }
      main > a { background: #1351ac; color: white; border-radius: 12px; text-decoration: none; text-align: center; font-weight: 600; margin-bottom: 12px }
    </style>
    <main><img src="/apple-touch-icon.png" width="56" height="56" alt="MCPEmails">
      <h1>${title}</h1><p>${hint}</p>
      <a rel="noreferrer" href="https://staging.mcpemails.com/dashboard">${back}</a>
      <details hidden><summary>${installed}</summary><a rel="noreferrer">${launch}</a></details>
    </main>
    ${nonce ? `<script type="module" nonce="${nonce}">
      import { prepareFallback } from '/phone/setup-fallback.mjs';
      prepareFallback(window, '${platform}');
    </script>` : ''}
    </html>`, { headers });
}
