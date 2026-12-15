import { DOMParser } from '@xmldom/xmldom';
import { normalizeAppPassword } from '../../../src/lib/email-providers/imap-presets.ts';
import { cardRoot, discoverBooks, hosts } from '../../../../../supabase/functions/mcp-server/contacts/carddav-shared.ts';

export function cardDavAccount(form) {
  const host = form.get('host');
  const user = String(form.get('user') ?? '').trim();
  const password = form.get('password');
  if (typeof password !== 'string' || !password || password.length > 512) return null;
  try {
    let credentials;
    if (hosts.includes(host)) {
      if (!/^[^\s@:]+@[^\s@:]+$/.test(user)) return null;
      const normalize = host === 'carddav.fastmail.com' || host.startsWith('contacts.zoho') ||
        host === 'carddav.address.yahoo.com' || host === 'carddav.aol.com';
      credentials = {host, user, password: normalize ? normalizeAppPassword(password) : password};
    } else if (host === 'custom' || host === 'nextcloud') {
      const input = form.get('server_url');
      if (typeof input !== 'string' || !/^https:\/\//i.test(input) || /[\s\\?#]/.test(input) || input.length > 2048) return null;
      const url = new URL(input);
      if (url.port || url.username || url.password) return null;
      let path = url.pathname;
      if (host === 'nextcloud') {
        path = path.replace(/\/?$/, '/');
        if (!path.endsWith('/remote.php/dav/')) path += 'remote.php/dav/';
      } else if (path === '/') path = '/.well-known/carddav';
      credentials = {host:url.hostname, path, user, password};
    } else return null;
    cardRoot(credentials);
    return credentials;
  } catch {
    return null;
  }
}

// Require a discoverable address book before storing the encrypted credential.
// Discovery needs only collection metadata, never the actual contact records.
export async function authenticate(credentials, send) {
  const {books} = await discoverBooks(credentials, send, text => new DOMParser({
    onError: () => { throw new Error('Invalid CardDAV XML'); },
  }).parseFromString(text, 'application/xml'));
  return books.length > 0;
}
