import assert from 'node:assert/strict';
import test from 'node:test';
import { eager, tokenSubject } from './eager.mjs';

const token = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

test('eager starts a lazy builder before anyone awaits it', async () => {
  let started = false;
  const read = eager({ then(resolve) { started = true; resolve('row'); } });
  await new Promise((r) => setImmediate(r));
  assert.equal(started, true);
  assert.equal(await read, 'row');
});

test('eager: an early failure is not unhandled, and still reaches the await', async () => {
  const seen = [];
  const listen = (err) => seen.push(err);
  process.on('unhandledRejection', listen);
  const read = eager(Promise.reject(new Error('down')));
  await new Promise((r) => setTimeout(r, 10));
  process.off('unhandledRejection', listen);
  assert.deepEqual(seen, []);
  await assert.rejects(read, /down/);
});

test('tokenSubject reads sub and refuses anything else', () => {
  assert.equal(tokenSubject(token({ sub: 'user-1' })), 'user-1');
  for (const bad of [null, undefined, '', 'x', 'a.b.c', token({}), token({ sub: 7 }), token(null)]) {
    assert.equal(tokenSubject(bad), null);
  }
});
