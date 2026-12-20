import test from 'node:test';
import assert from 'node:assert/strict';
import { connectorReturn, connectorFragment, connectorLogin, recoveryCallback, recoveryReturn } from './connector-return.mjs';

const request = '/authorize?' + new URLSearchParams({
  client_id: 'client', redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
  scope: 'read:email search:email', state: 'a+b&c=d', code_challenge: 'xyz',
  code_challenge_method: 'S256', resource: 'https://example.com/api/mcp', mcpe_entry: 'signup',
});
const origin = 'https://example.com';

test('retry preserves nested PKCE and state, including SSO login', () => {
  const resume = new URLSearchParams(connectorFragment(request).slice(1)).get('resume');
  assert.equal(resume, request);
  const login = new URL(connectorLogin(resume, '/login?sso=1'), origin);
  assert.equal(login.searchParams.get('redirect'), request);
  assert.equal(login.searchParams.get('sso'), '1');
  assert.equal(connectorReturn(request + '&code=no&access_token=no'), request);
});

test('only an unambiguous internal consent request can resume', () => {
  for (const path of [undefined, '/dashboard', '//example.com', 'https://example.com/authorize',
    '/authorize?client_id=alone', request + '#fragment', request + '&client_id=another']) {
    assert.equal(connectorLogin(path), '/login');
    assert.equal(connectorFragment(path), '');
    assert.equal(recoveryCallback(origin, path), origin + '/auth/callback?next=/reset-password');
  }
});

test('recovery email contains no connector request and needs matching browser cookie', t => {
  globalThis.document = { cookie: '' };
  t.after(() => { delete globalThis.document; });
  const url = new URL(recoveryCallback(origin, request));
  assert.deepEqual([...url.searchParams.keys()], ['next', 'resume']);
  assert.match(url.searchParams.get('resume'), /^[0-9a-f-]{36}$/);
  const cookie = document.cookie;
  assert.match(cookie, /Max-Age=900; Path=\/auth\/callback; Secure; SameSite=Lax/);
  assert.equal(recoveryReturn(url.searchParams, cookie), request);
  assert.equal(recoveryReturn(url.searchParams, null), '');
  recoveryCallback(origin, request);
  assert.equal(recoveryReturn(url.searchParams, document.cookie), '');
  url.searchParams.set('next', '/dashboard');
  assert.equal(recoveryReturn(url.searchParams, cookie), '');
});
