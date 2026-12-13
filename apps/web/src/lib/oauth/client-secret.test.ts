import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateClientSecret,
  generateConfidentialClientId,
  hashClientSecret,
  presentedSecret,
  secretMatchesAny,
  validateConfidentialRedirectUris,
} from './client-secret.ts';

test('generated ids and secrets are prefixed, random, and hashed', () => {
  const a = generateClientSecret();
  const b = generateClientSecret();
  assert.match(a.secret, /^mcps_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a.secret, b.secret);
  assert.equal(a.hash, hashClientSecret(a.secret));
  assert.ok(a.secret.startsWith(a.prefix));
  assert.ok(!a.hash.includes(a.secret));
  assert.match(generateConfidentialClientId(), /^mcpc_[A-Za-z0-9_-]{22}$/);
});

test('secretMatchesAny', () => {
  const { secret, hash } = generateClientSecret();
  assert.equal(secretMatchesAny(secret, [hash]), true);
  assert.equal(secretMatchesAny(secret, ['00', hash]), true);
  assert.equal(secretMatchesAny(secret + 'x', [hash]), false);
  assert.equal(secretMatchesAny('', [hash]), false);
  assert.equal(secretMatchesAny(secret, []), false);
});

test('presentedSecret', () => {
  assert.deepEqual(presentedSecret(null, undefined), { kind: 'none' });
  assert.deepEqual(presentedSecret('a', undefined), { kind: 'ok', secret: 'a', method: 'client_secret_basic' });
  assert.deepEqual(presentedSecret(null, 'b'), { kind: 'ok', secret: 'b', method: 'client_secret_post' });
  assert.equal(presentedSecret('a', 'b').kind, 'invalid');
});

test('redirect URIs: https only, deduped, newline or comma separated', () => {
  assert.deepEqual(
    validateConfidentialRedirectUris('https://a.example/cb\nhttps://b.example/cb, https://a.example/cb'),
    { ok: true, uris: ['https://a.example/cb', 'https://b.example/cb'] },
  );
  assert.equal(validateConfidentialRedirectUris('http://a.example/cb').ok, false);
  assert.equal(validateConfidentialRedirectUris('https://a.example/cb#x').ok, false);
  assert.equal(validateConfidentialRedirectUris('').ok, false);
  assert.equal(validateConfidentialRedirectUris('javascript:alert(1)').ok, false);
});
