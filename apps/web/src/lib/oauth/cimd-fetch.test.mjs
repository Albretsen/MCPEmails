// Exercise the real resolver without outbound traffic. Only DNS, sockets and
// the platform cache are replaced. All URL, host and document checks run.
import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { EventEmitter } from 'node:events';
import { promises as dns } from 'node:dns';
import https from 'node:https';

const endpoint = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const callback = 'https://claude.ai/api/mcp/auth_callback';
const metadata = { client_id: endpoint, redirect_uris: [callback], token_endpoint_auth_method: 'none',
  grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
let stored, cacheDown;
const shared = {
  async get() {
    if (cacheDown) throw Error('unavailable');
    return stored;
  },
  async set(key, value, options) {
    if (cacheDown) throw Error('unavailable');
    assert.equal(options.ttl, 300);
    stored = structuredClone(value);
  },
};
mock.module('@vercel/functions', { namedExports: { getCache: () => shared } });
const { resolveCimdClient, clearCimdCache, isClaudeMetadataUnavailable } = await import('./cimd.ts');
test.beforeEach(() => {
  stored = null;
  cacheDown = false;
  clearCimdCache();
});

function wire(t, replies, blocked = 0) {
  const calls = [];
  let lookups = 0;
  t.mock.method(dns, 'lookup', async () => {
    const answers = [{ address: '8.8.8.' + ++lookups, family: 4 }];
    if (blocked === lookups) answers.push({ address: '127.0.0.1', family: 4 });
    return answers;
  });
  t.mock.method(https, 'request', (options, receive) => {
    const req = new EventEmitter();
    const result = replies.shift();
    assert.ok(result, 'unexpected outbound attempt');
    const details = { options };
    options.lookup(options.hostname, {}, (error, address) => { details.address = address; });
    calls.push(details);
    req.setTimeout = ms => { details.timeout = ms; };
    req.destroy = error => { req.emit('error', error); req.emit('close'); };
    req.end = () => queueMicrotask(() => {
      if (result.error) return req.destroy(Object.assign(Error('sensitive text'), { code: result.error }));
      const res = new EventEmitter();
      res.statusCode = result.status ?? 200;
      res.headers = { location: result.location };
      res.destroy = () => req.emit('close');
      receive(res);
      res.emit('data', Buffer.from(result.text ?? JSON.stringify(result.body ?? metadata)));
      res.emit('end');
      req.emit('close');
    });
    return req;
  });
  return calls;
}

test('concurrent Claude requests share a pinned retry and validated results across GET and POST instances', async t => {
  const calls = wire(t, [{ error: 'ECONNRESET' }, { body: { ...metadata, unused: 'discard' } }]);
  const results = await Promise.all([resolveCimdClient(endpoint), resolveCimdClient(endpoint)]);
  assert.ok(results.every(r => r.ok));
  assert.deepEqual(calls.map(c => c.address), ['8.8.8.1', '8.8.8.2']);
  assert.ok(calls[0].timeout <= 1500 && calls[1].timeout <= 3000);
  for (const { options } of calls) {
    assert.equal(options.hostname, 'claude.ai');
    assert.equal(options.servername, 'claude.ai');
    assert.equal(options.agent, false);
    assert.notEqual(options.rejectUnauthorized, false);
  }
  assert.deepEqual(stored.doc, { client_id: endpoint, redirect_uris: [callback] });
  clearCimdCache();
  assert.ok((await resolveCimdClient(endpoint)).ok);
  assert.equal(calls.length, 2);
});

test('one temporary gateway failure recovers even when platform caching is unavailable', async t => {
  cacheDown = true;
  const calls = wire(t, [{ status: 503 }, {}]);
  assert.ok((await resolveCimdClient(endpoint)).ok);
  assert.equal(calls.length, 2);
});

test('a mixed public/private DNS answer on retry is refused before connecting', async t => {
  const calls = wire(t, [{ error: 'ECONNRESET' }], 2);
  const result = await resolveCimdClient(endpoint);
  assert.equal(result.code, 'host_not_allowed');
  assert.equal(calls.length, 1);
  assert.equal(stored, null);
});

test('no retry for invalid TLS, denial, rate limit, body cap, cross-origin redirect, or invalid document', async t => {
  const cases = [{ error: 'CERT_HAS_EXPIRED' }, { status: 403 }, { status: 429 }, { text: 'x'.repeat(65537) },
    { status: 302, location: 'https://elsewhere.test/' }, { body: { ...metadata, client_id: endpoint + 'x' } }];
  const total = cases.length;
  const calls = wire(t, cases);
  for (let i = 0; i < total; i++) {
    clearCimdCache();
    assert.equal((await resolveCimdClient(endpoint)).ok, false);
    assert.equal(calls.length, i + 1);
    assert.equal(stored, null);
  }
});

test('short failure cache and fixed retry budget apply only to the exact Claude client', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const calls = wire(t, [{ status: 502 }, { status: 504 }, { status: 502 }, {}]);
  const log = t.mock.method(console, 'warn', () => {});
  const first = await resolveCimdClient(endpoint);
  assert.ok(isClaudeMetadataUnavailable(endpoint, first));
  assert.deepEqual(log.mock.calls[0].arguments, ['oauth_cimd_claude_unavailable', { reason: 'http_504', retried: true }]);
  assert.equal((await resolveCimdClient(endpoint)).ok, false);
  assert.equal(calls.length, 2);
  assert.equal(stored, null);
  const other = endpoint + '?different=1';
  assert.equal(isClaudeMetadataUnavailable(other, await resolveCimdClient(other)), false);
  assert.equal(calls.length, 3);
  now += 3001;
  assert.ok((await resolveCimdClient(endpoint)).ok);
  assert.equal((await resolveCimdClient(other)).ok, false);
  assert.equal(calls.length, 4);
});

test('cache hydration never extends five-minute lifetime or skips document validation', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const calls = wire(t, [{ status: 404 }, { status: 404 }, { status: 404 }]);
  stored = { at: now - 299999, doc: metadata };
  assert.ok((await resolveCimdClient(endpoint)).ok);
  now += 2;
  assert.equal((await resolveCimdClient(endpoint)).ok, false);
  clearCimdCache();
  stored = { at: now, doc: { ...metadata, redirect_uris: ['https://elsewhere.test/callback'] } };
  assert.equal((await resolveCimdClient(endpoint)).ok, false);
  clearCimdCache();
  stored = { at: now + 5000, doc: metadata };
  assert.equal((await resolveCimdClient(endpoint)).ok, false);
  assert.equal(calls.length, 3);
});
