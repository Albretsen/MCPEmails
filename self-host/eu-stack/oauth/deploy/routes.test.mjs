import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFlow, host } from '../live/verify.mjs';
import { grantRoutes, dashboardRoutes } from './routes.mjs';

const config = { provider: 'gmail', email: 'operator@example.invalid', clientId: 'dummy',
  clientSecret: 'not-issued', loopbackCallback: true };
const row = { provider: config.provider, email: config.email, status: 'disconnected', verifiedAt: null };
const grant = (url, cookie) => ({
  method: 'GET', url, headers: { host, cookie },
  socket: { authorized: true, servername: host },
});

test('operator mTLS uses the existing loopback callback, consumes results once, and expires', async () => {
  let now = 0;
  const route = grantRoutes({
    list: () => [row],
    createFlow: () => createFlow(config, () => assert.fail('unexpected network'), () => now),
  }, () => now);
  assert.equal((await route(grant('/healthz')))[2], 'ready');
  for (const req of [
    { ...grant('/healthz'), socket: { authorized: false, servername: host } },
    { ...grant('/healthz'), headers: { host: 'localhost' } },
    { ...grant('/healthz'), socket: { authorized: true, servername: 'localhost' } },
    grant('/auth/outlook'), grant('/api/eu/accounts'), grant('/result'),
  ]) assert.equal((await route(req))[0], 403);
  const [status, headers] = await route(grant('/auth/gmail'));
  assert.equal(status, 303);
  const redirect = new URL(headers.Location);
  assert.equal(redirect.searchParams.get('redirect_uri'), 'http://localhost:3000/auth/gmail/callback');
  const cookie = headers['Set-Cookie'].split(';')[0];
  const callback = '/auth/gmail/callback?error=access_denied&state=' + redirect.searchParams.get('state');
  assert.equal((await route(grant(callback)))[0], 403);
  assert.equal((await route(grant(callback, cookie)))[1].Location, '/result');
  assert.equal((await route(grant('/result', cookie)))[2], 'failed');
  assert.equal((await route(grant('/result', cookie)))[2], 'Denied');
  await route(grant('/auth/gmail'));
  now += 600_001;
  assert.equal((await route(grant('/result', cookie)))[2], 'Denied');
});

test('dashboard needs gateway authentication and same-origin actions, and only returns status fields', async () => {
  const calls = [];
  const data = { ...row, clientSecret: 'redact', refreshToken: 'redact' };
  const route = dashboardRoutes({
    list: () => [data],
    refresh: provider => { calls.push(provider); return data; },
    disconnect: provider => { calls.push(provider); return data; },
  }, { dashboard: () => 'html', navScript: () => 'javascript' });
  const read = { host, 'x-eu-authenticated': '1' };
  const write = { ...read, origin: 'https://' + host, 'x-eu-action': '1' };
  const get = (url, headers = read) => route({ method: 'GET', url, headers });
  const post = (url, headers = write) => route({ method: 'POST', url, headers });
  const op = '/api/eu/gmail/disconnect';
  for (const request of [
    get('/dashboard/providers', { host }), get('/api/eu/accounts', { host }),
    get('/api/eu/accounts', { ...read, cookie: 'unexpected' }),
    get('/auth/gmail'), get('/result'), get(op), post(op, read), post(op + '?foo'),
    post(op, { ...write, origin: 'http://' + host }), post('/api/eu/outlook/disconnect'),
  ]) assert.equal((await request)[0], 403);
  assert.deepEqual(calls, []);
  assert.equal((await get('/dashboard/providers'))[2], 'html');
  assert.equal((await get('/eu-provider-link.js', { host }))[2], 'javascript');
  assert.deepEqual(JSON.parse((await get('/api/eu/accounts'))[2]), [row]);
  assert.deepEqual(JSON.parse((await post('/api/eu/gmail/refresh'))[2]), row);
  assert.deepEqual(JSON.parse((await post(op))[2]), row);
  assert.deepEqual(calls, ['gmail', 'gmail']);
});

test('drops abandoned proof state after ten minutes without needing another request', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Freeze the wall clock to distinguish timer cleanup from the request guard.
  const route = grantRoutes({
    list: () => [row],
    createFlow: () => () => [200, {}, 'pending'],
  }, () => 0);
  assert.equal((await route(grant('/auth/gmail')))[2], 'pending');
  t.mock.timers.tick(600_001);
  assert.equal((await route(grant('/auth/gmail/callback')))[0], 403);
});
