import { normalizeAppPassword } from '../../../src/lib/email-providers/imap-presets.ts';

export const msScope = (write, shared = false) =>
  'offline_access Calendars.' + (write ? 'ReadWrite' : 'Read') + (shared ? '.Shared' : '');

export function sharing(provider, enabled, address = '') {
  if (provider !== 'graph' || enabled !== true) return { shared: false };
  if (typeof address !== 'string') return null;
  const delegate = address.trim().toLowerCase();
  if (!delegate) return { shared: true };
  if (delegate.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(delegate)) return null;
  return { shared: true, delegate };
}

// Changing mailbox must never silently transfer or revive a delegated grant.
export function delegateLocked(connection) {
  return Object.keys(connection.calendar_grants).some(id => id.startsWith('delegated:'));
}

// Only the password may change. In particular, a forged browser form cannot
// move the old account's grants or provider credentials to a new host.
export function renewDav(previous, raw) {
  if (!previous?.host || !previous?.user || typeof raw !== 'string' || !raw || raw.length > 1024) return null;
  const password = previous.host === 'caldav.fastmail.com' ? normalizeAppPassword(raw) : raw;
  return password ? { ...previous, password } : null;
}

// Health checks inspect only provider calendar metadata. No event data,
// provider diagnostics or bearer material is included in the result.
export function connectionHealth(connection, calendars, delegate) {
  const grants = Object.entries(connection.calendar_grants);
  const listed = new Map(calendars.map(c => [c.id, c]));
  const unavailable = grants.filter(([id, level]) =>
    !listed.has(id) || (level === 'write' && (!connection.can_write || listed.get(id).writable === false))
  ).length;
  const missingDelegate = !!delegate && !listed.has('delegated:' + delegate);
  return {
    status: missingDelegate ? 'delegateDenied' : unavailable ? 'partial' : !calendars.length ? 'noCalendars'
      : grants.length ? 'healthy' : 'unshared',
    count: calendars.length, unavailable,
    teams: calendars.some(c => c.teams), meet: calendars.some(c => c.meet),
  };
}

export class CalendarConnectionError extends Error {
  constructor(status) { super(status); this.status = status; }
}

export function healthFailure(error) {
  const known = new Set(['googleDisabled','googleDenied','googleConsent','googleAuth','permissionDenied','expired','rateLimited']);
  return error instanceof CalendarConnectionError && known.has(error.status) ? error.status : 'discoveryError';
}
