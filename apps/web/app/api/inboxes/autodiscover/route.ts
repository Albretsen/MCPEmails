import { NextRequest, NextResponse, after } from 'next/server';
import { Resolver } from 'node:dns/promises';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { logAutofillLookup } from '@/lib/email-providers/autofill-log';
import {
  autodiscoverMail,
  isPublicMailDomain,
  normalizeDomain,
  type AutodiscoverResult,
  type MxRecord,
  type SrvRecord,
} from '@/lib/email-providers/autodiscover';
import { findServersWithin } from '@/lib/email-providers/server-finder-node';

/**
 * dns/promises, so this handler must run on the Node runtime. Declared rather
 * than assumed: an edge runtime has no resolver at all and the failure would
 * be a build-time module error, not a bad answer.
 */
export const runtime = 'nodejs';

/**
 * Every lookup here is capped. The form runs this while the user is still
 * typing, so a domain with a black-holed nameserver must cost a second and
 * then be forgotten, not hold a function open for the resolver's default
 * retry schedule (5s per try, four tries).
 */
const DNS_TIMEOUT_MS = 2000;
const ISPDB_TIMEOUT_MS = 2500;
/** Asking the domain's own servers, which only runs when nothing else answered. */
const FINDER_TIMEOUT_MS = 5000;
/** Ceiling on the whole thing, so no single request can outlive the typing. */
const TOTAL_TIMEOUT_MS = 7500;

/**
 * Per-domain memo, in the function's own memory.
 *
 * The client debounces, but a person types their address, tabs away, tabs
 * back, corrects a character and tabs away again, and each of those is another
 * request for the same domain. Without this, one address is four sets of DNS
 * queries. It is per-instance and therefore not a real cache; it does not need
 * to be, because the thing it is protecting against is one user repeating
 * themselves within a minute or two.
 *
 * Negative answers are cached for a much shorter time than positive ones: a
 * domain that has no mail records today may be one the user is in the middle
 * of setting up, and a ten-minute memory of "nothing here" would outlast the
 * fix.
 */
const CACHE_TTL_HIT_MS = 10 * 60 * 1000;
const CACHE_TTL_MISS_MS = 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const cache = new Map<string, { expires: number; value: AutodiscoverResult }>();

function cacheGet(domain: string): { value: AutodiscoverResult } | null {
  const entry = cache.get(domain);
  if (!entry) return null;
  if (entry.expires < Date.now()) {
    cache.delete(domain);
    return null;
  }
  return { value: entry.value };
}

function cacheSet(domain: string, value: AutodiscoverResult): void {
  // Plain FIFO eviction on a Map, which preserves insertion order. There is no
  // hit-rate case worth an LRU here: the working set is one domain per user
  // per minute.
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(domain, { expires: Date.now() + (value.settings || value.hint ? CACHE_TTL_HIT_MS : CACHE_TTL_MISS_MS), value });
}

/** Resolve, but never for longer than `ms`, and never by throwing. */
function withTimeout<T>(work: Promise<T>, ms: number, fallback: T, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => { onTimeout?.(); resolve(fallback); }, ms);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(fallback); }
    );
  });
}

/**
 * A resolver with its own short budget, rather than the process-wide default.
 * `tries: 1` on top of the timeout: a retry against a nameserver that did not
 * answer the first time is time spent on a domain that is not going to answer.
 */
function makeResolver(): Resolver {
  return new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
}

/**
 * POST /api/inboxes/autodiscover
 *
 * Body: { domain: "example.com" }
 * 200:  { found: true, settings: {...} } | { found: false }
 *
 * Takes a DOMAIN, never an address. The local part is of no use to any lookup
 * here, and not sending it means a mailbox name never reaches this log line.
 *
 * Authenticated and rate limited, both because of what it is rather than what
 * it returns: an unauthenticated endpoint that performs four DNS queries and
 * an outbound HTTPS request per call, on a name the caller chooses, is a
 * traffic amplifier pointed at whoever the caller names. It answers nothing a
 * signed-in user could not learn with `dig`, so the point of the auth check is
 * to make the amplification attributable, and of the rate limit to make it
 * small.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  // 60 lookups per 10 minutes per user. A person connecting one mailbox makes
  // a handful even with a lot of retyping, and the client memoises the answer
  // for the address it is looking at.
  const limited = await checkRateLimit(`autodiscover:${user.id}`, 60, 10 * 60 * 1000);
  if (limited) {
    return NextResponse.json(
      { error: 'Too many lookups. Please try again shortly.', error_code: 'rate_limited' },
      { status: 429 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.', error_code: 'bad_request' }, { status: 400 });
  }

  const domain = normalizeDomain(body.domain);
  // Refused before any lookup: this is the check that keeps the resolver
  // pointed at the public internet. See isPublicMailDomain for what it rules
  // out and why.
  if (!isPublicMailDomain(domain)) {
    return NextResponse.json({ error: 'Not a valid mail domain.', error_code: 'domain_invalid' }, { status: 400 });
  }

  // Every answer is logged per user, cached or not: the hit rate is about what
  // the user saw, and the memo is shared across users.
  // A hint (Microsoft 365, a security gateway, a per-account host) is logged
  // as source none with the hint in `kind`, which the table already has.
  const logAnswer = ({ settings, hint }: AutodiscoverResult, timedOut = false, tookMs?: number) =>
    after(() => logAutofillLookup(createServiceRoleClient, user.id, {
      surface: 'connect_modal',
      domain,
      source: settings?.source ?? (timedOut ? 'timeout' : 'none'),
      kind: settings ? null : hint ? (hint.kind === 'microsoft365' ? hint.kind : `${hint.kind}:${hint.id}`) : null,
      imapHost: settings?.imapHost,
      smtpHost: settings?.smtpHost,
      tookMs,
    }));
  /**
   * `hint` rides along only with found: false. It says why there are no
   * settings, so the form can say what to do instead (mx-hints.ts).
   */
  const answer = ({ settings, hint }: AutodiscoverResult) =>
    settings ? { found: true, settings } : hint ? { found: false, hint } : { found: false };

  const cached = cacheGet(domain);
  if (cached) {
    logAnswer(cached.value);
    return NextResponse.json(
      answer(cached.value),
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const resolver = makeResolver();

  let timedOut = false;
  const started = Date.now();
  const result = await withTimeout<AutodiscoverResult>(
    autodiscoverMail(domain, {
      resolveSrv: async (name) => (await resolver.resolveSrv(name)) as SrvRecord[],
      resolveMx: async (name) => (await resolver.resolveMx(name)) as MxRecord[],
      fetchIspdb: async (url) => {
        // The URL is built in autodiscover.ts from a fixed origin plus the
        // percent-encoded domain, and is re-checked here rather than trusted,
        // because this is the line that actually opens the socket.
        if (!url.startsWith('https://autoconfig.thunderbird.net/v1.1/')) return null;
        const response = await fetch(url, {
          signal: AbortSignal.timeout(ISPDB_TIMEOUT_MS),
          // No credentials, no cookies, and do not follow a redirect off the
          // host we allowed above.
          redirect: 'error',
          headers: { Accept: 'application/xml, text/xml' },
        });
        // A 404 is the normal answer: the ISPDB only lists provider-owned
        // domains, so every custom domain misses.
        if (!response.ok) return null;
        return await response.text();
      },
      // Every search connects to machines the caller named, so it has a
      // smaller limit of its own. Past it the form asks for the servers.
      findServers: async (name, mx) =>
        (await checkRateLimit(`server-finder:${user.id}`, 20, 10 * 60 * 1000)) ? null : findServersWithin(FINDER_TIMEOUT_MS, name, mx),
    }),
    TOTAL_TIMEOUT_MS,
    { settings: null, hint: null },
    () => { timedOut = true; }
  );

  cacheSet(domain, result);
  logAnswer(result, timedOut, Date.now() - started);

  return NextResponse.json(
    answer(result),
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
