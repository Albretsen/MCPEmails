import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { NextRequest } from 'next/server';
import { APP_STORE_URL, GOOGLE_PLAY_URL } from '../../src/lib/store-links.mjs';
import { GET } from './route.js';

const url = 'https://staging.mcpemails.com/get-app';
const request = (agent, headers = {}) => new NextRequest(url + '?next=https://elsewhere.example&locale=fr', {
  headers: { 'user-agent': agent, ...headers },
});

test('the scanner selects only a fixed store destination, never a query parameter', () => {
  for (const [ua, expected] of [
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', APP_STORE_URL],
    ['Mozilla/5.0 (iPad; CPU OS 17_1 like Mac OS X)', APP_STORE_URL],
    ['Mozilla/5.0 (Linux; Android 15)', GOOGLE_PLAY_URL],
  ]) {
    const response = GET(request(ua));
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), expected);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('set-cookie'), null);
  }
});

test('unknown scanners get two localized links without a redirect, scripts or a second QR', async () => {
  const response = GET(request('Macintosh', { 'accept-language': 'nb-NO,en;q=0.8' }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const html = await response.text();
  assert.match(html, /lang="nb"/);
  assert.match(html, /Last ned fra App Store/);
  assert.ok(html.includes(APP_STORE_URL) && html.includes(GOOGLE_PLAY_URL));
  assert.doesNotMatch(html, /elsewhere|<script|\/get-app/);
});

test('scanning from an unsupported location or deployment cannot open either store', async t => {
  const saved = process.env;
  t.after(() => { process.env = saved; });
  for (const env of [{}, { EU_SELF_HOSTED: '1' }]) {
    process.env = env;
    const response = GET(request('iPhone', { 'x-vercel-ip-country': env.EU_SELF_HOSTED ? 'US' : 'cn' }));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.headers.get('location'), null);
    assert.doesNotMatch(await response.text(), /<a |apps.apple.com|play.google.com/);
  }
});

test('/get-app reaches its handler through the proxy with or without a session', async t => {
  // Mock Auth only. Exercise the actual routing, signed-in checks and CSP.
  let user = null;
  mock.module('@supabase/ssr', { namedExports: {
    createServerClient: () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
  } });
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = { APP_ENV: 'staging', EMAIL_RECIPIENT_ALLOWLIST: 'tester@example.test' };
  const { default: proxy, config } = await import('../../proxy.ts');
  const matches = new RegExp('^' + config.matcher[0] + '$');
  assert.equal(matches.test('/get-app'), true);
  assert.equal(matches.test('/phone/get-app-staging.svg'), false);
  for (user of [null, { id: 'test', email: 'tester@example.test' }]) {
    const scan = request('Android');
    const response = await proxy(scan);
    assert.equal(response.headers.get('x-middleware-next'), '1');
    assert.equal(response.headers.get('location'), null);
    assert.equal(response.headers.get('x-middleware-rewrite'), null);
    assert.equal(GET(scan).headers.get('location'), GOOGLE_PLAY_URL);
  }
});
