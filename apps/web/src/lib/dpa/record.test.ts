import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptance, challenge, current, details, retrieve, standardDocument } from './record.ts';
import { approvedDigest as digest, approvedVersion as version, signingMode, signingPath } from '../../../app/[locale]/dpa/sign/config.mjs';
import { decryptToken, encryptToken } from '../crypto.ts';

process.env.ENCRYPTION_KEY = 'd'.repeat(64);
const signer = { userId: 'one', email: 'signer@example.test', preview: false };
const fields = { company: 'Example', address: '1 Place du Test', name: 'Zoë', role: 'Directrice' };
const form = { ...fields, signedName: 'Zoe\u0308', authorized: true, accept: true };

test('production requires a canonical production deployment, staging can only preview', async () => {
  const live = { VERCEL_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://mcpemails.com' };
  const staging = { ...live, APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_APP_URL: 'https://staging.mcpemails.com' };
  assert.equal(signingMode(staging), 'preview');
  assert.equal(signingMode(live), 'live');
  assert.equal(signingPath('fr', live), '/fr/dpa/sign');
  assert.equal(signingPath('en', live), '/dpa/sign');
  for (const env of [{}, { ...live, VERCEL_ENV: 'preview' }, { ...live, DPA_SIGNING_DISABLED: '1' },
    { ...live, APP_ENV: 'staging' }, { ...staging, NEXT_PUBLIC_APP_URL: live.NEXT_PUBLIC_APP_URL }]) {
    assert.equal(signingPath('en', env), null);
  }
  assert.ok((await standardDocument()).length > 0);
});

test('one-hour challenge binds the account, verified email, deployment and exact agreement', () => {
  const now = Date.now();
  const body = { version, digest, challenge: challenge(signer, now) };
  assert.ok(current(signer, body, now));
  assert.ok(!current(signer, body, now + 3600000));
  for (const changed of [{ preview: true }, { email: 'another@example.test' }, { userId: 'two' }]) {
    assert.ok(!current({ ...signer, ...changed }, body));
  }
  for (const changed of [{ version: 'other' }, { digest: 'other' }, { challenge: 'bad' }]) {
    assert.ok(!current(signer, { ...body, ...changed }));
  }
});

test('requires authority, consent, matching normalized typed name and safe printable details', () => {
  assert.deepEqual(details({ ...form, email: 'forged', preview: true }), fields);
  for (const bad of [{ signedName: 'other' }, { authorized: 'true' }, { accept: false }, { role: '' },
    { address: 'x'.repeat(181) }, { company: 'A\u202E' }, { name: '  ', signedName: '  ' }]) {
    assert.equal(details({ ...form, ...bad }), null);
  }
});

test('retrieval preserves original email and rejects swapped, altered or preview records', () => {
  const { row, signed } = acceptance(signer, fields);
  assert.ok(!JSON.stringify(row).includes(signer.email));
  assert.deepEqual(retrieve({ ...signer, email: 'updated@example.test' }, row), signed);
  assert.throws(() => retrieve({ ...signer, preview: true }, row));
  assert.throws(() => retrieve({ ...signer, userId: 'two' }, { ...row, user_id: 'two' }));
  assert.throws(() => retrieve(signer, { ...row, id: 'another' }));
  const altered = decryptToken(row.encrypted_record).replace(fields.name, 'Another');
  assert.throws(() => retrieve(signer, { ...row, encrypted_record: encryptToken(altered) }));
  assert.match(acceptance({ ...signer, preview: true }, fields).signed.statement, /nonbinding/);
});
