import { DIRECT_ORIGIN, directIngress } from '@/lib/deploy/direct-staging';
import createMiddleware from 'next-intl/middleware';
import { signedInDashboardRedirect, updateSession } from '@/lib/supabase/middleware';
import { isSignedInHomeCandidate } from '@/lib/home-redirect';
import { isKioskPath, kioskUrlRedirect, refreshKioskCookie } from '@/lib/admin/kiosk-cookie';
import { buildContentSecurityPolicy, generateNonce } from '@/lib/csp';
import { AIR_COOKIE, automaticAirCookie } from '@/lib/experiments/air-preference';
import { SUBJECT_COOKIE, SUBJECT_HEADER } from '@/lib/experiments/constants';
import { cookielessSubjectId, expireLegacySubjectCookie } from '@/lib/experiments/cookieless-subject';
import { routing } from '@/i18n/routing';
import { GUIDE_ROUTES } from '@/lib/invoices/landing.mjs';
import {
  AI_CLIENT_COOKIE, AI_CLIENT_HEADER, aiClientFromRequest, normalizeAiClient, serializeAiClientCookie,
} from '@/lib/clients/preferred.mjs';
import { NextRequest, NextResponse } from 'next/server';

const DEFAULT_LOCALE_PREFIX = new RegExp(`^/${routing.defaultLocale}(?:/|$)`);

/** next-intl's temporary redirect off the default-locale prefix, made permanent. */
function permanentDefaultLocaleRedirect(request: NextRequest, response: NextResponse): NextResponse {
  if (response.status !== 307 || !DEFAULT_LOCALE_PREFIX.test(request.nextUrl.pathname)) return response;
  const location = response.headers.get('location');
  if (!location) return response;
  return NextResponse.redirect(new URL(location, request.url), 308);
}

/**
 * Next.js proxy entry point (formerly middleware.ts; renamed in Next.js 16).
 * Composes two concerns:
 *
 *  - next-intl handles locale negotiation and prefixing for the public
 *    marketing routes (URL-based locale). Its hreflang `Link:` header is off
 *    (alternateLinks: false in src/i18n/routing.ts); pages declare hreflang in
 *    their own <link rel="alternate"> tags.
 *  - updateSession refreshes the Supabase session cookie and guards protected
 *    routes for everything else (dashboard, auth, api).
 *
 * The authenticated app and auth screens are NOT URL-localized (they use a
 * client-side locale from localStorage); they must keep their exact existing
 * Supabase behaviour, including the OAuth callback and API routes.
 */
const intlMiddleware = createMiddleware(routing);

/**
 * Public marketing pages that are localized via URL (next-intl handles these).
 * Everything NOT in this set (dashboard, auth screens, OAuth callbacks, API)
 * goes to Supabase updateSession with its existing behaviour fully intact.
 */
const MARKETING_PATHS = new Set([
  '/calendar',
  '/contacts',
  '/',
  '/pricing',
  '/blog',
  '/changelog',
  '/privacy',
  '/terms',
  '/security',
  '/self-hosting',
  // Public status page. Without this entry the path falls through to the
  // Supabase session branch instead of the next-intl rewrite and 404s, which
  // is a poor look for the one page people open when something is wrong.
  '/status',
  '/about',
  '/native-connectors-vs-mcp',
  // The free IMAP/SMTP settings lookup. en, nb, es, fr and de; the route
  // itself 404s zh, which has no content file.
  '/tools/email-settings-lookup',
  // The ranked field of email MCP servers. English only, so it is a flat entry
  // rather than a prefix; the route itself 404s the other locales.
  '/best-email-mcp-servers',
  // The slug that page used until 12 September 2026. Still listed because the
  // route is now a 308 stub, and a path missing from this set never reaches its
  // own route at all: it falls through to the Supabase branch and 404s.
  '/email-mcp-servers-compared',
  '/for/founders',
  '/for/business',
  '/invoice-collection',
  ...GUIDE_ROUTES.map(({ path }) => path),
  // Keep in sync with src/lib/personas/verticals.mjs (verticals.test.mjs).
  '/for/law-firms',
  '/for/real-estate',
  '/for/teams',
  '/for/agencies',
  '/for/customer-support',
  '/for/ecommerce',
  '/for/accountants',
  // The developer landing page. Its guide lives under /docs/, which the
  // prefix rule below already covers.
  '/developers',
  // Help & support: the public help center and contact form.
  '/help',
  // The public cancellation and withdrawal form, and the withdrawal notice.
  // Both must open without a login (§312k BGB, Directive (EU) 2023/2673).
  '/cancel',
  '/withdrawal',
  // The Data Processing Agreement. Part of the terms, so public like them.
  '/dpa',
  // The trust summary for business buyers (MCPE-14).
  '/trust',
  // The optional cancel reason, opened from the post-cancel email by a signed
  // link (no login). noindex; the page itself never writes on GET.
  '/billing/feedback',
]);

function isLocalizedRoute(pathname: string): boolean {
  // Strip a leading locale segment (e.g. /nb/pricing -> /pricing, /nb -> /).
  let path = pathname;
  for (const locale of routing.locales) {
    if (path === `/${locale}`) {
      path = '/';
      break;
    }
    if (path.startsWith(`/${locale}/`)) {
      path = path.slice(`/${locale}`.length);
      break;
    }
  }
  // Normalize a trailing slash (but keep root '/').
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  // Blog has dynamic post slugs (/blog/<slug>) on top of the index.
  if (path === '/blog' || path.startsWith('/blog/')) return true;
  // Provider landing pages are a dynamic segment (/connect/<provider>).
  if (path === '/connect' || path.startsWith('/connect/')) return true;
  // Docs is a prefix, not a list. It holds the hand-written index, the
  // provider compatibility matrix, the per-client setup hub at /docs/clients
  // and one dynamic page per MCP client (/docs/<client>). Enumerating those by
  // hand here is how /docs/providers came to be a separate entry, and a page
  // missing from this list does not render a 404 from its own route: it falls
  // through to the Supabase branch, which never rewrites it to the localized
  // route at all. That failure looks like a routing bug rather than a missing
  // allow-list entry, which is an expensive thing to debug twice.
  if (path === '/docs' || path.startsWith('/docs/')) return true;
  return MARKETING_PATHS.has(path);
}

/**
 * Cache policy for the public marketing pages.
 *
 * This used to read `public, max-age=0, s-maxage=3600,
 * stale-while-revalidate=86400, must-revalidate`, aiming to let Vercel's CDN
 * serve each locale's HTML for an hour instead of re-running the function on
 * every crawl. Two things are now known about that:
 *
 *  1. It never took effect. Checked against production on 2026-08-30: `/` and
 *     `/pricing` both come back `cache-control: private, no-cache, no-store,
 *     max-age=0, must-revalidate` with `x-vercel-cache: MISS` on every repeat
 *     request. Next.js writes its own header for a dynamically rendered route
 *     after the proxy has run, and it wins. So removing the s-maxage costs
 *     nothing that was actually happening.
 *
 *  2. It is now actively unsafe. Every HTML response carries a per-request CSP
 *     nonce (see the default export below), and the middleware re-issues that
 *     header on every request — including a request the CDN answers from cache.
 *     A shared cache would therefore pair hour-old HTML, whose script tags
 *     carry nonce A, with a freshly generated header demanding nonce B. Every
 *     inline framework script would be blocked and the entire marketing site
 *     would render blank, for everyone, until the cache expired.
 *
 * `private` is what makes those two mutually exclusive things safe: browsers
 * may reuse the response for the visitor who received it (whose nonce it
 * matches), shared caches may not touch it at all.
 *
 * If edge caching of marketing HTML is worth revisiting, the fix is NOT to put
 * s-maxage back. It is to make these routes genuinely static — today nothing
 * under app/[locale] is prerendered, despite generateStaticParams() and
 * setRequestLocale(), because the shared root layout awaits getLocale() above
 * the [locale] segment and forces a dynamic render — and then serve the static
 * ones under a separate, nonce-free policy.
 */
const MARKETING_CACHE_CONTROL = 'private, max-age=0, must-revalidate';

// Routing middleware is distributed globally even with a Stockholm default.
// Use the execution region supplied by Vercel, never a visitor header or IP.
// https://vercel.com/docs/regions (EU member states only, December 2026)
const EU_REGIONS = new Set(['arn1', 'cdg1', 'dub1', 'fra1']);

// Standalone Next compares middleware rewrites against the listener URL.
// Sending the public origin back through nginx turns the internal /en rewrite
// into a second browser-style request, which redirects straight back to /.
// Keep Location headers public and change only same-site internal rewrites.
async function standaloneRequest(request: NextRequest, url: URL) {
  const response = await handleRequest(new NextRequest(url, request));
  const rewrite = response.headers.get('x-middleware-rewrite');
  if (rewrite) {
    const destination = new URL(rewrite, url);
    if (destination.origin !== url.origin) return new NextResponse(null, { status: 502 });
    const internal = new URL(request.url);
    internal.pathname = destination.pathname;
    internal.search = destination.search;
    response.headers.set('x-middleware-rewrite', internal.href);
  }
  return response;
}

export default async function proxy(request: NextRequest) {
  const staging = process.env.NEXT_PUBLIC_APP_ENV === 'staging' || process.env.APP_ENV === 'staging';
  if (process.env.EU_DIRECT_STAGING === '1') {
    if (!directIngress(request.headers)) {
      return new NextResponse('Direct staging unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    const url = new URL(request.nextUrl.pathname + request.nextUrl.search, DIRECT_ORIGIN);
    if (url.origin !== DIRECT_ORIGIN) return new NextResponse(null, { status: 400 });
    const response = await standaloneRequest(request, url);
    response.headers.set('x-staging-proxy-region', 'direct-de');
    return response;
  }
  if (process.env.EU_SELF_HOSTED === '1') {
    const origin = process.env.NEXT_PUBLIC_APP_URL;
    if (!staging || process.env.APP_ENV !== 'staging' || process.env.NEXT_PUBLIC_APP_ENV !== 'staging' ||
        process.env.VERCEL || process.env.VERCEL_REGION ||
        (origin !== 'https://localhost:18443' && origin !== 'https://eu-staging.mcpemails.com') ||
        origin !== process.env.NEXT_PUBLIC_SUPABASE_URL ||
        request.headers.get('host') !== new URL(origin).host || request.headers.get('x-forwarded-proto') !== 'https') {
      return new NextResponse('Isolated staging is unavailable.', { status: 503 });
    }
    // The direct TLS listener preserves Host. Standalone Next may otherwise
    // build redirects against its private container name and port.
    const url = new URL(request.nextUrl.pathname + request.nextUrl.search, origin);
    if (url.origin !== origin) return new NextResponse(null, { status: 400 });
    return standaloneRequest(request, url);
  }
  if (!staging) return handleRequest(request);

  const region = process.env.VERCEL_REGION || 'unknown';
  const response = EU_REGIONS.has(region)
    ? await handleRequest(request)
    : await outsideEu(request);
  response.headers.set('x-staging-proxy-region', region);
  return response;
}

async function outsideEu(request: NextRequest): Promise<NextResponse> {
  const { pathname, origin } = request.nextUrl;
  const read = request.method === 'GET' || request.method === 'HEAD';

  // No session is needed for the public CI probe. The two webhook handlers
  // verify their own signatures on the untouched body in Stockholm. Requests
  // with cookies never take this path. Leave internal jobs and APIs guarded.
  if ((read && pathname === '/api/automations/preview/health') ||
      (request.method === 'POST' && (pathname === '/api/stripe/webhook' || pathname === '/api/webhooks/resend'))) {
    if (!request.nextUrl.search && !request.headers.has('cookie') &&
        !request.headers.has('authorization') && !request.headers.has('proxy-authorization')) {
      return NextResponse.next();
    }
  }

  if (read && isLocalizedRoute(pathname)) {
    // Render a public page only. No visitor cookies, OAuth parameters,
    // authorization headers, signed-in redirect or experiment assignment.
    const page = new NextRequest(origin + pathname, { method: request.method });
    const nonce = generateNonce();
    const csp = await buildContentSecurityPolicy(nonce, pathname);
    page.headers.set('content-security-policy', csp);
    page.headers.set('x-nonce', nonce);
    const response = permanentDefaultLocaleRedirect(page, intlMiddleware(page));
    response.headers.set('Content-Security-Policy', csp);
    response.headers.set('Cache-Control', MARKETING_CACHE_CONTROL);
    response.headers.delete('set-cookie');
    return response;
  }

  return new NextResponse('This staging session requires an EU server. Please try again later.', {
    status: 503,
    headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '60' },
  });
}

async function handleRequest(request: NextRequest) {
  // Only the staging rewrite may enter the localized Air preview. The public
  // /lab URL keeps its existing experiment and analytics exclusions.
  if (process.env.APP_ENV === 'staging' && request.nextUrl.pathname === '/en/lab/air-final') {
    return new NextResponse(null, { status: 404 });
  }
  // A fresh nonce per request, and the policy built around it. src/lib/csp.ts
  // documents what the policy allows, why 'unsafe-inline' had to leave
  // `script-src`, and what was deliberately left alone (`style-src`).
  const nonce = generateNonce();
  const csp = await buildContentSecurityPolicy(nonce, request.nextUrl.pathname);

  // Next.js does not offer an API for handing it a nonce. It re-parses the CSP
  // off the INCOMING REQUEST and takes the first 'nonce-…' it finds in
  // `script-src` — see parseRequestHeaders() → getScriptNonceFromHeader() in
  // next/dist/server/app-render/. That is the whole mechanism by which the
  // framework's own inline bootstrap and RSC flight scripts
  // (`self.__next_f.push(...)`, one per response) end up with a matching nonce
  // attribute, with no app code involved.
  //
  // Mutating request.headers is what makes it visible to the render: both
  // branches below hand this same object to NextResponse.next({ request }) /
  // rewrite({ request }) — next-intl copies `new Headers(request.headers)`,
  // updateSession passes the request straight through — and Next serialises
  // every one of those headers into x-middleware-request-* for the server to
  // replay onto the request it renders. Set it before either branch runs.
  //
  // If this ever stops working the symptom is unmissable rather than subtle:
  // the inline scripts render without a nonce, the browser blocks all of them,
  // and every page arrives as unhydrated HTML with a wall of CSP errors.
  request.headers.set('content-security-policy', csp);
  // Nothing reads this today. It is the documented escape hatch for a Server
  // Component that has to nonce an inline script of its own:
  // `(await headers()).get('x-nonce')`. Know before reaching for it that
  // reading headers() opts that route into dynamic rendering permanently.
  request.headers.set('x-nonce', nonce);

  // The staging lab is a manual comparison, never an experiment assignment.
  // Include scripts, geo lookup and prefetches triggered by this preview.
  // This flag only suppresses analytics. All normal route/session checks run.
  const lab = process.env.APP_ENV === 'staging' && (
    /^\/lab(?:\/|$)/.test(request.nextUrl.pathname) ||
    (request.headers.get('sec-fetch-mode') !== 'navigate' &&
      /^https?:\/\/[^/]+\/lab(?:[/?]|$)/.test(request.headers.get('referer') ?? ''))
  );
  request.headers.delete(SUBJECT_HEADER);
  const subjectId = lab ? null : await cookielessSubjectId(request.headers, process.env.EXPERIMENT_SUBJECT_SECRET);
  if (subjectId) request.headers.set(SUBJECT_HEADER, subjectId);
  const hadLegacySubjectCookie = request.cookies.get(SUBJECT_COOKIE) !== undefined;

  // The visitor's AI assistant (src/lib/clients/preferred.mjs), on marketing
  // pages only. Same mechanism as the subject id: a request header for the
  // render happening now, a cookie for the next page views. Only an AI signal
  // on THIS request sets either; a later direct or search visit never clears
  // an earlier one, and a newer AI signal replaces it. An incoming header is
  // dropped first so only the proxy can set it.
  request.headers.delete(AI_CLIENT_HEADER);
  let aiClientCookie: string | null = null;
  if (isLocalizedRoute(request.nextUrl.pathname)) {
    const aiClient = aiClientFromRequest(request.nextUrl, request.headers.get('referer'));
    if (aiClient && !lab) {
      request.headers.set(AI_CLIENT_HEADER, aiClient);
      if (normalizeAiClient(request.cookies.get(AI_CLIENT_COOKIE)?.value) !== aiClient) {
        aiClientCookie = serializeAiClientCookie(aiClient, request.nextUrl.protocol === 'https:');
      }
    }
  }

  // Forward the same signed value to the first render and the browser.
  // The render still checks the live experiment and excludes signed-in traffic.
  const path = request.nextUrl.pathname;
  const airCookie = isLocalizedRoute(path) || path === '/signup' || path === '/login'
    ? automaticAirCookie(request.method, request.headers, request.cookies.get(AIR_COOKIE)?.value)
    : null;
  if (airCookie) request.cookies.set(AIR_COOKIE, airCookie.split(';')[0].split('=')[1]);
  const response = await routeRequest(request);
  if (airCookie && response.status === 200) response.headers.append('set-cookie', airCookie);

  // The policy the browser enforces. It has to carry the same nonce as the
  // markup that was just rendered, which is why this header cannot live in
  // next.config.js or vercel.json any more: a static header cannot know it.
  response.headers.set('Content-Security-Policy', csp);

  if (hadLegacySubjectCookie) {
    response.headers.append('set-cookie', expireLegacySubjectCookie(SUBJECT_COOKIE, request.nextUrl.protocol === 'https:'));
  }
  if (aiClientCookie) response.headers.append('set-cookie', aiClientCookie);
  return response;
}

/**
 * The original routing decision, unchanged. Kept as a separate function purely
 * so the CSP wrapper above cannot get tangled up in it — this file has silently
 * disabled the dashboard auth guard once before, and every path through here
 * still ends in exactly one of signedInDashboardRedirect / intlMiddleware /
 * kioskUrlRedirect / updateSession.
 */
async function routeRequest(request: NextRequest) {
  // A signed-in visitor opening the homepage from outside the site (typed URL,
  // bookmark, search result) goes to the dashboard. One who clicked through
  // from another page on the site still gets the homepage. The cheap checks
  // run first so only requests carrying an auth cookie pay for getUser().
  if (
    isSignedInHomeCandidate({
      method: request.method,
      url: request.nextUrl,
      headers: request.headers,
      cookieNames: request.cookies.getAll().map((c) => c.name),
    })
  ) {
    const redirect = await signedInDashboardRedirect(request);
    if (redirect) return redirect;
  }

  if (isLocalizedRoute(request.nextUrl.pathname)) {
    let response = intlMiddleware(request);
    // With localePrefix 'as-needed', next-intl answers /en and /en/<path> with
    // a 307 to the unprefixed URL. That redirect never changes, so it is a
    // permanent one (308), the same as http to https and www to the apex.
    response = permanentDefaultLocaleRedirect(request, response);
    response.headers.set('Cache-Control', MARKETING_CACHE_CONTROL);
    // next-intl sets a NEXT_LOCALE cookie on every response. With
    // localeDetection disabled the locale is fully URL-determined, so the
    // cookie is dead weight on every marketing response. Drop it. (This was
    // originally here because Vercel's CDN refuses to cache anything carrying
    // Set-Cookie; that reason is gone with the s-maxage above, but sending an
    // unused cookie to every anonymous visitor is still worth not doing.
    // Marketing routes never run Supabase updateSession, so no auth/session
    // cookie is at stake.)
    //
    // The strip stays this broad on purpose. The one cookie these responses
    // are allowed to carry, the experiments subject id, is appended by the
    // caller AFTER this function returns, so nothing that gets set in here can
    // survive by accident.
    response.headers.delete('set-cookie');
    return response;
  }

  // The wall-mounted growth board and its deploy-version poll. A `?k=` shared
  // secret is exchanged here for an HttpOnly cookie and then dropped from the
  // URL, so the token stops being written into Vercel's access logs, into any
  // proxy in the path and into the Pi's browser history on every one of the
  // ~105,000 requests that display makes a year. Audit finding F-06; the full
  // reasoning, including why the redirect waits for the browser to prove it
  // kept the cookie, is in src/lib/admin/kiosk-cookie.ts.
  //
  // The redirect is checked BEFORE updateSession because there is no session to
  // refresh on it. None of this is load-bearing for authorisation: the page and
  // the version route both call requireKioskAccess() themselves, which re-checks
  // the cookie server side. What happens here only decides what ends up in a URL.
  const kiosk = isKioskPath(request.nextUrl.pathname);
  if (kiosk) {
    const redirect = await kioskUrlRedirect(request);
    if (redirect) return redirect;
  }

  // A regular login supersedes the short-lived browser handoff. Drop it
  // permanently so that logging out cannot resurrect the mobile session.
  const bridge = request.cookies.get('__Host-mcpe-browser') !== undefined;
  const superseded = bridge && request.cookies.getAll().some(c => /^sb-.*-auth-token(\.\d+)?$/.test(c.name));
  if (bridge && !superseded) {
    const { applyBrowserGrant } = await import('@/lib/mobile/browser');
    await applyBrowserGrant(request);
  }
  const response = await updateSession(request);
  if (superseded) response.cookies.set('__Host-mcpe-browser', '', {
    secure: true, httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0,
  });

  // Issue the cookie on a `?k=` bootstrap, and slide its expiry forward on
  // every request after that. The display cannot be logged back in by hand (no
  // keyboard, and SSH to it does not work from the maintainer's machine), so
  // its credential must never be allowed to age out under a running board.
  if (kiosk) await refreshKioskCookie(request, response);

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths EXCEPT:
     *  - _next/static  (static files)
     *  - _next/image   (image optimisation endpoint)
     *  - favicon.ico
     *  - common image/font extensions
     *  - video and caption files (fetched with Range requests; running the
     *    auth round trip on each byte-range request is pure latency for no
     *    decision)
     *  - machine routes, which no browser session ever drives and which read
     *    nothing this proxy produces (no nonce, no subject id, no locale, no
     *    refreshed Supabase session). Running the proxy on them minted a
     *    visitor-id Set-Cookie and a Supabase getUser round trip on every MCP
     *    call: ~1.18M of 1.24M proxy runs a week (measured 2026-10-20).
     *      api/mcp                       Bearer key or OAuth token only
     *      api/mcp/server-card           public discovery document
     *      api/oauth/token|register|revoke|userinfo
     *                                    client credentials / Bearer only.
     *                                    api/oauth/authorize is NOT excluded:
     *                                    the consent POST reads the session.
     *      .well-known/*                 static discovery documents
     *      sitemap.xml, robots.txt, llms.txt, public Markdown guides, opengraph-image
     *      u/<token>                     the chat checkout link
     *                                    (app/u/[token]/route.ts). It must
     *                                    never set a cookie, and this proxy
     *                                    would add the visitor-id cookie and
     *                                    could refresh a Supabase session on
     *                                    the way out. It renders no HTML, so
     *                                    it needs no nonce either.
     *      api/internal/legacy-tls       the edge functions' WebSocket TLS
     *                                    bridge (HMAC in the query string,
     *                                    no session, no cookies)
     *    None of these is a protected path in updateSession, so the dashboard
     *    guard is untouched by this list.
     */
    '/((?!_next/static|_next/image|favicon\\.ico|api/mcp/?$|api/mcp/server-card/?$|api/internal/legacy-tls/?$|u/[^/]+/?$|api/oauth/(?:token|register|revoke|userinfo)/?$|\\.well-known/|llms\\.txt$|data/guides/[^/]+/[^/]+\\.md$|sitemap\\.xml$|robots\\.txt$|opengraph-image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff|woff2|ttf|otf|mp4|webm|mov|vtt)$).*)',
  ],
};
