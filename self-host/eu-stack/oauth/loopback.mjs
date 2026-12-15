// Browser-to-operator bridge for the already registered localhost callbacks.
// The token endpoint, provider credentials and grant stay on the German host.
import { readFileSync } from 'node:fs';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { createServer } from 'node:http';
import { request } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
const provider = process.argv[2];
if (!['gmail', 'outlook'].includes(provider)) throw Error('Expected gmail or outlook');
const read = (file) =>
  readFileSync(join(homedir(), '.config/mcpemails-staging/eu-core-staging/mtls', file));
const name = 'eu-staging.mcpemails.com';
const pin = read('pin').toString().trim();
const tls = {
  hostname: '127.0.0.1',
  port: 19444,
  servername: name,
  ca: read('server/ca.crt'),
  key: read('operator.key'),
  cert: read('operator.crt'),
  agent: false,
  checkServerIdentity(host, cert) {
    return checkServerIdentity(name, cert) ||
      (createHash('sha256').update(
          new X509Certificate(cert.raw).publicKey.export({ type: 'spki', format: 'der' }),
        ).digest('base64') !== pin
        ? Error('Pin mismatch')
        : undefined);
  },
};
let cookie;
function forward(path) {
  return new Promise((resolve, reject) => {
    const req = request({
      ...tls,
      path,
      headers: { Host: name, ...(cookie ? { Cookie: cookie } : {}) },
      signal: AbortSignal.timeout(65000),
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
        if (body.length > 128) req.destroy(Error());
      });
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}
const start = '/auth/' + provider;
const local = 'eu_check_' + randomBytes(8).toString('hex') + '=' + randomBytes(32).toString('hex');
const headers = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'Content-Type': 'text/plain; charset=utf-8',
};
let phase = 'start';
const server = createServer(async (req, res) => {
  const reply = (status, text, extra = {}) => {
    res.writeHead(status, { ...headers, ...extra });
    res.end(text);
  };
  const bound = req.headers.cookie?.split(/;\s*/).includes(local);
  if (req.headers.host !== 'localhost:3000' || req.method !== 'GET') return reply(403, 'Denied');
  try {
    if (
      req.url === start && phase === 'start' &&
      ['none', 'same-origin'].includes(req.headers['sec-fetch-site'] ?? 'none')
    ) {
      phase = 'starting';
      const r = await forward(start);
      const location = new URL(r.headers.location);
      if (
        r.status !== 303 ||
        location.origin !==
          (provider === 'gmail' ? 'https://accounts.google.com' : 'https://login.microsoftonline.com') ||
        location.searchParams.get('redirect_uri') !== 'http://localhost:3000' + start + '/callback'
      ) throw Error();
      cookie = r.headers['set-cookie'][0].split(';')[0];
      phase = 'callback';
      return reply(303, '', {
        Location: location.href,
        'Set-Cookie': local + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=600',
      });
    }
    if (bound && phase === 'callback' && req.url.startsWith(start + '/callback?')) {
      phase = 'checking';
      const r = await forward(req.url);
      if (r.status !== 303 || r.headers.location !== '/result') {
        phase = 'callback';
        return reply(403, 'Denied');
      }
      const result = await forward('/result');
      const ok = result.status === 200 && result.body === 'verified';
      console.log(ok ? 'Verified mailbox identity and refresh' : 'Verification failed');
      phase = ok ? '/verified' : '/failed';
      setTimeout(() => process.exit(ok ? 0 : 1), 4000);
      return reply(303, '', { Location: ok ? '/verified' : '/failed' });
    }
    if (bound && phase === req.url && ['/verified', '/failed'].includes(req.url)) {
      return reply(
        200,
        req.url === '/verified' ? 'Mailbox identity and refresh verified.' : 'Verification failed.',
        { 'Set-Cookie': local + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' },
      );
    }
    reply(403, 'Denied');
  } catch {
    reply(502, 'The private verification service was unavailable.');
  }
});
server.on('error', () => process.exit(1));
setTimeout(() => process.exit(1), 600000).unref();
for (let i = 0;; i++) {
  const r = await forward('/healthz').catch(() => null);
  if (r?.status === 200 && r.body === 'ready') break;
  if (i >= 40) throw Error('Private service unavailable');
  await delay(500);
}
server.listen(3000, '127.0.0.1', () => console.log('Ready on http://localhost:3000' + start));
