// This file is imported by the dashboard too. Never read secrets here.
import { normalizeAppPassword } from '../../../src/lib/email-providers/imap-presets.ts';
export const davHosts = ['cdav.migadu.com', 'caldav.fastmail.com', 'dav.mailbox.org'];
export const zohoHosts = ['com', 'eu', 'in', 'com.au', 'jp', 'ca', 'com.cn', 'sa'].map(tld => 'calendar.zoho.' + tld);
export const appleHost = 'caldav.icloud.com';

// Both providers display app passwords with separators that are not
// part of the credential. Ordinary CalDAV passwords may contain spaces.
export function davPassword(host, raw) {
  return host === 'caldav.fastmail.com' || zohoHosts.includes(host) ? normalizeAppPassword(raw) : raw;
}

export function davAccount(form) {
  const provider = form.get('dav_provider');
  const user = String(form.get('user') ?? '').trim();
  const raw = form.get('password');
  const host = form.get('host');
  const custom = provider === 'nextcloud' || provider === 'custom';
  const email = custom ? String(form.get('email') ?? '').trim() || user : user;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) || email.length > 254 ||
      !user || user.length > 254 || /[:\s\p{Cc}]/u.test(user) ||
      typeof raw !== 'string' || !raw || raw.length > 1024) return null;
  const password = provider === 'caldav' || provider === 'zoho' ? davPassword(host, raw) : raw;
  if (!password) return null;
  if (provider === 'icloud') return { host: appleHost, user, password, path: '/' };
  if (provider === 'zoho' && zohoHosts.includes(host)) return { host, user, password, path: '/.well-known/caldav' };
  if (provider === 'caldav' && davHosts.includes(host)) {
    // Fastmail returns 404 to PROPFIND at / and publishes its DAV endpoint here.
    return { host, user, password, path: host === 'caldav.fastmail.com' ? '/.well-known/caldav' : '/' };
  }
  if (!custom) return null;

  const input = form.get('server_url');
  if (typeof input !== 'string' || input.length > 2048 || !/^https:\/\//i.test(input) || /[\s\\?#]/.test(input)) return null;
  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.username || url.password || url.port || !url.hostname.includes('.') ||
      /%(2f|5c|25|00|0a|0d)/i.test(url.pathname)) return null;
  let path = url.pathname;
  if (provider === 'nextcloud') {
    path = path.replace(/\/?$/, '/');
    if (!path.endsWith('/remote.php/dav/')) path += 'remote.php/dav/';
  } else if (path === '/') path = '/.well-known/caldav';
  return { host: url.hostname, path, user, password, email };
}

export function googleScopes(write) {
  return [
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.events' + (write ? '' : '.readonly'),
  ];
}

// A batch can contain different servers or multiple logins at the same server.
// Build each request separately and forget its password as soon as it settles.
export async function submitAccounts(fields, key, access, add, report) {
  let connected = 0;
  for (const field of fields) {
    const form = new FormData();
    form.set('key', key);
    form.set('access', access);
    for (const input of field.elements) if (input.name) form.set(input.name, input.value);
    const result = await add(form).catch(() => null);
    field.querySelector('[name=password]').value = '';
    const success = typeof result === 'string' && result.length > 0;
    if (success) connected++;
    report(Number(field.dataset.account), success, success ? null : result);
  }
  return connected;
}
