/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { appleSignIn } from '../src/auth/apple.ts';
import { AuthError } from '../src/auth/api.ts';

function fixture() {
  const values = ['state', 'nonce'];
  const operations: string[] = [];
  const flow = {
    enabled: async () => true,
    random: async () => values.shift()!,
    digest: async (value: string) => 'hashed-' + value,
    authorize: async (options: { state: string; nonce: string }) => {
      operations.push('authorize');
      assert.deepEqual(options, { state: 'state', nonce: 'hashed-nonce' });
      return { state: 'state', identityToken: 'identity', user: 'subject' };
    },
    exchange: async (token: string, nonce: string, subject: string) => {
      assert.equal(subject, 'subject');
      operations.push('exchange');
      assert.equal(token, 'identity');
      assert.equal(nonce, 'nonce');
      return { id: '1', email: 'test@example.com', access: 'short', refresh: 'rotate', expiresAt: 1000 };
    },
  };
  return { operations, flow };
}

test('Apple receives the digest and a separate state, Supabase receives the raw nonce', async () => {
  const { flow, operations } = fixture();
  assert.equal((await appleSignIn(flow))?.id, '1');
  assert.deepEqual(operations, ['authorize', 'exchange']);
});

test('disabled Apple configuration never opens a native account prompt', async () => {
  const { flow, operations } = fixture();
  await assert.rejects(appleSignIn({ ...flow, enabled: async () => false }), /isn’t available right now/);
  assert.deepEqual(operations, []);
});

test('native cancellation is silent, while a missing token or incorrect state fails closed', async () => {
  const { flow, operations } = fixture();
  const cancel = async () => { throw { code: 'ERR_REQUEST_CANCELED' }; };
  assert.equal(await appleSignIn({ ...flow, authorize: cancel }), null);
  for (const credential of [{ state: 'other', identityToken: 'identity' }, { state: 'state', identityToken: null }]) {
    const fresh = fixture();
    await assert.rejects(appleSignIn({ ...fresh.flow, authorize: async () => ({ ...credential, user: 'subject' }) }), AuthError);
    assert.deepEqual(fresh.operations, []);
  }
  assert.deepEqual(operations, []);
});

test('Apple authorization failure points to Settings and stops before token exchange', async () => {
  const { flow, operations } = fixture();
  const authorize = async () => { throw { code: 'ERR_REQUEST_FAILED' }; };
  await assert.rejects(appleSignIn({ ...flow, authorize }), /Apple Account in Settings/);
  assert.deepEqual(operations, []);
});

test('server admission failures retain their own message after Apple authorization', async () => {
  const { flow } = fixture();
  const denied = new AuthError('This account isn’t permitted on staging.');
  await assert.rejects(appleSignIn({ ...flow, exchange: async () => { throw denied; } }),
    error => error === denied);
});
