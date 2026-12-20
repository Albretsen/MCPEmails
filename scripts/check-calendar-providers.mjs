// Read-only checks for a dedicated staging key. Output counts only, never
// account labels, calendar IDs, contacts, event details or raw provider errors.
import {pathToFileURL} from 'node:url';
import {DEFAULT_STAGING_ENV, readEnvFile, STAGING_APP_ORIGIN, assertStagingAppUrl} from './staging-lib.mjs';

export async function probe(env, request = fetch) {
  assertStagingAppUrl(env.NEXT_PUBLIC_APP_URL);
  const key = env.STAGING_API_KEY_PRO;
  if (!key) throw Error('Missing staging test key');
  let id = 0;
  async function rpc(method, params) {
    const response = await request(STAGING_APP_ORIGIN + '/api/mcp', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(30000),
      headers:{authorization:'Bearer '+key, 'content-type':'application/json', accept:'application/json, text/event-stream'},
      body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params}),
    });
    if (!response.ok) throw Error('Staging MCP unavailable');
    const {result} = await response.json();
    if (!result || result.isError) throw Error('Staging MCP call failed');
    return result;
  }
  const tools = new Set((await rpc('tools/list',{})).tools.map(t=>t.name));
  async function read(name,args={}) {
    if (!tools.has(name)) throw Error('Unavailable tool');
    const result = await rpc('tools/call',{name,arguments:args});
    return JSON.parse(result.content[0].text);
  }
  const counts = {outlookCalendars:0,outlookBooks:0,caldavCalendars:0,carddavBooks:0,
    reconnect:0, failures:0, incomplete:false};
  const now = Date.now();
  try {
    const list = await read('calendar_list');
    counts.reconnect = list.reconnect?.length ?? 0;
    for (const calendar of list.calendars) {
      if (!['graph','caldav'].includes(calendar.provider)) continue;
      try {
        const result = await read('calendar_availability',{calendar_id:calendar.calendar_id,
          start:new Date(now).toISOString(),end:new Date(now+3600000).toISOString(),time_zone:'UTC'});
        if (result.calendar_count !== 1 || !Array.isArray(result.free) || !Array.isArray(result.busy)) throw Error();
        counts[calendar.provider==='graph'?'outlookCalendars':'caldavCalendars']++;
      } catch { counts.failures++; }
    }
  } catch { counts.failures++; }
  try {
    let offset = 0;
    for (;;) {
      const list = await read('address_book_list',offset ? {offset} : {});
      // Legacy versions list only writable books and cannot prove coverage.
      if (typeof list.has_more !== 'boolean') counts.incomplete = true;
      for (const book of list.connections) {
        if (!['graph','carddav'].includes(book.provider)) continue;
        try {
          const result = await read('contact_search',{query:'release-check-no-match',source:'address_book',
            connection_id:book.connection_id,limit:1});
          if (result.scan_truncated || !result.connections.some(c=>c.connection_id===book.connection_id && c.status==='ok')) throw Error();
          counts[book.provider==='graph'?'outlookBooks':'carddavBooks']++;
        } catch { counts.failures++; }
      }
      if (!list.has_more) break;
      if (!Number.isSafeInteger(list.next_offset) || list.next_offset<=offset || list.next_offset>1000) throw Error();
      offset = list.next_offset;
    }
  } catch { counts.failures++; }
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await probe(readEnvFile(DEFAULT_STAGING_ENV));
    console.log(JSON.stringify(result));
    if (result.incomplete || result.failures || !result.outlookCalendars || !result.outlookBooks) process.exitCode=1;
  } catch {
    console.error('Could not verify staging providers.');
    process.exitCode=1;
  }
}
