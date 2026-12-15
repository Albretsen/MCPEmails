import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { certificate, ready } from './trust.mjs';
import { destination, hostname, tunnel } from './tunnel.mjs';

test('CONNECT is limited to the private origin and selected provider on HTTPS', () => {
  assert.deepEqual(destination('gmail', hostname + ':443', 19000), {host: '127.0.0.1', port: 19000});
  assert.equal(destination('gmail', 'accounts.google.com:443', 123).port, 443);
  assert.equal(destination('outlook', 'login.microsoftonline.com:443', 123).port, 443);
  for (const target of ['accounts.google.com:443', hostname + ':444', '127.0.0.1:443',
    hostname + '.example.com:443', 'example.com:443', 'login.microsoftonline.com:80']) {
    assert.equal(destination('outlook', target, 123), null);
  }
});

test('temporary certificates, private SPKI, exact mTLS origin and CONNECT forwarding', async t => {
  const base = mkdtempSync(join(tmpdir(), 'oauth-operator-'));
  const dir = base + '/mtls';
  t.after(() => rmSync(base, {recursive:true,force:true}));
  execFileSync(fileURLToPath(new URL('../../ingress/issue', import.meta.url)), [dir], {stdio:'ignore'});
  const client = certificate(base);
  assert.equal(client.origin, 'https://' + hostname);
  const read = f => readFileSync(dir + '/server/' + f);
  const server = https.createServer({
    cert: read('front.crt'), key: read('front.key'), ca: read('ca.crt'),
    requestCert: true, rejectUnauthorized: true,
  }, (req, res) => {
    const match = req.socket.authorized && req.socket.servername === hostname &&
      req.headers.host === hostname && req.url === '/healthz';
    res.writeHead(match ? 200 : 403);
    res.end(match ? 'ready' : 'denied');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const port = server.address().port;
  await ready(base, port);
  writeFileSync(dir + '/pin', 'unexpected');
  await assert.rejects(() => ready(base, port), /Unexpected host key/);
  const proxy = await tunnel('gmail', port);
  t.after(() => proxy.close());
  async function probe(mtls) {
    const req = http.request(proxy.url, {method:'CONNECT', path:hostname + ':443'});
    req.end();
    const [response, socket] = await once(req, 'connect');
    assert.equal(response.statusCode, 200);
    const stream = tls.connect({
      socket, servername:hostname, ca:read('ca.crt'),
      ...(mtls ? { key:readFileSync(client.keyPath), cert:readFileSync(client.certPath) } : {}),
    });
    stream.end('GET /healthz HTTP/1.1\r\nHost: ' + hostname + '\r\nConnection: close\r\n\r\n');
    let result = '';
    for await (const chunk of stream) result += chunk;
    return result;
  }
  assert.match(await probe(true), /^HTTP\/1\.1 200/);
  await assert.rejects(() => probe(false));
});
