import assert from 'node:assert/strict';
import test from 'node:test';
import { validateImapCredential } from './validate-imap.ts';

test('only the weak DH error gets provider guidance, without leaking TLS diagnostics', async () => {
  for (const [code, expected] of [
    ['ERR_SSL_DH_KEY_TOO_SMALL', 'TLS_DH_KEY_TOO_SMALL'],
    ['ERR_SSL_WRONG_VERSION_NUMBER', 'TLS_HANDSHAKE_FAILED'],
  ]) {
    const result = await validateImapCredential({
      host: 'imap.example.test', port: 993, email: 'user@example.test', password: 'unused',
      tunnel: async () => { throw Object.assign(new Error('private diagnostic'), { code }); },
    });
    assert.ok(!result.ok);
    assert.equal(result.phase, 'tls');
    assert.equal(result.code, expected);
    assert.doesNotMatch(JSON.stringify(result), /private diagnostic/);
  }
});
