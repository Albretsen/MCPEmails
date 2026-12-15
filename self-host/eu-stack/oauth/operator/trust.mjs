import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { hostname } from './tunnel.mjs';

export function certificate(base) {
  return {
    origin: 'https://' + hostname,
    certPath: base + '/mtls/operator.crt',
    keyPath: base + '/mtls/operator.key',
  };
}

// The staging listener normally serves the original fixture. Only proceed
// after the separate proof listener presents the expected certificate, a
// valid chain, and the exact proof response.
export function ready(base, port) {
  const client = certificate(base);
  const pin = readFileSync(base + '/mtls/pin', 'utf8').trim();
  return new Promise((resolve, reject) => {
    const req = request({
      agent: false, host: '127.0.0.1', port, servername: hostname,
      headers: { Host: hostname }, path: '/healthz', timeout: 2000,
      key: readFileSync(client.keyPath), cert: readFileSync(client.certPath),
      ca: readFileSync(base + '/mtls/server/ca.crt'), rejectUnauthorized: true,
      checkServerIdentity(name, peer) {
        const key = new X509Certificate(peer.raw).publicKey;
        const actual = createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('base64');
        if (name !== hostname || actual !== pin) return new Error('Unexpected host key');
        return checkServerIdentity(hostname, peer);
      },
    }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode === 200 && body === 'ready') resolve();
        else reject(new Error('Listener unavailable'));
      });
    });
    req.on('timeout', () => req.destroy(new Error('Listener timed out')));
    req.on('error', reject);
    req.end();
  });
}
