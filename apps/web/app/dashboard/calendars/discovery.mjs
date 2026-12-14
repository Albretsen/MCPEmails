import { DOMParser } from '@xmldom/xmldom';

export const davHosts = ['cdav.migadu.com', 'caldav.fastmail.com', 'dav.mailbox.org'];

async function providerResponse(url, options, status = 200) {
  const response = await fetch(url, { ...options, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (response.status !== status) throw new Error('Calendar discovery denied');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 3_000_000) {
      await reader.cancel();
      throw new Error('Calendar discovery response too large');
    }
    body += decoder.decode(value, { stream: true });
  }
  return body + decoder.decode();
}

export async function graphCalendars(token) {
  const root = 'https://graph.microsoft.com/v1.0/me/calendars';
  let path = root + '?$select=id,name,canEdit&$top=100';
  const calendars = [];
  for (let page = 0; path; page++) {
    const url = new URL(path);
    if (page >= 10 || url.origin + url.pathname !== root || url.username || url.password) {
      throw new Error('Invalid calendar continuation');
    }
    const data = JSON.parse(await providerResponse(url, { headers: { Authorization: 'Bearer ' + token } }));
    for (const c of data.value) calendars.push({ id: c.id, name: c.name, writable: c.canEdit === true });
    path = data['@odata.nextLink'];
  }
  return calendars;
}

export async function davCalendars({host, user, password}) {
  if (!davHosts.includes(host)) throw new Error('Unknown CalDAV host');
  const origin = 'https://' + host;
  const auth = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  function path(href, base = '/') {
    if (!href) throw new Error('Missing CalDAV path');
    const url = new URL(href, new URL(base, origin));
    if (url.origin !== origin || url.username || url.password || url.search || url.hash ||
        /%(2f|5c|25|00)/i.test(url.pathname)) throw new Error('Invalid CalDAV path');
    return url.pathname;
  }
  async function read(directory, properties, depth = '0') {
    const text = await providerResponse(origin + directory, {
      method: 'PROPFIND',
      headers: { Authorization: auth, Depth: depth, 'Content-Type': 'application/xml; charset=utf-8' },
      body: '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>' +
        properties + '</d:prop></d:propfind>',
    }, 207);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('Invalid CalDAV document');
    const root = new DOMParser({ onError: () => { throw new Error('Invalid CalDAV XML'); } })
      .parseFromString(text, 'application/xml');
    if (root.documentElement?.localName !== 'multistatus') throw new Error('Incomplete CalDAV response');
    return Array.from(root.getElementsByTagNameNS('*', 'response'), row => {
      const tag = name => row.getElementsByTagNameNS('*', name).item(0);
      const get = name => tag(name)?.textContent?.trim();
      return { tag, get };
    });
  }
  const [root] = await read('/', '<d:current-user-principal/>');
  const principal = path(root?.get('current-user-principal'));
  const [account] = await read(principal, '<c:calendar-home-set/>');
  const home = path(account?.get('calendar-home-set'), principal);
  const rows = await read(home, '<d:displayname/><d:resourcetype/><d:current-user-privilege-set/>', '1');
  return rows.filter(row => row.tag('calendar')).map(row => {
    const id = path(row.get('href'), home).replace(/\/?$/, '/');
    const privileges = row.tag('current-user-privilege-set');
    // Not all servers report privileges. The final write is always conditional.
    const writable = !privileges?.childNodes.length || ['all', 'write', 'write-content', 'bind'].some(name => row.tag(name));
    return { id, name: row.get('displayname') || id, writable };
  });
}
