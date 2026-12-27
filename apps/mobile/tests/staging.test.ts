/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError, InvalidSession, Refused } from '../src/auth/api.ts';
import { assertPinnedProject, callback, callbackCode, oauthUrl, stagingAuth } from '../src/auth/staging.ts';

const project = 'a'.repeat(20);
const config = { project, url: 'https://' + project + '.supabase.co', key: 'sb_publishable_test' };
const code = 'ab12'.repeat(8);
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

test('Google uses an explicit chooser, fixed callback and S256 without a verifier in the URL', () => {
  const url = new URL(oauthUrl(config, 'google', 'challenge'));
  assert.equal(url.origin, config.url);
  assert.equal(url.pathname, '/auth/v1/authorize');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    provider: 'google', redirect_to: callback, prompt: 'select_account',
    code_challenge: 'challenge', code_challenge_method: 's256',
  });
  assert.equal(callbackCode(callback + '?code=' + code), code);
  for (const bad of [
    'other://auth/callback?code=' + code,
    callback + '/extra?code=' + code,
    callback + '?error=access_denied',
    callback + '?code=' + code + '&code=abc',
    callback + '?code=' + code + '#access_token=test',
    callback + '?code=',
  ]) assert.throws(() => callbackCode(bad), AuthError);
});

test('staging refuses missing settings, another project, secret keys and blank signup passwords', () => {
  for (const invalid of [
    {}, { ...config, url: 'http://localhost' }, { ...config, project: 'b'.repeat(20) },
    { ...config, key: 'sb_secret_test' },
    { ...config, key: 'test.' + encode({ role: 'service_role', ref: project }) + '.test' },
  ]) assert.throws(() => oauthUrl(invalid, 'google', 'challenge'), AuthError);
  const api = stagingAuth(config, async () => assert.fail('unexpected network request'));
  assert.throws(() => api.authenticate(true, 'test@example.com', ''), AuthError);
});

function fake(guardStatus = 200, current = true, region = 'arn1', createdAt?: string, otherSession = false) {
  const calls: string[] = [];
  const access = 'test.' + encode({ sub: 'account', session_id: 'current', role: 'authenticated' }) + '.test';
  const api = stagingAuth(config, async (url, init) => {
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    calls.push(url);
    if (url.endsWith('/settings')) return Response.json({
      external: { email: true }, disable_signup: false, mailer_autoconfirm: true,
    });
    if (url.endsWith('/signup')) {
      assert.deepEqual(JSON.parse(String(init.body)), { email: 'test@example.com', password: 'example-password' });
    }
    if (url.includes('/token?') || url.endsWith('/signup')) {
      if (url.endsWith('=id_token')) {
        assert.deepEqual(JSON.parse(String(init.body)), { provider: 'apple', id_token: 'identity', nonce: 'nonce' });
      }
      if (url.endsWith('=pkce')) {
        assert.deepEqual(JSON.parse(String(init.body)), { auth_code: code, code_verifier: 'proof' });
      }
      return Response.json({
        user: { created_at: createdAt, email: 'test@example.com', id: 'account', identities: [
          { provider: 'google' }, { provider: 'github' }, { provider: 'apple', identity_data: { sub: 'subject' } },
        ] }, access_token: access,
        refresh_token: 'rotate', expires_in: 3600,
      });
    }
    if (url.endsWith('/logout?scope=local')) return new Response(null, { status: 204 });
    assert.equal(url, 'https://staging.mcpemails.com/api/security/sessions');
    const cookie = new Headers(init.headers).get('cookie')!;
    const ssr = JSON.parse(Buffer.from(cookie.split('=base64-')[1], 'base64url').toString());
    assert.equal(ssr.access_token, access);
    assert.equal(ssr.refresh_token, '');
    const response = Response.json({ sessions: [
      { isCurrent: true, id: current ? 'current' : 'another', createdAt: '2026-01-01T00:00:01Z' },
      ...(otherSession ? [{ isCurrent: false, id: 'previous' }] : []),
    ] }, {
      status: guardStatus, headers: { 'x-staging-proxy-region': region },
    });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  });
  return { api, calls };
}

test('code exchange and renewal both require a live matching web session', async () => {
  const { api, calls } = fake();
  const session = await api.exchange('google', callback + '?code=' + code, 'proof');
  assert.equal(session.id, 'account');
  await api.refresh(session.refresh);
  assert.equal(calls.filter(url => url.endsWith('/security/sessions')).length, 2);
});

test('denied or stale sessions are revoked locally and never accepted', async () => {
  for (const { api, calls } of [fake(403), fake(401), fake(200, false)]) {
    await assert.rejects(api.refresh('previous'), InvalidSession);
    assert.ok(calls.at(-1)?.endsWith('/logout?scope=local'));
  }
});

test('only the server’s own answer to a renewal ends a session', async () => {
  const answer = (body: BodyInit | null, status: number, type?: string) => stagingAuth(config, async () =>
    new Response(body, { status, headers: type ? { 'content-type': type } : {} })).refresh('previous');
  await assert.rejects(answer('{"error_code":"refresh_token_not_found"}', 400, 'application/json'), InvalidSession);
  // A hotel's sign-in page, a proxy or a server that is down. The account and what was typed in it stay.
  for (const [body, status] of [['<html>Welcome to our Wi-Fi</html>', 403], ['', 404], ['"no"', 400], ['{}', 502]] as const) {
    await assert.rejects(answer(body, status, 'text/html'), error => error instanceof AuthError && !(error instanceof InvalidSession), String(status));
  }
});

test('failed region checks and unavailable policy service cannot admit a new login', async () => {
  for (const { api, calls } of [fake(503), fake(200, true, 'unknown')]) {
    await assert.rejects(api.authenticate(false, 'test@example.com', ''), AuthError);
    assert.ok(calls.at(-1)?.endsWith('/logout?scope=local'));
  }
});

test('GitHub follows existing web scopes with no Google prompt and a fixed PKCE callback', () => {
  const url = new URL(oauthUrl(config, 'github', 'challenge'));
  assert.equal(url.origin, config.url);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    provider: 'github', redirect_to: callback, code_challenge: 'challenge', code_challenge_method: 's256',
  });
});

test('staging settings are read-only and Apple must be explicitly enabled', async () => {
  for (const apple of [undefined, false, true]) {
    const api = stagingAuth(config, async (url, init) => {
      assert.equal(url, config.url + '/auth/v1/settings');
      assert.equal(init.method, 'GET');
      assert.equal(init.redirect, 'error');
      return Response.json({ external: { apple } });
    });
    assert.equal(await api.appleEnabled(), apple === true);
  }
});

test('Apple ID tokens and GitHub codes cannot bypass the staging gate', async () => {
  for (const method of ['apple', 'github']) {
    const { api, calls } = fake(403);
    const result = method === 'apple'
      ? api.exchangeApple('identity', 'nonce', 'subject')
      : api.exchange('github', callback + '?code=' + code, 'proof');
    await assert.rejects(result, InvalidSession);
    assert.ok(calls[0].endsWith('grant_type=' + (method === 'apple' ? 'id_token' : 'pkce')));
    assert.ok(calls[1].endsWith('/api/security/sessions'));
    assert.ok(calls[2].endsWith('/logout?scope=local'));
  }
});

test('a mismatched Apple subject is revoked before web admission', async () => {
  const { api, calls } = fake();
  await assert.rejects(api.exchangeApple('identity', 'nonce', 'another-subject'), InvalidSession);
  assert.equal(calls.length, 2);
  assert.ok(calls.at(-1)?.endsWith('/logout?scope=local'));
});

test('the native pin independently matches the repository staging project', async () => {
  const { createHash } = await import('node:crypto');
  const modulePath = '../../../scripts/staging-lib.mjs';
  const { STAGING_SUPABASE_REF } = await import(modulePath);
  const hash = async (value: string) => createHash('sha256').update(value).digest('hex');
  await assertPinnedProject(STAGING_SUPABASE_REF, hash);
  await assert.rejects(assertPinnedProject(project, hash), AuthError);
});

test('only a direct provider exchange with matching account and sole session creation times suggests setup', async () => {
  const account = '2026-01-01T00:00:00Z';
  const { api } = fake(200, true, 'arn1', account);
  const login = (value: typeof api) => value.exchange('google', callback + '?code=' + code, 'proof');
  assert.equal((await login(api)).newAccount, true);
  assert.equal((await api.refresh('test')).newAccount, undefined);
  assert.equal((await api.authenticate(false, 'test@example.com', 'test')).newAccount, undefined);
  for (const older of [undefined, 'invalid', '2025-12-31T23:58:00Z', '2026-01-01T00:00:02Z']) {
    assert.equal((await login(fake(200, true, 'arn1', older).api)).newAccount, undefined);
  }
  assert.equal((await login(fake(200, true, 'arn1', account, true).api)).newAccount, undefined);
});

test('EU staging pins both the self-hosted origin and the anonymous key role', async () => {
  const project = 'eustaging';
  const url = 'https://staging.mcpemails.com';
  const key = (claims: object) => 'test.' + encode(claims) + '.test';
  const eu = { project, url, key: key({ role: 'anon', ref: project }) };
  await assertPinnedProject(project, async () => assert.fail('EU staging has a fixed origin'));
  for (const candidate of [eu, { ...eu, key: key({ role: 'anon' }) }]) {
    assert.equal(new URL(oauthUrl(candidate, 'google', 'challenge')).origin, url);
  }
  for (const invalid of [
    { url: url + '.example.org' }, { url: 'http://staging.mcpemails.com' }, { url: config.url },
    { project: config.project }, { key: 'sb_publishable_test' }, { key: key({ role: 'service_role' }) },
    { key: key({ role: 'anon', ref: config.project }) },
  ]) assert.throws(() => oauthUrl({ ...eu, ...invalid }, 'google', 'challenge'), AuthError);
});

test('sign-in options require explicit provider enablement and signup permission', async () => {
  for (const disabled of [true, undefined, false]) {
    const api = stagingAuth(config, async () => Response.json({
      external: { apple: 'true', google: true, github: false, email: true }, disable_signup: disabled,
    }));
    assert.deepEqual(await api.methods(), {
      apple: false, google: true, github: false, email: true, signup: disabled === false, nativeSignup: false,
    });
  }
  await assert.rejects(stagingAuth(config, async () => new Response(null, { status: 503 })).methods(), AuthError);
});

test('EU provider onboarding requires server timestamps and a matching authenticated snapshot', async () => {
  const eu = { project: 'eustaging', url: 'https://staging.mcpemails.com', key: 'test.' + encode({ role: 'anon' }) + '.test' };
  const access = 'test.' + encode({ sub: 'account', session_id: 'current', role: 'authenticated' }) + '.test';
  function client(created?: string, user = 'account') {
    return stagingAuth(eu, async (url, init) => {
      if (url.includes('/token?')) return Response.json({
        user: { created_at: created, last_sign_in_at: '2026-01-01T00:00:01Z', email: 'test@example.com',
          id: 'account', identities: [{ provider: 'google' }] },
        access_token: access, refresh_token: 'rotate', expires_in: 3600,
      });
      if (url.endsWith('/logout?scope=local')) return new Response(null, { status: 204 });
      assert.equal(url, eu.url + '/api/mobile/settings');
      const response = Response.json({ user: { id: user } }, {
        status: new Headers(init.headers).has('Authorization') ? 200 : 401,
        headers: { 'x-mcpemails-mobile': 'settings-v1' },
      });
      Object.defineProperty(response, 'url', { value: url });
      return response;
    });
  }
  const created = '2026-01-01T00:00:00Z';
  const login = (api: ReturnType<typeof client>) => api.exchange('google', callback + '?code=' + code, 'proof');
  assert.equal((await login(client(created))).newAccount, true);
  assert.equal((await client(created).refresh('test')).newAccount, undefined);
  assert.equal((await client(created).authenticate(false, 'test@example.com', 'test')).newAccount, undefined);
  // Browser signup can take longer than a provider exchange. The browser
  // handoff by itself is insufficient when the account predates that flow.
  const signup = (date?: string) =>
    client(date).authenticate(false, 'test@example.com', 'test', Date.now() - 60_000);
  assert.equal((await signup('2025-12-31T23:59:30Z')).newAccount, true);
  await assert.rejects(login(client(created, 'other')), AuthError);
  for (const date of ['bad', undefined, '2025-12-31T23:58:00Z', '2026-01-01T00:00:02Z']) {
    assert.equal((await login(client(date))).newAccount, undefined);
    assert.equal((await signup(date)).newAccount, undefined);
  }
});

test('PKCE accepts only an exact callback, a single code and an inert fragment', () => {
  const value = '62af9071-5012-4fce-bab4-dc087bc982d0';
  const prefix = callback + '?code=' + value;
  for (const suffix of ['', '#', '#_', '#sb=']) assert.equal(callbackCode(prefix + suffix), value);
  for (const suffix of ['#code=' + value, '#sb=abc', '#sb=&access_token=abc', '#_=', '#%00',
    '#error=access_denied', '&x=1', '&code=' + value, '#_#', '&error=denied#_', '&error=denied#sb=']) {
    assert.throws(() => callbackCode(prefix + suffix), AuthError);
  }
  assert.throws(() => callbackCode(callback + '?error_code=signup_disabled&error=access_denied#sb='), /declined/);
  assert.throws(() => callbackCode(callback + '/?code=' + value), /^Error: Couldn’t sign in\. Try again\.$/);
});

test('Apple signup refusals explain the invitation and where to find the shared email without assuming an alias', async () => {
  const denial = 'Staging is limited to allowlisted test accounts.';
  for (const body of [{ message: denial }, { msg: denial }, { error_description: denial }]) {
    const api = stagingAuth(config, async () => Response.json(body, { status: 403 }));
    await assert.rejects(api.exchangeApple('opaque', 'nonce', 'subject'), {
      message: 'Apple verified your identity, but the MCPEmails test app is invite-only. Check which email Apple shared in Settings → your name → Sign in with Apple → MCPEmails.',
    });
    await assert.rejects(api.exchange('github', callback + '?code=' + code, 'proof'), /isn’t permitted on staging/);
  }
  const api = stagingAuth(config, async () => Response.json({ message: 'sensitive@example.invalid' }, { status: 400 }));
  await assert.rejects(api.exchangeApple('opaque', 'nonce', 'subject'), {
    message: 'Couldn’t sign in with Apple. Try again.',
  });
});

test('logout distinguishes banned and unconfirmed sessions at the exact auth endpoint', async () => {
  function logout(error_code: string, status = 403, other = false, header = error_code) {
    return stagingAuth(config, async url => {
      assert.equal(url, config.url + '/auth/v1/logout?scope=local');
      const response = Response.json({ code: status, error_code }, { status, headers: { 'x-sb-error-code': header } });
      Object.defineProperty(response, 'url', { value: other ? config.url : url });
      return response;
    }).revoke('access');
  }
  await assert.rejects(logout('user_banned'), InvalidSession);
  for (const result of [
    () => logout('bad_jwt'), () => logout('session_expired', 401),
    () => logout('user_banned', 500), () => logout('user_banned', 403, true),
    () => logout('user_banned', 403, false, 'unknown'), () => logout('session_not_found'),
  ]) await assert.rejects(result(), (error: unknown) => error instanceof Error && !(error instanceof InvalidSession));
});


test('native signup requires explicit email, signup and autoconfirm permission before sending credentials', async () => {
  for (const flags of [
    {}, { disable_signup: true, external: { email: true }, mailer_autoconfirm: true },
    { disable_signup: false, external: { email: false }, mailer_autoconfirm: true },
    ...[undefined, false, 'true'].map(mailer_autoconfirm => ({ disable_signup: false, external: { email: true }, mailer_autoconfirm })),
  ]) {
    const api = stagingAuth(config, async (url, init) => {
      assert.equal(url, config.url + '/auth/v1/settings');
      assert.equal(init.body, undefined);
      return Response.json(flags);
    });
    await assert.rejects(api.authenticate(true, 'test@example.com', 'example-password'), /Couldn’t create your account\. Go back/);
  }
});

test('native email signup validates the returned session once and revokes on rejection', async () => {
  const { api, calls } = fake();
  const session = await api.authenticate(true, ' test@example.com ', 'example-password');
  assert.equal(session.newAccount, true);
  assert.deepEqual(calls, [
    config.url + '/auth/v1/settings', config.url + '/auth/v1/signup',
    'https://staging.mcpemails.com/api/security/sessions',
  ]);
  const denied = fake(403);
  await assert.rejects(denied.api.authenticate(true, 'test@example.com', 'example-password'), InvalidSession);
  assert.ok(denied.calls.at(-1)?.endsWith('/logout?scope=local'));
});

test('native signup never accepts confirmation-only replies or echoes raw auth errors', async () => {
  for (const status of [200, 400, 429]) {
    const api = stagingAuth(config, async url => url.endsWith('/settings')
      ? Response.json({ external: { email: true }, disable_signup: false, mailer_autoconfirm: true })
      : Response.json({ id: 'account', message: 'sensitive' }, { status }));
    await assert.rejects(api.authenticate(true, 'test@example.com', 'example-password'), status === 200
      ? /Open the link in the email/ : status === 429 ? /Wait a moment/ : /Couldn’t create your account/);
  }
});

test('only a password that was checked and wrong counts as refused', async () => {
  const answer = (status: number, body: object = {}) => stagingAuth(config, async () => Response.json(body, { status }));
  const signIn = (api: ReturnType<typeof answer>) => api.authenticate(false, 'test@example.com', 'example-password');
  await assert.rejects(signIn(answer(400, { error_code: 'invalid_credentials', msg: 'sensitive' })), (error: unknown) =>
    error instanceof Refused && error.message === 'Couldn’t sign in. Check your email address and password.');
  // Asked too often, a server that is down, an account that signs in another way, and every other way in.
  for (const failed of [
    signIn(answer(429)), signIn(answer(503)), signIn(answer(400, { msg: 'sso_required' })),
    stagingAuth(config, async () => { throw new Error('offline'); }).authenticate(false, 'test@example.com', 'example-password'),
    answer(400).exchange('github', callback + '?code=' + code, 'proof'), answer(400).exchangeApple('opaque', 'nonce', 'subject'),
    stagingAuth(config, async url => url.endsWith('/settings')
      ? Response.json({ external: { email: true }, disable_signup: false, mailer_autoconfirm: true })
      : Response.json({}, { status: 400 })).authenticate(true, 'test@example.com', 'example-password'),
  ]) await assert.rejects(failed, (error: unknown) => !(error instanceof Refused));
});

test('Google exchange overlaps the anonymous mobile check, but a bearer waits for both', async () => {
  const eu = { project: 'eustaging', url: 'https://staging.mcpemails.com', key: 'test.' + encode({ role: 'anon' }) + '.test' };
  const access = 'test.' + encode({ sub: 'account', session_id: 'current', role: 'authenticated' }) + '.test';
  for (const verified of [true, false]) {
    const token = Promise.withResolvers<void>();
    const probe = Promise.withResolvers<void>();
    const calls: string[] = [];
    const api = stagingAuth(eu, async (url, init) => {
      if (url.includes('/token?')) {
        calls.push('exchange');
        await token.promise;
        return Response.json({
          user: { email: 'test@example.com', id: 'account', identities: [{ provider: 'google' }] },
          access_token: access, refresh_token: 'rotate', expires_in: 3600,
        });
      }
      if (url.endsWith('/logout?scope=local')) return new Response(null, { status: 204 });
      assert.equal(url, eu.url + '/api/mobile/settings');
      const bearer = new Headers(init.headers).get('Authorization');
      calls.push(bearer ? 'authenticated' : 'probe');
      if (!bearer) await probe.promise;
      const result = Response.json({ user: { id: 'account' } }, {
        status: bearer ? 200 : 401, headers: { 'x-mcpemails-mobile': verified ? 'settings-v1' : 'unknown' },
      });
      Object.defineProperty(result, 'url', { value: url });
      return result;
    });
    const login = api.exchange('google', callback + '?code=' + code, 'proof');
    assert.deepEqual(calls, ['exchange', 'probe']);
    token.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ['exchange', 'probe']);
    probe.resolve();
    if (verified) {
      assert.equal((await login).id, 'account');
      assert.deepEqual(calls, ['exchange', 'probe', 'authenticated']);
    } else {
      await assert.rejects(login, AuthError);
      assert.deepEqual(calls, ['exchange', 'probe']);
    }
  }
});
