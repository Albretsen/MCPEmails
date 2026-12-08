/**
 * Dismissed dashboard notices, kept server-side so a dismissal holds after a
 * reload, in a new tab, after signing out and in, and on another device.
 *
 * STORE. The person's auth user_metadata, key `dismissed_notices`: a short
 * list of notice keys. The dashboard page reads it on the server (getUser)
 * and hands it to the banners, so a dismissed banner is never rendered, not
 * even for one frame. POST /api/user/dismissed-notices adds a key. Same store
 * as the welcome checklist's flags (lib/onboarding/welcome-checklist.ts).
 *
 * WHEN A DISMISSED NOTICE COMES BACK. Only when the fact it is about is a new
 * one, never because a count moved:
 *   oa:<hash>          "You have another MCPEmails account": keyed on that
 *                      other account (its masked sign-in address). Comes back
 *                      only when a DIFFERENT other account is detected. More
 *                      mailboxes, a plan or held sends in the same account do
 *                      not bring it back.
 *   oa:login           "Your sign-in address is connected as a mailbox in
 *                      another account" (the address-only variant). Dismissed
 *                      once, gone for good.
 *   elsewhere:<inbox>  "This mailbox is also connected in another account",
 *                      one key PER MAILBOX. The line comes back only for a
 *                      mailbox that was not flagged when it was dismissed, and
 *                      then names only the new one(s).
 *   review:trustpilot, review:trustpilot-opened
 *                      The Trustpilot ask (lib/notices/review-card.mjs): either
 *                      one and it never comes back.
 */

export const DISMISSED_NOTICES_KEY = 'dismissed_notices';

/** Keep the list short: user_metadata rides in the session token. */
export const MAX_DISMISSED_NOTICES = 40;

const KEY_PATTERN = /^(oa:login|oa:[a-z0-9]{1,16}|elsewhere:[A-Za-z0-9-]{1,64}|review:trustpilot|review:trustpilot-opened)$/;

/** A key this store accepts. Anything else is refused by the route. */
export function isDismissKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_PATTERN.test(value);
}

/** The saved keys, oldest first; empty when none or malformed. */
export function dismissedNoticeList(metadata: unknown): string[] {
  if (!metadata || typeof metadata !== 'object') return [];
  const raw = (metadata as Record<string, unknown>)[DISMISSED_NOTICES_KEY];
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const k of raw) if (isDismissKey(k)) seen.add(k);
  return [...seen];
}

/** The list after dismissing `key`: no duplicates, newest last, capped. */
export function withDismissedNotice(metadata: unknown, key: string): string[] {
  const list = dismissedNoticeList(metadata).filter((k) => k !== key);
  if (isDismissKey(key)) list.push(key);
  return list.slice(-MAX_DISMISSED_NOTICES);
}

/** FNV-1a, 32 bit, base 36. Stable, short, no crypto needed: it is a label. */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** The key for the other-account banner, or null when there is no notice. */
export function otherAccountDismissKey(
  notice: { kind: string; maskedEmail?: string } | null | undefined,
): string | null {
  if (!notice) return null;
  if (notice.kind === 'login_connected') return 'oa:login';
  if (notice.kind === 'owned' && typeof notice.maskedEmail === 'string') {
    return `oa:${shortHash(notice.maskedEmail.toLowerCase())}`;
  }
  return null;
}

/** The key for one mailbox's "also connected in another account" line. */
export function elsewhereDismissKey(inboxId: string): string {
  return `elsewhere:${inboxId}`;
}

/** Flagged mailboxes whose line has not been dismissed. */
export function undismissedElsewhere<T extends { id: string; address?: string; connectedElsewhere?: boolean }>(
  inboxes: readonly T[] | null | undefined,
  dismissed: Iterable<string> | null | undefined,
): T[] {
  const gone = new Set(dismissed ?? []);
  return (inboxes ?? []).filter(
    (ib) => ib?.connectedElsewhere === true && typeof ib.address === 'string' && !gone.has(elsewhereDismissKey(ib.id)),
  );
}
