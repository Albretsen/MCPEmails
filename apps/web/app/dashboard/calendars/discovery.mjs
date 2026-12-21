import { DOMParser } from '@xmldom/xmldom';
import { CalendarConnectionError, DavDiscoveryError, sharing } from './health.mjs';
import { appleHost } from './providers.mjs';

async function responseBody(response, status = 200) {
  if (response.status === 401) throw new CalendarConnectionError('expired');
  if (response.status === 403 && status !== 403) throw new CalendarConnectionError('permissionDenied');
  if (response.status === 429) throw new CalendarConnectionError('rateLimited');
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

// Never send provider response bodies, OAuth codes or token details to the browser.
export class GoogleCalendarError extends CalendarConnectionError {}

async function authorizedList(url, token, optional = false) {
  const response = await fetch(url, {
    headers: {Authorization: 'Bearer ' + token}, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (optional && [403, 404].includes(response.status)) return null;
  if (response.status === 403 && url instanceof URL && url.hostname === 'www.googleapis.com') {
    const {error} = JSON.parse(await responseBody(response, 403));
    const disabled = error?.details?.some(d => d.reason === 'SERVICE_DISABLED') ||
      error?.errors?.some(e => e.reason === 'accessNotConfigured');
    throw new GoogleCalendarError(disabled ? 'googleDisabled' : 'googleDenied');
  }
  return JSON.parse(await responseBody(response));
}

function graphCalendar(c, id = c.id) {
  return {
    id, name: c.name, writable: c.canEdit === true, primary: c.isDefaultCalendar === true,
    owner: c.owner?.address, teams: c.allowedOnlineMeetingProviders?.includes('teamsForBusiness') === true,
  };
}

export async function graphCalendars(token, options = {}) {
  const selection = sharing('graph', options.shared, options.delegate);
  if (!selection) throw new Error('Invalid delegated mailbox');
  const fields = '?$select=id,name,canEdit,isDefaultCalendar,owner,allowedOnlineMeetingProviders';
  const root = 'https://graph.microsoft.com/v1.0/me/calendars';
  let path = root + fields + '&$top=100';
  const calendars = [];
  for (let page = 0; path; page++) {
    const url = new URL(path);
    if (page >= 10 || url.origin + url.pathname !== root || url.username || url.password) {
      throw new Error('Invalid calendar continuation');
    }
    const data = await authorizedList(url, token);
    for (const c of data.value) calendars.push(graphCalendar(c));
    path = data['@odata.nextLink'];
  }
  if (selection.delegate) {
    const url = new URL('https://graph.microsoft.com/v1.0/users/' + encodeURIComponent(selection.delegate) + '/calendar' + fields);
    const item = await authorizedList(url, token, true);
    if (item?.id) calendars.push({
      ...graphCalendar(item,'delegated:' + selection.delegate),
      owner: item.owner?.address || selection.delegate, primary: false, delegated: true,
    });
  }
  return calendars;
}

export async function googleCalendars(token) {
  const url = new URL('https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=250');
  const calendars = [];
  for (let page = 0; page < 10; page++) {
    const data = await authorizedList(url, token);
    for (const c of data.items ?? []) {
      if (!['reader','writer','owner'].includes(c.accessRole) || c.deleted) continue;
      calendars.push({
        id: c.id, name: c.summaryOverride || c.summary || c.id,
        primary: c.primary === true, writable: c.accessRole !== 'reader',
        meet: c.conferenceProperties?.allowedConferenceSolutionTypes?.includes('hangoutsMeet') === true,
      });
    }
    if (!data.nextPageToken) return calendars;
    url.searchParams.set('pageToken', data.nextPageToken);
  }
  throw new Error('Too many Google calendar pages');
}

export async function davCalendars({host, user, password, path = '/'}, request) {
  let stage = 'davRoot';
  let http;
  const auth = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  function resolve(href, base) {
    if (!href) throw new Error('Missing CalDAV path');
    const url = new URL(href, base);
    const delegated = host === appleHost && /^p\d{1,4}-caldav\.icloud\.com$/.test(url.hostname);
    if (url.protocol !== 'https:' || url.port || (url.hostname !== host && !delegated) ||
        url.username || url.password || url.search || url.hash || /%(2f|5c|25|00|0a|0d)/i.test(url.pathname)) {
      throw new Error('Invalid CalDAV path');
    }
    return url;
  }
  async function read(directory, properties, depth = '0') {
    let url = directory;
    const options = {
      method: 'PROPFIND', redirect: 'manual', cache: 'no-store',
      headers: { Authorization: auth, Depth: depth, 'Content-Type': 'application/xml; charset=utf-8' },
      body: '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>' +
        properties + '</d:prop></d:propfind>',
    };
    http = undefined;
    let response = await request(url, options);
    http = response.status;
    for (let n = 0; n < 3 && [301,302,307,308].includes(response.status); n++) {
      await response.body?.cancel();
      url = resolve(response.headers.get('location'), url);
      http = undefined;
      response = await request(url, options);
      http = response.status;
    }
    const text = await responseBody(response, 207);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('Invalid CalDAV document');
    const root = new DOMParser({ onError: () => { throw new Error('Invalid CalDAV XML'); } })
      .parseFromString(text, 'application/xml');
    if (root.documentElement?.localName !== 'multistatus') throw new Error('Incomplete CalDAV response');
    return Array.from(root.getElementsByTagNameNS('*', 'response'), row => {
      const tag = name => row.getElementsByTagNameNS('*', name).item(0);
      const get = name => tag(name)?.textContent?.trim();
      return { tag, get, url };
    });
  }
  try {
    const [root] = await read(resolve(path, 'https://' + host), '<d:current-user-principal/>');
    const principal = resolve(root?.get('current-user-principal'), root?.url);
    stage = 'davPrincipal';
    const [account] = await read(principal, '<c:calendar-home-set/>');
    const home = resolve(account?.get('calendar-home-set'), account?.url);
    stage = 'davHome';
    const rows = await read(home, '<d:displayname/><d:resourcetype/><d:current-user-privilege-set/>', '1');
    return rows.filter(row => row.tag('calendar')).map(row => {
      const id = resolve(row.get('href'), row.url).pathname.replace(/\/?$/, '/');
      const privileges = row.tag('current-user-privilege-set');
      // Not all servers report privileges. The final write is always conditional.
      const writable = !privileges?.childNodes.length || ['all', 'write', 'write-content', 'bind'].some(name => row.tag(name));
      return { id, name: row.get('displayname') || id, writable };
    });
  } catch (error) {
    throw new DavDiscoveryError(stage, http, error);
  }
}
