/**
 * Scrubs every PostHog event in the browser before it is sent (before_send).
 *
 * MCPEmails handles people's email, so analytics must never carry mail content,
 * addresses, names or tokens. Measured in production on 2026-12-14, autocapture
 * shipped names and addresses inside aria-label attributes ("View details for
 * <name>", "Verification code for <address>") and page URLs carried OAuth state
 * and email query parameters. This module removes all of that:
 *
 *  - URL properties (current URL, referrer, initial URL, clicked link) lose
 *    their query string and hash, and any email address left in the path is
 *    replaced with [email]. Sensitive route segments and query-derived
 *    campaign/search properties are removed too.
 *  - Autocapture element data keeps only structural attributes (id, class,
 *    role, type, data-testid and a few of our own data-* markers) plus hrefs
 *    without their query. aria-label, title, alt, name, placeholder, style,
 *    element text and everything else are dropped.
 *  - Person properties never carry an email.
 *  - Exceptions ($exception) keep their type, mechanism and stack frame
 *    locations; messages lose email addresses, quoted text, long tokens and
 *    URL queries, and frames lose source context and variables.
 *
 * Pure: no posthog-js import, so it runs in node:test.
 */

type Props = Record<string, unknown>;

export interface SanitizableEvent {
  properties: Props;
  $set?: Props;
  $set_once?: Props;
  [key: string]: unknown;
}

const EMAIL = /[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Keys whose values are URLs (or paths) and get sanitizeUrl. */
const URL_KEY = /url|referrer|href|pathname/i;

/** Autocapture attributes worth keeping: structure, never content. */
const SAFE_CHAIN_KEYS = new Set([
  'nth-child',
  'nth-of-type',
  'href',
  'attr_id',
  'attr__id',
  'attr__class',
  'attr__href',
  'attr__role',
  'attr__type',
  'attr__data-testid',
  'attr__data-screen-label',
  'attr__data-step',
  'attr__data-kind',
  'attr__data-connect-entry',
]);

const SAFE_ELEMENT_KEYS = new Set([
  'tag_name',
  'nth_child',
  'nth_of_type',
  'attr_class',
  'attr_id',
  'href',
  ...[...SAFE_CHAIN_KEYS].filter((key) => key.startsWith('attr__')),
]);

const PERSON_KEYS_DROPPED = new Set(['email', '$email', 'name']);

function redactEmails(value: string): string {
  // Skip regex work on long opaque paths without an address.
  return value.includes('@') || value.includes('%40') ? value.replace(EMAIL, '[email]') : value;
}

// Include the short unsubscribe/referral links and API invite URL, which
// can appear in links, referrers and exceptions even without a page view.
const PRIVATE_ROUTE = /(^|\/)(invite|approvals\/+link|u|r|admin\/+growth\/+users)\/+[^\s"'<>]*/gi;
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;

function redactRoutes(value: string): string {
  return value.replace(PRIVATE_ROUTE, '$1$2/[token]').replace(UUID, '[id]');
}

/** Ignore malformed and deeply encoded paths instead of leaking opaque values. */
export function sanitizeUrl(value: string): string {
  if (value.length > 4096) return '[redacted]';
  let path = value;
  for (let i = 0; i <= 2; i++) {
    const cut = path.search(/[?#]/);
    if (cut !== -1) path = path.slice(0, cut);
    if (!path.includes('%')) break;
    if (i === 2) return '[redacted]';
    try {
      path = decodeURIComponent(path);
    } catch {
      return '[redacted]';
    }
  }
  // A deep link may embed credentials or entire payloads outside a query.
  if (/^[a-z][\w+.-]*:/i.test(path) && !/^https?:\/\//i.test(path)) return '[redacted]';
  path = path.replace(/\\/g, '/').replace(/^((?:https?:)?\/\/)[^/]*@/i, '$1');
  return redactEmails(redactRoutes(path));
}

function cleanAttribute(key: string, value: string): string {
  return /href/i.test(key) ? sanitizeUrl(value).replace(/[";\s]/g, '_') : redactEmails(redactRoutes(value));
}

/**
 * The autocapture chain: `tag.cls:key="value"key="value";tag:...`. Keeps the
 * selector part and the safe key="value" pairs, drops the rest.
 */
export function sanitizeElementsChain(chain: string): string {
  return (chain
    // The SDK escapes quotes, but not semicolons in labels or hrefs.
    .match(/(?:[^;"]|"(?:[^"\\]|\\.)*")+/g) ?? [])
    .map((element) => {
      const colon = element.search(/:(?=[\w$-]+=")/);
      if (colon === -1) return /^[\w.-]+$/.test(element) ? element : '';
      const selector = element.slice(0, colon);
      const pairs = element.slice(colon + 1);
      const kept: string[] = [];
      for (const match of pairs.matchAll(/([\w$-]+)="((?:[^"\\]|\\.)*)"/g)) {
        const [, key, value] = match;
        if (SAFE_CHAIN_KEYS.has(key)) kept.push(`${key}="${cleanAttribute(key, value)}"`);
      }
      return `${redactEmails(redactRoutes(selector))}:${kept.join('')}`;
    })
    .join(';');
}

function sanitizeElement(element: unknown): unknown {
  if (!element || typeof element !== 'object') return element;
  const out: Props = {};
  for (const [key, value] of Object.entries(element as Props)) {
    if (!SAFE_ELEMENT_KEYS.has(key)) continue;
    out[key] = typeof value === 'string' ? cleanAttribute(key, value) : value;
  }
  return out;
}

// posthog-js extracts query values before before_send, including copies
// under $initial_* and $session_entry_* even with memory-only persistence.
const QUERY_PROPERTY = /^\$?(?:initial_|session_entry_)?(?:utm_\w+|ph_keyword|gad_source|mc_cid|gclid|gclsrc|dclid|gbraid|wbraid|fbclid|msclkid|twclid|li_fat_id|igshid|ttclid|rdt_cid|epik|qclid|sccid|sscid|oppref|bfcid|irclid|_kx)$/i;

function sanitizeProps(props: Props | undefined, isPerson: boolean): Props | undefined {
  if (!props) return props;
  const out: Props = {};
  for (const [key, value] of Object.entries(props)) {
    if (key === '$el_text' || QUERY_PROPERTY.test(key)) continue;
    if (isPerson && PERSON_KEYS_DROPPED.has(key)) continue;
    if (key === '$exception_list' && Array.isArray(value)) {
      out[key] = value.map(sanitizeException);
    } else if (key === '$elements_chain' && typeof value === 'string') {
      out[key] = sanitizeElementsChain(value);
    } else if (key === '$elements' && Array.isArray(value)) {
      out[key] = value.map(sanitizeElement);
    } else if (typeof value === 'string' && URL_KEY.test(key)) {
      out[key] = sanitizeUrl(value);
    } else if (typeof value === 'string' && key.startsWith('$exception')) {
      out[key] = scrubErrorMessage(value);
    } else if (key === '$set' || key === '$set_once') {
      out[key] = sanitizeProps(value as Props, true);
    } else {
      out[key] = value;
    }
  }
  return out;
}

const URL_IN_TEXT = /https?:\/\/[^\s"'`<>)]+/g;
const QUOTED = /(^|[\s(\[:=,])(["'`])(?:(?!\2)[^\n])*\2/g;
const TOKEN = /[A-Za-z0-9_\-.]{16,}/g;

function scrubPlainText(text: string): string {
  return redactEmails(redactRoutes(text))
    .replace(QUOTED, (_m, lead: string, quote: string) => `${lead}${quote}…${quote}`)
    .replace(TOKEN, (word) => (/\d/.test(word) ? '[token]' : word));
}

/**
 * An error message with nothing personal left: email addresses, quoted text
 * (where subjects, names and values usually sit), long digit-bearing tokens
 * and URL queries are removed. The wording of the error itself survives.
 */
export function scrubErrorMessage(message: string): string {
  let out = '';
  let last = 0;
  for (const match of message.matchAll(URL_IN_TEXT)) {
    out += scrubPlainText(message.slice(last, match.index)) + sanitizeUrl(match[0]);
    last = (match.index ?? 0) + match[0].length;
  }
  return out + scrubPlainText(message.slice(last));
}

const SAFE_FRAME_KEYS = new Set([
  'filename', 'abs_path', 'function', 'lineno', 'colno', 'in_app', 'platform',
  'module', 'raw_id', 'mangled_name', 'chunk_id', 'lang', 'resolved',
]);

function sanitizeFrame(frame: unknown): unknown {
  if (!frame || typeof frame !== 'object') return frame;
  const out: Props = {};
  for (const [key, value] of Object.entries(frame as Props)) {
    if (!SAFE_FRAME_KEYS.has(key)) continue;
    out[key] = typeof value === 'string' && (key === 'filename' || key === 'abs_path') ? sanitizeUrl(value) : value;
  }
  return out;
}

function sanitizeException(entry: unknown): unknown {
  if (!entry || typeof entry !== 'object') return entry;
  const e = entry as Props;
  const out: Props = {};
  if (typeof e.type === 'string') out.type = e.type;
  if (typeof e.value === 'string') out.value = scrubErrorMessage(e.value);
  if (e.mechanism && typeof e.mechanism === 'object') out.mechanism = e.mechanism;
  for (const key of ['module', 'thread_id', 'id']) if (key in e) out[key] = e[key];
  const stack = e.stacktrace as Props | undefined;
  if (stack && typeof stack === 'object') {
    out.stacktrace = {
      ...(typeof stack.type === 'string' ? { type: stack.type } : {}),
      frames: Array.isArray(stack.frames) ? stack.frames.map(sanitizeFrame) : [],
    };
  }
  return out;
}

/** Invalid analytics input must never break the UI or send an unsanitized event. */
export function sanitizePostHogEvent<T extends SanitizableEvent>(event: T | null): T | null {
  if (!event) return null;
  try {
    return {
      ...event,
      properties: sanitizeProps(event.properties, false) ?? {},
      ...(event.$set ? { $set: sanitizeProps(event.$set, true) } : {}),
      ...(event.$set_once ? { $set_once: sanitizeProps(event.$set_once, true) } : {}),
    };
  } catch {
    return null;
  }
}
