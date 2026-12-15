import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { openAccounts, revokeStagingGoogle } from './accounts.mjs';
import { host } from '../live/verify.mjs';

function fixture(t, provider = 'gmail') {
  const directory = mkdtempSync(join(tmpdir(), 'private-grants-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const gmail = provider === 'gmail';
  const email = 'allowed@example.invalid';
  const account = { provider, email, clientId: 'test-client', loopbackCallback: true,
    ...(gmail ? { clientSecret: 'test-secret' } : { personalDesktop: true }) };
  const flags = {};
  const used = [];
  let next = 0;
  let time = 10_000;
  const token = gmail ? 'https://oauth2.googleapis.com/token' :
    'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
  const scope = gmail ? 'openid email https://www.googleapis.com/auth/gmail.metadata' : 'User.Read Mail.ReadBasic';
  const identity = gmail ? 'https://openidconnect.googleapis.com/v1/userinfo' :
    'https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName';
  const mailbox = gmail ? 'https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress' :
    'https://graph.microsoft.com/v1.0/me/mailFolders/inbox?$select=id';
  async function send(url, options) {
    assert.equal(options.redirect, 'error');
    if (url === token) {
      const form = options.body;
      if (form.get('grant_type') === 'refresh_token') {
        used.push(form.get('refresh_token'));
        if (flags.unavailable) return Response.json({ error: 'invalid_grant' }, { status: flags.unavailable });
        if (flags.revoked) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      return Response.json({
        token_type: 'Bearer', access_token: 'private-access',
        scope: flags.broad ? scope + ' Mail.ReadWrite' : scope,
        refresh_token: flags.preserve ? undefined : 'private-rotation-' + ++next,
      });
    }
    if (url === identity) {
      if (flags.offline) throw Error('temporary failure');
      const id = flags.changed ? 'another' : 'private-subject';
      const address = flags.mismatch ? 'wrong@example.invalid' : email;
      return Response.json(gmail ? { email: address, sub: id, email_verified: true } : { id, mail: address });
    }
    assert.equal(url, mailbox);
    return Response.json(gmail ? { emailAddress: email } : { id: 'folder' });
  }
  const options = { directory, accounts: [account], key: randomBytes(32), send, now: () => ++time };
  const restart = () => openAccounts(options);
  async function start(store) {
    const route = store.createFlow(provider);
    const path = '/auth/' + provider;
    let cookie;
    const get = url => route({ url, method: 'GET', headers: { host, cookie }, socket: { authorized: true, servername: host } });
    const [status, headers] = await get(path);
    assert.equal(status, 303);
    cookie = headers['Set-Cookie'].split(';')[0];
    const state = new URL(headers.Location).searchParams.get('state');
    return async () => {
      const [code] = await get(path + '/callback?state=' + state + '&code=mock');
      if (code !== 303) return 'denied';
      return (await get('/result'))[2];
    };
  }
  return { flags, used, restart, start, options, path: join(directory, provider + '.grant') };
}

// Read only our synthetic test data. Assert the plaintext contents of the
// encrypted marker and exercise migration of the deployed version 1 layout.
function grantFile({ path, options }) {
  const [{ provider, email, clientId, personalDesktop }] = options.accounts;
  const binding = Buffer.from(JSON.stringify(['eu-operator-v1', provider, email, clientId, !!personalDesktop]));
  return {
    read() {
      const raw = readFileSync(path);
      const decoder = createDecipheriv('aes-256-gcm', options.key, raw.subarray(0, 12));
      decoder.setAAD(binding);
      decoder.setAuthTag(raw.subarray(12, 28));
      return JSON.parse(Buffer.concat([decoder.update(raw.subarray(28)), decoder.final()]).toString());
    },
    writeLegacy(value) {
      const iv = randomBytes(12);
      const encoder = createCipheriv('aes-256-gcm', options.key, iv);
      encoder.setAAD(binding);
      const body = Buffer.concat([encoder.update(JSON.stringify(value)), encoder.final()]);
      writeFileSync(path, Buffer.concat([iv, encoder.getAuthTag(), body]));
    },
  };
}

for (const provider of ['gmail', 'outlook']) {
  test(provider + ' retains grants on transient failure and removes rejected credentials, including previous revisions', async t => {
    const trial = fixture(t, provider);
    const { flags, used, restart, start } = trial;
    const file = grantFile(trial);
    const store = restart();
    assert.equal(await (await start(store))(), 'verified');
    const original = file.read();
    for (const code of [429, 503]) {
      flags.unavailable = code;
      assert.equal((await store.refresh(provider)).status, 'error');
      assert.equal(file.read().refreshToken, original.refreshToken);
    }
    flags.unavailable = null;
    flags.revoked = true;
    assert.equal((await store.refresh(provider)).status, 'reconnect');
    const marker = { status: 'reconnect', refreshToken: '[removed]', subject: '[removed]', verifiedAt: null };
    assert.deepEqual(file.read(), marker);
    const count = used.length;
    file.writeLegacy({ ...original, status: 'reconnect' });
    assert.equal((await restart().refresh(provider)).status, 'reconnect');
    assert.deepEqual(file.read(), marker);
    assert.equal(used.length, count);
  });

  test(provider + ' encrypts grants and refreshes after restart, preserving every rotation', async t => {
    const { used, restart, start, options, path, flags } = fixture(t, provider);
    const store = restart();
    assert.equal(store.list()[0].status, 'disconnected');
    assert.equal(await (await start(store))(), 'verified');
    assert.deepEqual(used, ['private-rotation-1']);
    assert.deepEqual(Object.keys(store.list()[0]), ['provider', 'email', 'status', 'verifiedAt']);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    const raw = readFileSync(path);
    for (const marker of ['private-', options.accounts[0].email, 'test-secret']) assert.ok(!raw.includes(marker));
    writeFileSync(path + '.' + 'a'.repeat(24), raw);
    const resumed = restart();
    assert.deepEqual(readdirSync(options.directory), [provider + '.grant']);
    const stop = resumed.startWorker();
    await setImmediate();
    stop();
    assert.equal(resumed.list()[0].status, 'connected');
    assert.notEqual(resumed.list()[0].verifiedAt, store.list()[0].verifiedAt);
    assert.deepEqual(used, ['private-rotation-1', 'private-rotation-2']);
    await Promise.all([resumed.refresh(provider), resumed.refresh(provider)]);
    assert.deepEqual(used.slice(-2), ['private-rotation-3', 'private-rotation-4']);
    flags.offline = true;
    assert.equal((await resumed.refresh(provider)).status, 'error');
    flags.offline = false;
    flags.preserve = true;
    assert.equal((await restart().refresh(provider)).status, 'connected');
    assert.equal((await restart().refresh(provider)).status, 'connected');
    assert.deepEqual(used.slice(-2), ['private-rotation-6', 'private-rotation-6']);
  });

  test(provider + ' rejects wrong account, stale callbacks and revoked grants, supports reconnect', async t => {
    const { flags, start, restart, used, options } = fixture(t, provider);
    const store = restart();
    flags.mismatch = true;
    assert.equal(await (await start(store))(), 'failed');
    assert.equal(store.list()[0].status, 'disconnected');
    flags.mismatch = false;
    assert.equal(await (await start(store))(), 'verified');
    flags.revoked = true;
    assert.equal((await store.refresh(provider)).status, 'reconnect');
    const count = used.length;
    assert.equal((await restart().refresh(provider)).status, 'reconnect');
    assert.equal(used.length, count);
    flags.revoked = false;
    assert.equal(await (await start(store))(), 'verified');
    const stale = await start(store);
    assert.equal((await store.disconnect(provider)).status, 'disconnected');
    assert.equal(await stale(), 'denied');
    assert.equal(restart().list()[0].status, 'disconnected');
    assert.deepEqual(readdirSync(options.directory), []);
  });

  test(provider + ' refuses broad grants, changed subjects and modified or rebound files', async t => {
    const { flags, start, restart, options, path } = fixture(t, provider);
    const store = restart();
    assert.equal(await (await start(store))(), 'verified');
    flags.changed = true;
    assert.equal((await store.refresh(provider)).status, 'reconnect');
    flags.changed = false;
    assert.equal(await (await start(store))(), 'verified');
    flags.broad = true;
    assert.equal((await store.refresh(provider)).status, 'reconnect');
    assert.throws(() => openAccounts({ ...options, key: randomBytes(32) }));
    const other = { ...options.accounts[0], email: 'other@example.invalid' };
    assert.throws(() => openAccounts({ ...options, accounts: [other] }));
    assert.throws(() => openAccounts({ ...options, accounts: [...options.accounts, other] }));
    const raw = readFileSync(path);
    raw[31] ^= 1;
    writeFileSync(path, raw);
    assert.throws(restart);
  });
}

test('staging revoke requires exact project, address and authenticated grant, keeps local proof', async t => {
  const { options, start, restart, path } = fixture(t);
  const [account] = options.accounts;
  let calls = 0;
  const cfg = { ...options, pin: account.email, send: async (url, init) => {
    calls++;
    assert.equal(url, 'https://oauth2.googleapis.com/revoke');
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'POST');
    assert.deepEqual([...init.body.entries()], [['token', 'private-rotation-4']]);
    return new Response(null, { status: 200 });
  } };
  const wrong = restart();
  assert.equal(await (await start(wrong))(), 'verified');
  await assert.rejects(revokeStagingGoogle(cfg));
  await wrong.disconnect('gmail');
  account.clientId = '159776813561-uh8pfixture.apps.googleusercontent.com';
  await assert.rejects(revokeStagingGoogle(cfg));
  assert.equal(await (await start(restart()))(), 'verified');
  await assert.rejects(revokeStagingGoogle({ ...cfg, pin: 'wrong@example.invalid' }));
  await assert.rejects(revokeStagingGoogle({ ...cfg, key: randomBytes(32) }));
  await assert.rejects(revokeStagingGoogle({ ...cfg, accounts: [account, account] }));
  assert.equal(calls, 0);
  const original = readFileSync(path);
  await revokeStagingGoogle(cfg);
  assert.equal(calls, 1);
  assert.deepEqual(readFileSync(path), original);
  await assert.rejects(revokeStagingGoogle({ ...cfg, send: async () => new Response(null, { status: 400 }) }));
});
