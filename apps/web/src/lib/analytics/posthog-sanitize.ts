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
 *    replaced with [email].
 *  - Autocapture element data keeps only structural attributes (id, class,
 *    role, type, data-testid and a few of our own data-* markers) plus hrefs
 *    without their query. aria-label, title, alt, name, placeholder, style,
 *    element text and everything else are dropped.
 *  - Person properties never carry an email.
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
  return value.replace(EMAIL, '[email]');
}

/** Origin + path only, with email addresses in the path redacted. */
export function sanitizeUrl(value: string): string {
  const cut = value.search(/[?#]/);
  return redactEmails(cut === -1 ? value : value.slice(0, cut));
}

function cleanAttribute(key: string, value: string): string {
  return /href/i.test(key) ? sanitizeUrl(value) : redactEmails(value);
}

/**
 * The autocapture chain: `tag.cls:key="value"key="value";tag:...`. Keeps the
 * selector part and the safe key="value" pairs, drops the rest.
 */
export function sanitizeElementsChain(chain: string): string {
  return chain
    .split(';')
    .map((element) => {
      const colon = element.search(/:(?=[\w$-]+=")/);
      if (colon === -1) return redactEmails(element);
      const selector = element.slice(0, colon);
      const pairs = element.slice(colon + 1);
      const kept: string[] = [];
      for (const match of pairs.matchAll(/([\w$-]+)="((?:[^"\\]|\\.)*)"/g)) {
        const [, key, value] = match;
        if (SAFE_CHAIN_KEYS.has(key)) kept.push(`${key}="${cleanAttribute(key, value)}"`);
      }
      return `${redactEmails(selector)}:${kept.join('')}`;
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

function sanitizeProps(props: Props | undefined, isPerson: boolean): Props | undefined {
  if (!props) return props;
  const out: Props = {};
  for (const [key, value] of Object.entries(props)) {
    if (key === '$el_text') continue;
    if (isPerson && PERSON_KEYS_DROPPED.has(key)) continue;
    if (key === '$elements_chain' && typeof value === 'string') {
      out[key] = sanitizeElementsChain(value);
    } else if (key === '$elements' && Array.isArray(value)) {
      out[key] = value.map(sanitizeElement);
    } else if (typeof value === 'string' && URL_KEY.test(key)) {
      out[key] = sanitizeUrl(value);
    } else if (key === '$set' || key === '$set_once') {
      out[key] = sanitizeProps(value as Props, true);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** The before_send hook. Never drops an event, only cleans it. */
export function sanitizePostHogEvent<T extends SanitizableEvent>(event: T | null): T | null {
  if (!event) return event;
  return {
    ...event,
    properties: sanitizeProps(event.properties, false) ?? {},
    ...(event.$set ? { $set: sanitizeProps(event.$set, true) } : {}),
    ...(event.$set_once ? { $set_once: sanitizeProps(event.$set_once, true) } : {}),
  };
}
