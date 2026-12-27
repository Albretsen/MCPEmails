// The rules and the wording helpers of the Newsletters page. Pure: used by the
// server actions, the page and its tests.
import { fill } from './copy.mjs';

export const PATH = '/dashboard/newsletters';

/**
 * Null when allowed, otherwise the status to answer with. `plan: true` is for
 * what makes something new (connecting, giving an app access): a plan that
 * could not be read is not a no, and not an upsell either.
 */
export function gate(context, { plan = false } = {}) {
  if (!context) return 'gone';
  if (!context.canManage) return 'notAllowed';
  if (plan && context.planAllows !== true) return context.planAllows === false ? 'plan' : 'planUnknown';
  return null;
}

const REFUSALS = {
  reconnect: 'errKey', platform_refused: 'errRefused', platform_busy: 'errBusy',
  platform_unavailable: 'errUnavailable', unknown_outcome: 'errUnknownOutcome',
  not_allowed: 'errNotAllowed', no_access: 'errNotAllowed', plan_required: 'errPlan',
  not_connected: 'errGone', not_enabled: 'errGone', not_found: 'errGone', gone: 'errGone',
  is_sending: 'errTooLate', is_sent: 'errTooLate', nothing_to_cancel: 'errNothingToCancel',
  being_changed: 'errBeingChanged', half_saved: 'errHalfSaved', stopped: 'errStopped', other_account: 'errOtherAccount',
};

/** An action's answer as `{status, detail?}`. */
export const refused = (answer) => ({
  status: REFUSALS[answer?.code] ?? 'errFailed',
  ...(['platform_refused', 'other_account'].includes(answer?.code) && answer.detail ? { detail: String(answer.detail).slice(0, 200) } : {}),
});

const STATUS_KEYS = {
  gone: 'errGone', notAllowed: 'errNotAllowed', plan: 'errPlan', planUnknown: 'planUnknown',
  connected: 'msgConnected', reconnected: 'msgReconnected', cancelled: 'msgSigninCancelled',
  expired: 'errExpired', failed: 'errFailed', saved: 'msgSaved', otherAccount: 'errOtherAccount',
};

/** The sentence for a status from an action or from the sign-in return. Unknown values say nothing. */
export function statusMessage(t, status, detail) {
  if (status === 'errRefused' && detail) return fill(t.errRefusedDetail, { detail });
  const key = Object.hasOwn(STATUS_KEYS, status) ? STATUS_KEYS[status] : status;
  return Object.hasOwn(t, key) && typeof t[key] === 'string' && /^(msg|err|plan)/.test(key) ? t[key] : '';
}

export const isError = (status) => !['connected', 'reconnected', 'saved', 'cancelled', 'msgSaved', 'msgDisconnected', 'msgCancelled'].includes(status);

/** AI apps by name. Two with the same name get a number, so their switches can be told apart. */
export function appList(rows) {
  const seen = new Map();
  return rows.map((row) => {
    const name = String(row.name ?? '').replace(/^OAuth: /, '') || 'AI app';
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return { id: row.id, name, label: n > 1 ? `${name} (${n})` : name };
  });
}

export const appAllowed = (account, keyId) => account.access?.[keyId] ?? account.newApps;

export function usedBy(t, locale, account, apps) {
  const names = [...new Set(apps.filter((app) => appAllowed(account, app.id)).map((app) => app.name))];
  if (!names.length) return t.usedByNone;
  const list = new Intl.ListFormat(locale, { type: 'conjunction' });
  if (names.length <= 3) return fill(t.usedBy, { apps: list.format(names) });
  return fill(t.usedBy, { apps: fill(t.usedByMore, { apps: names.slice(0, 2).join(', '), count: names.length - 2 }) });
}

/**
 * What the settings dialog sends for the look: trimmed, lower-cased, and only
 * what differs. `{field}` when a value cannot be used.
 */
export function lookChange(input, current = {}) {
  const change = {};
  const limits = { businessName: 120, postalAddress: 300, reason: 300 };
  for (const [key, max] of Object.entries(limits)) {
    if (typeof input?.[key] !== 'string') continue;
    const value = input[key].replace(/\s+/g, ' ').trim().slice(0, max);
    if (value !== (current[key] ?? '')) change[key] = value;
  }
  if (input?.logoUrl !== undefined) {
    const value = String(input.logoUrl ?? '').trim();
    if (value && !publicPicture(value)) return { field: 'logoUrl' };
    if (value !== (current.logoUrl ?? '')) change.logoUrl = value || null;
  }
  if (input?.color !== undefined) {
    const value = String(input.color ?? '').trim().toLowerCase();
    if (value && !/^#[0-9a-f]{6}$/.test(value)) return { field: 'color' };
    if (value !== (current.color ?? '')) change.color = value || null;
  }
  return { change };
}

export function publicPicture(value) {
  if (value.length > 1000) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password
      && url.hostname.includes('.') && /\.(png|jpe?g)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

/** Waiting ones first; otherwise the order they came in (newest first). */
export const sortRows = (rows) => [...rows].sort((a, b) =>
  (b.status === 'waiting_for_approval') - (a.status === 'waiting_for_approval'));

export const canCancel = (row, now = Date.now()) =>
  row.status === 'scheduled' && !!row.cancelUntil && Date.parse(row.cancelUntil) > now;

/** Always with weekday, year and zone, in the account's time zone and the person's language. */
export function formatWhen(iso, timeZone, locale) {
  const options = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' };
  const date = new Date(iso);
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { ...options, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { ...options, timeZone: 'UTC' }).format(date);
  }
}

export const formatNumber = (value, locale) => new Intl.NumberFormat(locale).format(value);

/** A number the platform did not give is left out, never shown as 0. */
export function results(t, locale, totals) {
  if (!totals) return '';
  return [['delivered', t.delivered], ['clicked', t.clicked], ['unsubscribed', t.unsubscribed]]
    .filter(([key]) => typeof totals[key] === 'number' && (key !== 'unsubscribed' || totals[key] > 0))
    .map(([key, template]) => fill(template, { count: formatNumber(totals[key], locale) }))
    .join(', ');
}
