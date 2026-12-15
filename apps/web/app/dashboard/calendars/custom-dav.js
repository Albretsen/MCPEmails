import {request} from 'node:https';
import {isIP} from 'node:net';
import {guardHttpHost} from '../../../src/lib/email/host-guard.ts';

// Discovery only. The caller validates each redirect before forwarding credentials.
// Each hop uses a fresh socket pinned to the approved public address.
export async function customDav(input, options) {
  if (options.method !== 'PROPFIND') throw new Error('Invalid discovery method');
  return contactDav(input, options);
}

export async function contactDav(input, options) {
  const method = options.method;
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      url.search || url.hash || isIP(url.hostname.replace(/^\[|\]$/g, '')) ||
      !url.hostname.includes('.') || !['PROPFIND','REPORT','GET','PUT','DELETE'].includes(method)) {
    throw new Error('Invalid CalDAV discovery URL');
  }
  const checked = await guardHttpHost(url.hostname);
  if (!checked.ok) throw new Error('Unavailable CalDAV address');
  const signal = AbortSignal.timeout(8000);
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: checked.address, family: checked.family, servername: url.hostname,
      agent: false, rejectUnauthorized: true, signal,
      method, path: url.pathname, port: 443,
      headers: {...options.headers, Host: url.host, 'Accept-Encoding': 'identity'},
    }, response => {
      const status = response.statusCode;
      if (status !== 207 && !(method === 'GET' && status === 200)) {
        const location = response.headers.location;
        response.destroy();
        resolve(new Response(null, {status, headers: location ? {location} : {}}));
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('error', reject);
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 3_000_000) {
          response.destroy(new Error('CalDAV discovery response too large'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve(new Response(Buffer.concat(chunks), {status, headers: response.headers})));
    });
    req.on('error', reject);
    req.end(options.body);
  });
}
