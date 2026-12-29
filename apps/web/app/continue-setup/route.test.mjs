import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { NextRequest } from 'next/server';
import proxy from '../../proxy.ts';
import { setupLink } from '../../components/phone/continue-setup.mjs';
import { setupOrigin, setupPaths, setupSchemeLink, prepareFallback } from '../../public/phone/setup-fallback.mjs';
import { GET } from './[...step]/route.js';

function staging(t) {
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = {
    APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging',
    NEXT_PUBLIC_SUPABASE_URL: 'https://wwsstwvvkjfqmuuasecu.supabase.co',
    NEXT_PUBLIC_APP_URL: 'https://staging.mcpemails.com', VERCEL_REGION: 'arn1',
  };
}

test('only the managed staging link host and exact tasks serve a browser fallback', async t => {
  staging(t);
  const address = setupOrigin + '/continue-setup/inbox';
  for (const url of [address + '/claude', address + '?next=https://bad.example',
    address + '/', setupOrigin + '/continue-setup/assistant/other',
    address.replace(setupOrigin, 'https://staging.mcpemails.com')]) {
    assert.equal(GET(new Request(url)).status, 404);
  }
  assert.equal(GET(new Request(address, { headers: { host: 'bad.example' } })).status, 404);
  process.env.APP_ENV = 'production';
  assert.equal(GET(new Request(address)).status, 404);
});

test('the proxy passes the fallback and its module without cookies, sign-in, or analytics', async t => {
  staging(t);
  for (const path of [...setupPaths, '/phone/setup-fallback.mjs']) {
    const request = new NextRequest(setupOrigin + path, { headers: {
      'user-agent': 'iPhone', 'accept-language': 'nb-NO', 'x-nonce': 'forged',
    } });
    const response = await proxy(request);
    assert.equal(response.headers.get('x-middleware-next'), '1');
    assert.equal(response.headers.get('location'), null);
    assert.equal(response.headers.get('set-cookie'), null);
    if (path.endsWith('.mjs')) continue;
    const nonce = request.headers.get('x-nonce');
    assert.notEqual(nonce, 'forged');
    assert.ok(response.headers.get('content-security-policy').includes("'nonce-" + nonce + "'"));
    const result = GET(request);
    assert.equal(result.status, 200);
    assert.match(result.headers.get('cache-control'), /no-store/);
    assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
    const body = await result.text();
    assert.ok(body.includes('nonce="' + nonce + '"'));
    assert.match(body, /Tilbake til oppsettet/);
    assert.match(body, /prepareFallback\(window, 'ios'\)/);
    assert.doesNotMatch(body, /forged|posthog|apps\.apple|play\.google|_next|account=/);
  }
});

test('fallback clears the fragment and opens nothing unless the user chooses a link', async t => {
  staging(t);
  const link = await setupLink('ios', { step: 'inbox', userId: 'viewer', workspaceId: 'work' });
  const html = await GET(new Request(link)).text();
  for (const platform of ['ios', 'android', 'desktop']) {
    const { window } = new JSDOM(html, { url: link });
    const closed = t.mock.method(window, 'close', () => {});
    t.mock.method(window, 'setTimeout', () => {});
    prepareFallback(window, platform);
    const { document, location } = window;
    assert.equal(location.hash, '');
    assert.equal(closed.mock.callCount(), 0);
    assert.equal(document.querySelector('details').hidden, platform === 'desktop');
    assert.equal(document.querySelector('details a').getAttribute('href'), setupSchemeLink(platform, link));
    const back = document.querySelector('main > a');
    assert.equal(back.href, 'https://staging.mcpemails.com/dashboard');
    if (platform !== 'desktop') {
      back.click();
      assert.equal(closed.mock.callCount(), 1);
    }
  }
  for (const invalid of [link + '#', link + '&next=evil', link.replace('#', '?'), link.replace('inbox', 'approve'),
    link.replace(setupOrigin, 'https://other.example'), link.slice(0, -1), link + '\n']) {
    assert.equal(setupSchemeLink('ios', invalid), null);
  }
});

test('a browser reusing the setup tab goes back instead of reopening the dashboard', async t => {
  staging(t);
  const link = await setupLink('android', { step: 'inbox', userId: 'viewer', workspaceId: 'work' });
  const html = await GET(new Request(link)).text();
  const { window } = new JSDOM(html, { url: setupOrigin });
  window.history.pushState(null, '', link);
  const back = t.mock.method(window.history, 'back', () => {});
  const close = t.mock.method(window, 'close', () => {});
  prepareFallback(window, 'android');
  window.document.querySelector('main > a').click();
  assert.equal(back.mock.callCount(), 1);
  assert.equal(close.mock.callCount(), 0);
});
