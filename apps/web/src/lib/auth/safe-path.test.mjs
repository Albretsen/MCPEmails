import test from 'node:test';
import assert from 'node:assert/strict';
import { safeReturnPath } from './safe-path.mjs';
import { switchAccountLoginUrl } from './switch-account.ts';

test('keeps paths on this site exactly as given', () => {
  for (const p of ['/', '/dashboard', '/authorize?client_id=a&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb&scope=a%20b', '/dashboard?next=//x#frag', '/a//b']) {
    assert.equal(safeReturnPath(p), p);
  }
});

test('refuses anything that resolves to another site', () => {
  for (const p of ['//x.test', '/\\x.test', '/\t/x.test', '/\n/x.test', '/\r/x.test', '\t//x.test', 'https://x.test', 'javascript:alert(1)', '/.//x.test', '/a\\b', '', null, undefined, ['/a'], 1]) {
    assert.equal(safeReturnPath(p), null, JSON.stringify(p));
  }
});

test('the switch-account link carries only a safe path', () => {
  assert.equal(switchAccountLoginUrl('/authorize?a=1'), '/login?redirect=%2Fauthorize%3Fa%3D1');
  assert.equal(switchAccountLoginUrl('/\t/x.test'), '/login');
});
