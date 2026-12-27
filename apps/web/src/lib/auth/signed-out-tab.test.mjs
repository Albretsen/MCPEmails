import test from 'node:test';
import assert from 'node:assert/strict';
import { hasSessionCookie, openFresh, watchSignedOut } from './signed-out-tab.mjs';

const SESSION = 'theme=dark; sb-abc-auth-token.0=base64-x; sb-abc-auth-token.1=y';

function page(cookie) {
  const document = Object.assign(new EventTarget(), { cookie, visibilityState: 'visible' });
  const went = [];
  const location = { pathname: '/dashboard/usage', search: '?a=1&b=2', replace: (u) => went.push(u), assign: (u) => went.push(['assign', u]) };
  return Object.assign(new EventTarget(), { document, location, went });
}
const LOGIN = '/login?redirect=%2Fdashboard%2Fusage%3Fa%3D1%26b%3D2';

test('the session cookie is recognised whole or chunked, and nothing else counts', () => {
  assert.equal(hasSessionCookie(SESSION), true);
  assert.equal(hasSessionCookie('sb-abc-auth-token=v'), true);
  assert.equal(hasSessionCookie('sb-abc-auth-token-code-verifier=v'), false);
  assert.equal(hasSessionCookie('sb-abc-auth-token='), false);
  assert.equal(hasSessionCookie(''), false);
});

for (const [name, fire] of [
  ['tab switch', (p) => p.document.dispatchEvent(new Event('visibilitychange'))],
  ['focus', (p) => p.dispatchEvent(new Event('focus'))],
  ['page restored by the browser', (p) => p.dispatchEvent(new Event('pageshow'))],
]) {
  test(`${name}: signed in stays, signed out goes to sign-in once with the way back`, () => {
    const p = page(SESSION);
    watchSignedOut(p);
    fire(p);
    assert.deepEqual(p.went, []);
    p.document.cookie = 'theme=dark';
    fire(p); fire(p);
    assert.deepEqual(p.went, [LOGIN]);
  });
}

test('a hidden tab waits until it is shown', () => {
  const p = page(SESSION);
  watchSignedOut(p);
  p.document.cookie = '';
  p.document.visibilityState = 'hidden';
  p.document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(p.went, []);
});

test('a cookie that was never readable causes no redirect, so no loop', () => {
  const p = page('');
  watchSignedOut(p);
  p.dispatchEvent(new Event('focus'));
  assert.deepEqual(p.went, []);
});

test('cleanup stops the watch', () => {
  const p = page(SESSION);
  watchSignedOut(p)();
  p.document.cookie = '';
  p.dispatchEvent(new Event('focus'));
  p.dispatchEvent(new Event('pageshow'));
  p.document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(p.went, []);
});

test('openFresh loads a new document', () => {
  const p = page(SESSION);
  openFresh('/', p);
  assert.deepEqual(p.went, [['assign', '/']]);
});
