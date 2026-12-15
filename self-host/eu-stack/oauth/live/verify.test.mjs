import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createFlow, host } from './verify.mjs';

const google = 'https://www.googleapis.com/auth/';
const ms = 'https://login.microsoftonline.com/common/oauth2/v2.0/';
const graph = 'https://graph.microsoft.com/v1.0/';
const email = 'operator@example.invalid';
const spec = {
  gmail: {
    start: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    identity: 'https://openidconnect.googleapis.com/v1/userinfo',
    mailbox: 'https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress',
    request: 'openid email ' + google + 'gmail.metadata',
    consent: 'openid ' + google + 'userinfo.email ' + google + 'gmail.metadata',
  },
  outlook: {
    start: ms + 'authorize',
    token: ms + 'token',
    identity: graph + 'me?$select=id,mail,userPrincipalName',
    mailbox: graph + 'me/mailFolders/inbox?$select=id',
    request: 'offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.ReadBasic',
    consent: 'User.Read Mail.ReadBasic',
  },
};

function setup(provider, options = {}) {
  const endpoints = { ...spec[provider] };
  if (options.personalDesktop) {
    endpoints.start = endpoints.start.replace('/common/', '/consumers/');
    endpoints.token = endpoints.token.replace('/common/', '/consumers/');
  }
  const calls = [];
  const reports = [];
  const callbackOrigin = options.loopbackCallback === true ? 'http://localhost:3000' : 'https://' + host;
  let time = 0;
  const flow = createFlow({
    provider, email, clientId: 'client-id', clientSecret: options.personalDesktop ? undefined : 'secret',
    personalDesktop: options.personalDesktop, loopbackCallback: options.loopbackCallback,
  }, async (url, init) => {
    calls.push({ url, ...init });
    if (options.failAt === calls.length) throw Error('private upstream detail');
    if (url === endpoints.token) {
      if (options.refused) return Response.json({error:options.refused,error_description:'sensitive'}, {status:400});
      const first = calls.length === 1;
      return Response.json({
        access_token: first ? 'first' : 'second',
        token_type: 'Bearer', refresh_token: options.noRefresh ? undefined : 'refresh',
        scope: options.excess ? endpoints.consent + ' Mail.ReadWrite' :
          options.qualified ? 'https://graph.microsoft.com/Mail.ReadBasic https://graph.microsoft.com/User.Read' :
            endpoints.consent,
      });
    }
    if (url === endpoints.identity) {
      const identity = options.wrongAccount ? 'other@example.invalid' : email;
      const id = options.changed && calls.length > 3 ? 'different' : 'subject';
      return Response.json(provider === 'gmail'
        ? { sub: id, email: identity, email_verified: !options.unverified }
        : { id, mail: options.qualified ? null : identity, userPrincipalName: identity });
    }
    if (url === endpoints.mailbox) return Response.json(provider === 'gmail' ? { emailAddress: email } : { id: 'folder' });
    throw Error('Unexpected URL');
  }, () => time, message => reports.push(message));

  let cookie;
  const path = '/auth/' + provider;
  const get = (url, overrides = {}) => flow({
    url, method: 'GET', socket: { authorized: true, servername: host },
    headers: { host, cookie }, ...overrides,
  });
  async function start() {
    const [status, headers] = await get(path);
    assert.equal(status, 303);
    assert.match(headers['Set-Cookie'], /^__Host-eu-proof=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/);
    cookie = headers['Set-Cookie'].split(';')[0];
    const destination = new URL(headers.Location);
    const params = destination.searchParams;
    assert.equal(destination.origin + destination.pathname, endpoints.start);
    assert.equal(params.get('redirect_uri'), callbackOrigin + path + '/callback');
    assert.equal(params.get('scope'), endpoints.request);
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.equal(params.has('client_secret'), false);
    assert.equal(params.has('login_hint'), false);
    assert.match(params.get('state'), /^[\w-]{43}$/);
    return { challenge: params.get('code_challenge'), url: path + '/callback?state=' + params.get('state') + '&code=test' };
  }
  return { calls, reports, path, get, start, expire() { time = 600_001; } };
}

for (const [name, endpoints] of Object.entries(spec)) {
  test(name + ' exact private origin, certificate, request method and lifetime', async () => {
    const { get, start, calls, path, expire } = setup(name);
    assert.deepEqual(await get('/healthz'), [200, {}, 'ready']);
    assert.deepEqual(await get(path, { socket: { authorized: false, servername: host } }), [421]);
    assert.deepEqual(await get(path, { socket: { authorized: true, servername: 'other.invalid' } }), [421]);
    assert.deepEqual(await get(path, { headers: { host: 'other.invalid' } }), [421]);
    assert.deepEqual(await get(path, { method: 'POST' }), [405]);
    assert.deepEqual(await get(path, { headers: { host, 'sec-fetch-site': 'cross-site' } }), [403]);
    assert.deepEqual(await get(path + '?override=1'), [403]);
    const { url } = await start();
    assert.deepEqual(await get(path), [403]);
    assert.deepEqual(await get(url, { headers: { host } }), [403]);
    assert.deepEqual(await get(url + '&state=other'), [403]);
    assert.deepEqual(await get(url.replace('state=', 'state=other')), [403]);
    expire();
    assert.deepEqual(await get(url), [403]);
    assert.equal(calls.length, 0);
  });

  test(name + ' PKCE, one-use state, restricted mailbox probe, refresh and clean result', async () => {
    const { get, start, calls } = setup(name);
    const { challenge, url } = await start();
    const first = get(url);
    assert.deepEqual(await get(url), [403]);
    assert.deepEqual(await first, [303, { Location: '/result' }]);
    assert.deepEqual(await get('/result', { headers: { host } }), [403]);
    const [status, headers, body] = await get('/result');
    assert.equal(status, 200);
    assert.match(headers['Set-Cookie'], /Max-Age=0/);
    assert.equal(body, 'verified');
    assert.deepEqual(await get('/result'), [403]);
    assert.deepEqual(calls.map(c => c.url), Array(2).fill([endpoints.token, endpoints.identity, endpoints.mailbox]).flat());
    const form = calls[0].body;
    assert.equal(form.get('grant_type'), 'authorization_code');
    assert.equal(form.get('code'), 'test');
    assert.equal(form.get('redirect_uri'), 'https://' + host + '/auth/' + name + '/callback');
    assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), challenge);
    assert.equal(calls[3].body.get('grant_type'), 'refresh_token');
    assert.equal(calls[3].body.get('refresh_token'), 'refresh');
    for (const [index, call] of calls.entries()) {
      assert.equal(call.redirect, 'error');
      assert.ok(call.signal);
      if (index % 3 === 0) {
        assert.equal(call.method, 'POST');
        assert.equal(call.body.get('client_secret'), 'secret');
      } else {
        assert.equal(call.method ?? 'GET', 'GET');
        assert.equal(call.headers.Authorization, index < 3 ? 'Bearer first' : 'Bearer second');
      }
    }
  });

  test(name + ' fixed loopback callback preserves German mTLS, host and verifier', async () => {
    const { get, start, calls, reports } = setup(name, { loopbackCallback: true });
    const { url, challenge } = await start();
    assert.deepEqual(await get(url, { headers: { host: 'localhost:3000' } }), [421]);
    assert.deepEqual(await get(url, { socket: { authorized: false, servername: host } }), [421]);
    assert.deepEqual(await get(url + '&redirect_uri=https://other.invalid'), [303, { Location: '/result' }]);
    const form = calls[0].body;
    assert.equal(form.get('redirect_uri'), 'http://localhost:3000/auth/' + name + '/callback');
    assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), challenge);
    assert.deepEqual(reports, []);
    assert.equal((await get('/result'))[2], 'verified');
    assert.deepEqual(reports, [
      'authorization=pass exchange=pass identity=pass mailbox=pass refresh=pass refreshed-identity=pass refreshed-mailbox=pass',
    ]);
    assert.throws(() => setup(name, { loopbackCallback: 'https://other.invalid' }));
  });

  test(name + ' only reports the fixed phase names after a provider error', async () => {
    const { get, start, reports } = setup(name, { failAt: 4 });
    const { url } = await start();
    await get(url);
    await get('/result');
    assert.deepEqual(reports, ['authorization=pass exchange=pass identity=pass mailbox=pass refresh=fail']);
  });

  for (const [label, options, expected] of [
    ['denied', { suffix: '&error=access_denied' }, 0],
    ['duplicate code', { suffix: '&code=second' }, 0],
    ['overbroad scope', { excess: true }, 1],
    ['no refresh', { noRefresh: true }, 1],
    ['different account', { wrongAccount: true }, 2],
    ['failed refresh', { failAt: 4 }, 4],
    ['different refreshed subject', { changed: true }, 5],
    ...(name === 'gmail' ? [['unverified email', { unverified: true }, 2]] : []),
  ]) {
    test(name + ' fails closed on ' + label, async () => {
      const { get, start, calls } = setup(name, options);
      const { url } = await start();
      assert.deepEqual(await get(url + (options.suffix ?? '')), [303, { Location: '/result' }]);
      assert.deepEqual(await get(url), [403]);
      const [status, , body] = await get('/result');
      assert.equal(status, 403);
      assert.equal(body, 'failed');
      assert.equal(calls.length, expected);
    });
  }
}

test('personal Microsoft account with qualified delegated grants and UPN fallback', async () => {
  const { get, start, calls } = setup('outlook', { qualified: true });
  const { url } = await start();
  assert.deepEqual(await get(url), [303, { Location: '/result' }]);
  assert.equal((await get('/result'))[2], 'verified');
  assert.equal(calls[0].body.get('scope'), spec.outlook.request);
  assert.equal(calls[3].body.get('scope'), spec.outlook.request);
  assert.equal(calls[5].url, spec.outlook.mailbox);
});

test('exchange diagnostics never disclose arbitrary provider input', async () => {
  for (const [options, reason] of [
    [{ refused: 'private-info' }, 'provider-refused'],
    [{ refused: 'invalid_client' }, 'invalid_client'],
    [{ excess: true }, 'extra-permission'],
    [{ noRefresh: true }, 'refresh-absent'],
  ]) {
    const { start, get, reports, calls } = setup('outlook', options);
    await get((await start()).url);
    assert.equal((await get('/result'))[2], 'failed');
    assert.equal(calls.length, 1);
    assert.deepEqual(reports, ['authorization=pass exchange=fail:' + reason]);
  }
});

test('personal desktop client requires PKCE on loopback and sends no client secret', async () => {
  assert.throws(() => setup('gmail', { personalDesktop: true, loopbackCallback: true }));
  assert.throws(() => setup('outlook', { personalDesktop: true }));
  const { get, start, calls } = setup('outlook', { personalDesktop: true, loopbackCallback: true });
  const { url, challenge } = await start();
  await get(url);
  assert.equal((await get('/result'))[2], 'verified');
  assert.equal(createHash('sha256').update(calls[0].body.get('code_verifier')).digest('base64url'), challenge);
  for (const i of [0, 3]) {
    assert.equal(calls[i].url, 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token');
    assert.equal(calls[i].body.has('client_secret'), false);
    assert.equal(calls[i].body.get('scope'), spec.outlook.request);
  }
});
