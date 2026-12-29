import { localeFromAcceptLanguage } from '@/i18n/language-tags.mjs';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { APP_STORE_URL, GOOGLE_PLAY_URL, phonePlatform, storeLabels, storesReach } from '@/lib/store-links.mjs';
import { phoneCopy } from '../../components/phone/phone-copy.mjs';

// The scanner chooses the store, never the device that displayed the QR.
// No account, query parameters, session handoff or caller-provided destination.
export function GET(request) {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  const available = storesReach(countryFromHeaders(request.headers));
  const platform = phonePlatform(request.headers.get('user-agent') ?? '');
  if (available && platform !== 'desktop') {
    headers.set('Location', platform === 'ios' ? APP_STORE_URL : GOOGLE_PLAY_URL);
    return new Response(null, { status: 302, headers });
  }

  // Desktop-mode iPads and some scanners hide their OS. Provide accessible
  // links without loading the dashboard, requiring JavaScript or scanning again.
  const locale = localeFromAcceptLanguage(request.headers.get('accept-language')) ?? 'en';
  const labels = storeLabels[locale];
  const copy = phoneCopy[locale];
  headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(`<!doctype html><html lang="${languageTag(locale)}">
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>MCPEmails</title>
    <style>
      body { font: 17px/1.5 system-ui, sans-serif; color: #132640; margin: 10vh auto; max-width: 24rem; padding: 24px }
      h1 { font-size: 24px; margin: 8px 0 24px }
      a { display: block; padding: 14px 0; color: #1351ac; text-underline-offset: 3px }
    </style>
    <main><img src="/apple-touch-icon.png" width="56" height="56" alt=""><h1>MCPEmails</h1>
    ${available ? `<a href="${APP_STORE_URL}">${labels[0]}</a><a href="${GOOGLE_PLAY_URL}">${labels[1]}</a>` : `<p>${copy.unavailable}</p>`}
    </main></html>`, { headers });
}
