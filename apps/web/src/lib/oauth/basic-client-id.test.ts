import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basicClientId, resolveTokenClientId } from './basic-client-id.ts';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

test('no header is absent', () => {
  assert.equal(basicClientId(null).kind, 'absent');
  assert.equal(basicClientId('').kind, 'absent');
});

test('Bearer is not client auth', () => {
  assert.equal(basicClientId('Bearer abc').kind, 'absent');
});

test('Basic id:secret yields the id and the secret', () => {
  const r = basicClientId(`Basic ${b64('mcpc_123:whatever')}`);
  assert.deepEqual(r, { kind: 'ok', clientId: 'mcpc_123', clientSecret: 'whatever' });
});

test('Basic secret is form-decoded and may contain a colon', () => {
  const r = basicClientId(`Basic ${b64('abc:s%2Bx:y')}`);
  assert.deepEqual(r, { kind: 'ok', clientId: 'abc', clientSecret: 's+x:y' });
});

test('scheme is case-insensitive', () => {
  assert.equal(basicClientId(`basic ${b64('abc:x')}`).kind, 'ok');
});

test('form-urlencoded id is decoded (RFC 6749 2.3.1)', () => {
  const r = basicClientId(`Basic ${b64('https%3A%2F%2Fexample.com%2Fc.json:s')}`);
  assert.deepEqual(r, { kind: 'ok', clientId: 'https://example.com/c.json', clientSecret: 's' });
});

test('id without colon is accepted', () => {
  assert.deepEqual(basicClientId(`Basic ${b64('abc')}`), { kind: 'ok', clientId: 'abc', clientSecret: null });
});

test('empty id or garbage is invalid', () => {
  assert.equal(basicClientId(`Basic ${b64(':secret')}`).kind, 'invalid');
  assert.equal(basicClientId('Basic !!!').kind, 'invalid');
  assert.equal(basicClientId('Basic %zz').kind, 'invalid');
});

test('resolve: body only', () => {
  assert.deepEqual(resolveTokenClientId(' abc ', null), { ok: true, clientId: 'abc', basicSecret: null });
});

test('resolve: header only (Gemini Enterprise default)', () => {
  assert.deepEqual(resolveTokenClientId(undefined, `Basic ${b64('abc:s')}`), { ok: true, clientId: 'abc', basicSecret: 's' });
});

test('resolve: both and equal', () => {
  assert.deepEqual(resolveTokenClientId('abc', `Basic ${b64('abc:s')}`), { ok: true, clientId: 'abc', basicSecret: 's' });
});

test('resolve: both and different is refused', () => {
  const r = resolveTokenClientId('abc', `Basic ${b64('xyz:s')}`);
  assert.equal(r.ok, false);
});

test('resolve: neither is invalid_request', () => {
  const r = resolveTokenClientId(undefined, null);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error, 'invalid_request');
});

test('resolve: malformed Basic is invalid_client', () => {
  const r = resolveTokenClientId('abc', 'Basic !!!');
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error, 'invalid_client');
});
